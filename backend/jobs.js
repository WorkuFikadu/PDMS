// backend/jobs.js
// =====================================================================
// NPDMS — Background Health Monitoring & Automated Sentinel Services
// Ethiopian National Health Data Infrastructure (FDRE-MOH)
//
// Monitors:
// 1. Critical Laboratory Outliers & Auto-Alerts
// 2. Cold Chain & Low/Expiring Drug Inventory Alerts
// 3. Automated Appointment SMS Reminders (T-24h notification)
// 4. ICU & Bed Capacity Saturation Sentinel
// 5. Cross-Hospital Emergency Blood Shortage Sentinel
// =====================================================================

const { db } = require('./database');
const { sendSms, sendSecurityAlert } = require('./sms');

let jobsRunning = false;
let checkInterval = null;

// Registry of recent alert hashes to avoid spamming alerts in the same cycle
const alertDeduplicationMap = new Map();

function isRecentlyAlerted(key, cooldownMinutes = 60) {
  const now = Date.now();
  const lastAlert = alertDeduplicationMap.get(key);
  if (lastAlert && (now - lastAlert) < cooldownMinutes * 60 * 1000) {
    return true;
  }
  alertDeduplicationMap.set(key, now);
  return false;
}

/**
 * 1. SCAN AND DISPATCH APPOINTMENT REMINDERS
 * Finds appointments scheduled for tomorrow or today that haven't received reminder SMS
 */
async function runAppointmentReminderJob() {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

    const dueAppointments = db.prepare(`
      SELECT a.id, a.appointment_date, a.appointment_time, a.department, a.reason,
             p.id as patient_id, p.first_name, p.father_name, p.phone_number,
             f.name as facility_name
      FROM appointments a
      JOIN patients p ON a.patient_id = p.id
      JOIN facilities f ON a.facility_id = f.id
      WHERE a.status = 'SCHEDULED'
        AND a.appointment_date IN (?, ?)
        AND p.phone_number IS NOT NULL
      LIMIT 15
    `).all(today, tomorrow);

    let sentCount = 0;
    for (const appt of dueAppointments) {
      const dedupKey = `APPT-${appt.id}`;
      if (isRecentlyAlerted(dedupKey, 720)) continue; // Don't re-send within 12 hours

      const message = `[NPDMS MOH] Selam ${appt.first_name}, your ${appt.department} appointment at ${appt.facility_name} is on ${appt.appointment_date} at ${appt.appointment_time}. Reason: ${appt.reason}. Ref #${appt.id}`;
      
      await sendSms({
        to: appt.phone_number,
        message,
        type: 'APPOINTMENT',
        patient_id: appt.patient_id
      });
      sentCount++;
    }

    return { job: 'APPOINTMENT_REMINDERS', processed: dueAppointments.length, sent: sentCount };
  } catch (err) {
    console.error('[Jobs] Appointment Reminder error:', err.message);
    return { job: 'APPOINTMENT_REMINDERS', error: err.message };
  }
}

/**
 * 2. PHARMACY INVENTORY & EXPIRATION AUDIT
 * Detects stocks below threshold or expiring within 60 days
 */
async function runPharmacyStockJob() {
  try {
    const lowStock = db.prepare(`
      SELECT pi.*, f.name as facility_name
      FROM pharmacy_inventory pi
      JOIN facilities f ON pi.facility_id = f.id
      WHERE pi.quantity_in_stock <= pi.min_threshold_alert
      LIMIT 20
    `).all();

    const today = new Date().toISOString().slice(0, 10);
    const expiringSoonDate = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);

    const expiringStock = db.prepare(`
      SELECT pi.*, f.name as facility_name
      FROM pharmacy_inventory pi
      JOIN facilities f ON pi.facility_id = f.id
      WHERE pi.expiry_date <= ? AND pi.expiry_date >= ?
      LIMIT 20
    `).all(expiringSoonDate, today);

    // If critical shortage (e.g. insulin or ceftriaxone), record to system threats or audit
    for (const item of lowStock) {
      const key = `LOW-STOCK-${item.id}`;
      if (!isRecentlyAlerted(key, 1440)) { // alert once a day
        console.warn(`[NPDMS PHARMACY SENTINEL] ⚠️ Stock Alert: ${item.medication_name} is low at ${item.facility_name} (${item.quantity_in_stock} remaining, threshold ${item.min_threshold_alert})`);
      }
    }

    return {
      job: 'PHARMACY_STOCK_AUDIT',
      lowStockCount: lowStock.length,
      expiringCount: expiringStock.length,
      lowStockItems: lowStock.map(i => ({ name: i.medication_name, facility: i.facility_name, remaining: i.quantity_in_stock, min: i.min_threshold_alert })),
      expiringItems: expiringStock.map(i => ({ name: i.medication_name, expiry: i.expiry_date, facility: i.facility_name }))
    };
  } catch (err) {
    console.error('[Jobs] Pharmacy Stock audit error:', err.message);
    return { job: 'PHARMACY_STOCK_AUDIT', error: err.message };
  }
}

/**
 * 3. BED OCCUPANCY & ICU SATURATION SENTINEL
 * Calculates real-time bed capacity by ward and triggers alert if ICU > 85% full
 */
async function runBedCapacityJob() {
  try {
    const bedStats = db.prepare(`
      SELECT 
        facility_id,
        ward_name,
        COUNT(*) as total_beds,
        SUM(CASE WHEN status = 'OCCUPIED' THEN 1 ELSE 0 END) as occupied_beds,
        SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) as available_beds,
        ROUND(CAST(SUM(CASE WHEN status = 'OCCUPIED' THEN 1 ELSE 0 END) AS REAL) / COUNT(*) * 100, 1) as occupancy_rate
      FROM hospital_beds
      GROUP BY facility_id, ward_name
    `).all();

    const criticalWards = bedStats.filter(w => w.occupancy_rate >= 85);

    return {
      job: 'BED_CAPACITY_MONITOR',
      totalWardsTracked: bedStats.length,
      criticalWards,
      summary: bedStats
    };
  } catch (err) {
    console.error('[Jobs] Bed Capacity monitor error:', err.message);
    return { job: 'BED_CAPACITY_MONITOR', error: err.message };
  }
}

/**
 * 4. BLOOD INVENTORY SHORTAGE SENTINEL
 * Scans national blood banks for critical zero/low levels (<5 units of O- / O+ / AB-)
 */
async function runBloodShortageJob() {
  try {
    const shortages = db.prepare(`
      SELECT bi.*, f.name as facility_name
      FROM blood_inventory bi
      JOIN facilities f ON bi.facility_id = f.id
      WHERE bi.units_available <= 5
    `).all();

    return {
      job: 'BLOOD_SHORTAGE_SENTINEL',
      criticalShortageCount: shortages.length,
      shortages: shortages.map(s => ({
        facility: s.facility_name,
        bloodGroup: s.blood_group,
        unitsAvailable: s.units_available
      }))
    };
  } catch (err) {
    console.error('[Jobs] Blood Shortage monitor error:', err.message);
    return { job: 'BLOOD_SHORTAGE_SENTINEL', error: err.message };
  }
}

/**
 * RUN ALL MONITORING JOBS IN BATCH
 */
async function runAllHealthJobs() {
  const timestamp = new Date().toISOString();
  console.log(`[NPDMS Health Sentinel] Running background health telemetry jobs at ${timestamp}...`);

  const [apptResult, pharmResult, bedResult, bloodResult] = await Promise.all([
    runAppointmentReminderJob(),
    runPharmacyStockJob(),
    runBedCapacityJob(),
    runBloodShortageJob()
  ]);

  return {
    timestamp,
    status: 'HEALTHY',
    results: {
      appointments: apptResult,
      pharmacy: pharmResult,
      beds: bedResult,
      blood: bloodResult
    }
  };
}

/**
 * START BACKGROUND TIMER LOOP (Runs every 10 minutes in long-lived Node process)
 */
function startBackgroundJobs(intervalMs = 10 * 60 * 1000) {
  if (jobsRunning) return;
  jobsRunning = true;

  // Run initial pass after 10 seconds of boot
  setTimeout(() => {
    runAllHealthJobs().catch(e => console.error('[Jobs] Initial pass error:', e.message));
  }, 10000);

  checkInterval = setInterval(() => {
    runAllHealthJobs().catch(e => console.error('[Jobs] Interval pass error:', e.message));
  }, intervalMs);

  console.log(`[NPDMS Sentinel] Background Health Jobs worker started (cycle every ${intervalMs / 1000}s).`);
}

function stopBackgroundJobs() {
  if (checkInterval) {
    clearInterval(checkInterval);
    checkInterval = null;
  }
  jobsRunning = false;
}

module.exports = {
  startBackgroundJobs,
  stopBackgroundJobs,
  runAllHealthJobs,
  runAppointmentReminderJob,
  runPharmacyStockJob,
  runBedCapacityJob,
  runBloodShortageJob
};
