// scripts/export_patient_records.js
// =====================================================================
// NPDMS — Export Complete Longitudinal Records for All Patients
// Formats each patient's full medical history into individual JSON files
// named under the patient's full legal name and unique NPDMS ID.
// =====================================================================

const { db } = require('../backend/database');
const fs = require('fs');
const path = require('path');

const outDir = path.join(__dirname, '..', 'patient_records');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

console.log('Fetching all registered patients from National Spine...');
const patients = db.prepare('SELECT * FROM patients ORDER BY first_name ASC').all();
console.log(`Found ${patients.length} patients.`);

let exportedCount = 0;

for (const p of patients) {
  const fullName = [p.first_name, p.father_name, p.grandfather_name].filter(Boolean).join(' ');
  const safeName = fullName.replace(/[^a-zA-Z0-9_\-]/g, '_');
  const filename = `${safeName}_${p.npdms_id}.json`;
  const filePath = path.join(outDir, filename);

  const allergies = db.prepare('SELECT * FROM allergies WHERE patient_id = ?').all(p.id);
  const encounters = db.prepare(`
    SELECT e.*, f.name as facility_name, u.full_name as provider_name
    FROM encounters e
    LEFT JOIN facilities f ON e.facility_id = f.id
    LEFT JOIN users u ON e.provider_id = u.id
    WHERE e.patient_id = ?
    ORDER BY e.started_at DESC
  `).all(p.id);

  const diagnoses = db.prepare('SELECT * FROM diagnoses WHERE patient_id = ?').all(p.id);
  const prescriptions = db.prepare(`
    SELECT pr.*, f.name as facility_name, u.full_name as prescriber_name
    FROM prescriptions pr
    LEFT JOIN facilities f ON pr.facility_id = f.id
    LEFT JOIN users u ON pr.prescribed_by = u.id
    WHERE pr.patient_id = ?
    ORDER BY pr.prescribed_at DESC
  `).all(p.id);

  const labs = db.prepare(`
    SELECT l.*, f.name as facility_name, u.full_name as ordered_by_name
    FROM lab_investigations l
    LEFT JOIN facilities f ON l.ordered_facility_id = f.id
    LEFT JOIN users u ON l.ordered_by = u.id
    WHERE l.patient_id = ?
    ORDER BY l.ordered_at DESC
  `).all(p.id);

  const procedures = db.prepare(`
    SELECT prc.*, f.name as facility_name, u.full_name as surgeon_name
    FROM procedures prc
    LEFT JOIN facilities f ON prc.facility_id = f.id
    LEFT JOIN users u ON prc.surgeon_id = u.id
    WHERE prc.patient_id = ?
    ORDER BY prc.performed_at DESC
  `).all(p.id);

  const admissions = db.prepare(`
    SELECT adm.*, f.name as facility_name, u.full_name as doctor_name
    FROM admissions adm
    LEFT JOIN facilities f ON adm.facility_id = f.id
    LEFT JOIN users u ON adm.admitting_doctor_id = u.id
    WHERE adm.patient_id = ?
    ORDER BY adm.admitted_at DESC
  `).all(p.id);

  const appointments = db.prepare(`
    SELECT app.*, f.name as facility_name, u.full_name as doctor_name
    FROM appointments app
    LEFT JOIN facilities f ON app.facility_id = f.id
    LEFT JOIN users u ON app.doctor_id = u.id
    WHERE app.patient_id = ?
    ORDER BY app.appointment_date DESC
  `).all(p.id);

  const referrals = db.prepare(`
    SELECT ref.*, f1.name as from_facility_name, f2.name as to_facility_name, u.full_name as referring_clinician_name
    FROM referrals ref
    LEFT JOIN facilities f1 ON ref.from_facility_id = f1.id
    LEFT JOIN facilities f2 ON ref.to_facility_id = f2.id
    LEFT JOIN users u ON ref.referring_clinician_id = u.id
    WHERE ref.patient_id = ?
    ORDER BY ref.created_at DESC
  `).all(p.id);

  const vaccinations = db.prepare(`
    SELECT v.*, f.name as facility_name
    FROM vaccinations v
    LEFT JOIN facilities f ON v.facility_id = f.id
    WHERE v.patient_id = ?
    ORDER BY v.date_given DESC
  `).all(p.id);

  const maternal = db.prepare(`
    SELECT m.*, f.name as facility_name, u.full_name as provider_name
    FROM maternal_records m
    LEFT JOIN facilities f ON m.facility_id = f.id
    LEFT JOIN users u ON m.provider_id = u.id
    WHERE m.patient_id = ?
    ORDER BY m.recorded_at DESC
  `).all(p.id);

  const record = {
    metadata: {
      system: 'Ethiopian National Patient Data Management System (NPDMS)',
      patient_legal_name: fullName,
      patient_amharic_name: [p.first_name_amharic, p.father_name_amharic].filter(Boolean).join(' ') || null,
      npdms_id: p.npdms_id,
      fayda_fin: p.fayda_fin || 'UNLINKED',
      exported_at: new Date().toISOString(),
      governance_authority: 'Federal Democratic Republic of Ethiopia — Ministry of Health (FDRE-MOH)'
    },
    demographics: p,
    allergies,
    clinical_encounters: encounters.map(e => ({
      ...e,
      vitals: e.vitals_json ? JSON.parse(e.vitals_json) : null,
      soap_notes: e.soap_notes_json ? JSON.parse(e.soap_notes_json) : null
    })),
    diagnoses,
    prescriptions,
    laboratory_investigations: labs,
    surgical_procedures: procedures,
    inpatient_admissions: admissions,
    appointments,
    referrals,
    vaccinations,
    maternal_health: maternal
  };

  fs.writeFileSync(filePath, JSON.stringify(record, null, 2), 'utf8');
  exportedCount++;
  console.log(`[Exported] ${fullName} -> patient_records/${filename}`);
}

console.log(`\n Successfully stored ${exportedCount} complete patient record files in: ${outDir}`);
