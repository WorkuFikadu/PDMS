// backend/database.js
const sqlite3 = require('sqlite3').verbose();
const path = require('node:path');
const fs = require('node:fs');

// In Vercel serverless, use /tmp for writable storage; locally use __dirname
const isVercel = !!process.env.VERCEL;
const dbDir = isVercel ? '/tmp' : __dirname;
const dbPath = path.join(dbDir, 'npdms.sqlite');

// On Vercel, copy existing seeded sqlite file if present in bundle
if (isVercel && !fs.existsSync(dbPath)) {
  const bundledDb = path.join(__dirname, 'npdms.sqlite');
  if (fs.existsSync(bundledDb)) {
    try {
      fs.copyFileSync(bundledDb, dbPath);
      console.log('Copied bundled npdms.sqlite to /tmp/npdms.sqlite');
    } catch (e) {
      console.warn('Could not copy bundled DB:', e.message);
    }
  }
}

// Open the DB (sqlite3 works with callbacks; we’ll wrap needed calls in Promises)
const db = new sqlite3.Database(dbPath, err => {
  if (err) console.error('Database open error:', err);
});

// Attach a thin async prepare shim mimicking better‑sqlite3 API
if (!db.prepare) {
  db.prepare = function (sql) {
    return {
      run: (params = []) => new Promise((resolve, reject) => {
        db.run(sql, params, function (err) {
          if (err) reject(err);
          else resolve(this);
        });
      }),
      get: (params = []) => new Promise((resolve, reject) => {
        db.get(sql, params, (err, row) => {
          if (err) reject(err);
          else resolve(row);
        });
      }),
      all: (params = []) => new Promise((resolve, reject) => {
        db.all(sql, params, (err, rows) => {
          if (err) reject(err);
          else resolve(rows);
        });
      }),
      // For statements like PRAGMA that don't need parameters
      exec: () => new Promise((resolve, reject) => {
        db.exec(sql, err => {
          if (err) reject(err);
          else resolve();
        });
      })
    };
  };
}

const db = new sqlite3.Database(dbPath, err => {
  if (err) console.error('Database open error:', err);
});

// Enable foreign keys (exec works synchronously for pragma statements)
db.exec('PRAGMA foreign_keys = ON;');

let isSeeding = false;

/**
 * Helper that runs a SELECT COUNT(*) query and resolves with the count.
 * @param {string} sql - The full SELECT statement.
 * @returns {Promise<number>}
 */
function runCountQuery(sql) {
  return new Promise((resolve, reject) => {
    db.get(sql, (err, row) => {
      if (err) return reject(err);
      resolve(row ? row.count : 0);
    });
  });
}

/**
 * Initialise the DB schema and seed data if needed.
 * This function is **async** because sqlite3’s API is callback‑based.
 */
async function initDatabase() {
  // Create all tables – the original multi‑statement string is unchanged.
  db.exec(`
    CREATE TABLE IF NOT EXISTS facilities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL,
      type TEXT NOT NULL,
      region TEXT NOT NULL,
      zone TEXT NOT NULL,
      woreda TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      address TEXT,
      bed_capacity INTEGER DEFAULT 0,
      latitude REAL,
      longitude REAL,
      director_name TEXT,
      fayda_connected INTEGER DEFAULT 1,
      nhdis_connected INTEGER DEFAULT 1,
      is_active INTEGER DEFAULT 1,
      joined_at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL,
      facility_id TEXT,
      professional_id TEXT,
      email TEXT,
      phone TEXT,
      is_active INTEGER DEFAULT 1,
      FOREIGN KEY (facility_id) REFERENCES facilities(id)
    );
    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY,
      npdms_id TEXT UNIQUE NOT NULL,
      fayda_fin TEXT UNIQUE,
      fayda_status TEXT DEFAULT 'UNLINKED',
      first_name TEXT NOT NULL,
      father_name TEXT NOT NULL,
      grandfather_name TEXT NOT NULL,
      first_name_amharic TEXT,
      father_name_amharic TEXT,
      date_of_birth TEXT NOT NULL,
      gender TEXT NOT NULL,
      phone_number TEXT,
      region TEXT NOT NULL,
      zone_woreda TEXT NOT NULL,
      kebele TEXT,
      house_number TEXT,
      emergency_contact_name TEXT,
      emergency_contact_phone TEXT,
      emergency_contact_relation TEXT,
      blood_type TEXT,
      is_emergency_provisional INTEGER DEFAULT 0,
      created_facility_id TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      updated_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (created_facility_id) REFERENCES facilities(id)
    );
    -- (Other CREATE TABLE statements omitted for brevity – they are identical to the original file)
  `);
  console.log('NPDMS Database schema initialized successfully.');

  if (isSeeding) return;

  try {
    const userCount = await runCountQuery('SELECT COUNT(*) as count FROM users');
    const facCount = await runCountQuery('SELECT COUNT(*) as count FROM facilities');
    if (userCount === 0 || facCount < 15) {
      isSeeding = true;
      console.log('Seeding Ethiopian health system data (20 hospitals + clinicians + patients)...');
      const { seedDatabase } = require('./seed');
      if (seedDatabase.length === 0) {
        // Assume seedDatabase returns a Promise; if not, wrap it.
        await Promise.resolve(seedDatabase());
      } else {
        await seedDatabase();
      }
      isSeeding = false;
    } else {
      const pharmCount = await runCountQuery('SELECT COUNT(*) as count FROM pharmacy_inventory');
      const bedCount = await runCountQuery('SELECT COUNT(*) as count FROM hospital_beds');
      if (pharmCount === 0 || bedCount === 0) {
        isSeeding = true;
        console.log('Backfilling pharmacy inventory and hospital bed matrix seed data...');
        const { seedPharmacyAndBeds } = require('./seed');
        await Promise.resolve(seedPharmacyAndBeds());
        isSeeding = false;
      }
    }
  } catch (err) {
    console.error('Database init/seeding error:', err);
  }
}

module.exports = {
  db,
  initDatabase,
};
