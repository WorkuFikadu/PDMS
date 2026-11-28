# NPDMS Production Setup Guide
## Ethiopian National Patient Data Management System (FDRE-MOH)

---

## 1. 🗄️ Neon / Supabase PostgreSQL (Cloud Database)

This repository already ships with the PostgreSQL adapter, unified helper layer, schema, and `pg` dependency:
- `backend/package.json` — already includes `"pg": "^8.23.1"` and `"africastalking": "^0.7.9"`
- `backend/schema-postgres.sql` — full PostgreSQL production schema (including `pharmacy_inventory` and `hospital_beds`)
- `backend/db-postgres.js` — SSL-enabled `pg` Pool adapter (`run`, `get`, `all`, `exec`, `transaction`, `initPostgresSchema`, `testConnection`)
- `backend/db.js` — unified async database adapter (`dbAll`, `dbGet`, `dbRun`, `dbExec`, `initDb`) keyed off `DATABASE_URL`

### Setup Steps

#### Step 1 — Create a Neon PostgreSQL Project
1. Go to [neon.tech](https://neon.tech) (or [supabase.com](https://supabase.com)) and create a new PostgreSQL project (e.g., `npdms-ethiopia`).
2. Copy the pooled connection string (`DATABASE_URL`), for example:
   ```text
   postgres://neondb_owner:secret@ep-xxx-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require
   ```

#### Step 2 — Apply the Schema
Apply `backend/schema-postgres.sql` using `psql` or the Neon SQL Editor:
```bash
psql "$DATABASE_URL" -f backend/schema-postgres.sql
```
Or initialize it programmatically via the existing CommonJS helper:
```bash
node -e "require('./backend/db-postgres').initPostgresSchema().catch(console.error)"
```

#### Step 3 — Configure `DATABASE_URL` in Vercel & `.env`
1. Copy `.env.example` to `.env` for local testing.
2. Add `DATABASE_URL` in **Vercel Dashboard → Backend Project → Settings → Environment Variables** (or run `vercel env add DATABASE_URL production`).
3. Verify database status via:
   - `GET /api/admin/database/status`

> **Implementation Note:** Currently `backend/server.js` imports synchronous SQLite calls from `backend/database.js` (`const { db, initDatabase } = require('./database');`), while `backend/db.js` and `backend/db-postgres.js` provide the async `dbAll` / `dbGet` / `dbRun` PostgreSQL layer. When cutting `server.js` routes over fully to remote PostgreSQL writes/reads across serverless invocations, migrate remaining `db.prepare(...)` calls in `backend/server.js` and `backend/jobs.js` to `await dbAll` / `await dbGet` / `await dbRun` from `backend/db.js`.

---

## 2. 📱 AfricasTalking SMS (Ethiopia / Ethio Telecom)

The SMS gateway module is already implemented at `backend/sms.js` (CommonJS) using the pre-installed `africastalking` package:
- Exports `sendSms(to, message, options)`, `sendOtp(phone, otp, patientName)`, `sendSecurityAlert(phone, alertText)`, and `getSmsLogs()`.
- Automatically formats Ethiopian numbers (`09xxxxxxxx` → `+2519xxxxxxxx`).
- Automatically runs in **SIMULATION mode** when `AT_USERNAME` / `AT_API_KEY` are unset or `AT_SANDBOX=true`, and logs all outbound messages to `sms_logs` and memory.

### Setup Steps

#### Step 1 — Get AfricasTalking Credentials
1. Create an account at [africastalking.com](https://africastalking.com).
2. Generate an API Key under **Settings → API Key**.

#### Step 2 — Set Environment Variables
Add these to `.env` locally and in **Vercel → Backend Project → Environment Variables**:
```env
AT_USERNAME=your_africastalking_username
AT_API_KEY=atsk_live_xxxxxxxxxxxxxxxxxxxxxxxxxxxx
AT_SENDER_ID=NPDMS-MOH
AT_SANDBOX=false
```
For sandbox testing without live SMS termination, set `AT_SANDBOX=true` and `AT_USERNAME=sandbox`.

#### Step 3 — Test & Inspect SMS Logs via Built-In API
- **Send a test SMS:**
  ```bash
  curl -X POST http://localhost:5000/api/admin/sms/test \
    -H "Content-Type: application/json" \
    -d '{"phone": "+251911234567", "message": "NPDMS-MOH: Test SMS from Health Spine"}'
  ```
- **View SMS delivery logs:**
  - `GET /api/admin/sms/logs`

---

## 3. 🩺 Health Sentinel & Background Jobs

The monitoring service in `backend/jobs.js` handles:
1. Appointment SMS reminders (`runAppointmentReminderJob`)
2. Pharmacy low-stock & expiration alerts (`runPharmacyStockJob`)
3. Hospital bed occupancy & ICU saturation (`runBedCapacityJob`)
4. Emergency blood shortage monitoring (`runBloodShortageJob`)

- **Local / Long-lived Node Server:** Automatically runs on a 10-minute interval via `startBackgroundJobs(10 * 60 * 1000)` when `VERCEL` is not set.
- **Vercel Serverless:** Interval daemon is skipped (`if (!process.env.VERCEL)`), and the jobs remain callable on demand via:
  - `GET /api/admin/health-sentinel/status`
  - `POST /api/admin/health-sentinel/run-job` with `{"job": "appointments" | "pharmacy" | "beds" | "blood" | "all"}`

---

## 4. 📋 Longitudinal Patient Record Export & PDF Print

- **Batch CLI Export:** Run `node scripts/export_patient_records.js` to write every patient's complete JSON file to `patient_records/{FullName}_{NPDMS_ID}.json` (ignored by Git via `.gitignore`).
- **On-Demand API Export:** `GET /api/patients/:id/full-record` (add `?format=download` for attachment download headers).
- **UI Actions:** Available directly inside **Longitudinal EHR** (**Full Record ↓** and **Print Summary** modal) and **Patient Portal** (**Download My Record**).

---

## 5. 🚀 Vercel Deployment Checklist

| Item | Status | Location |
|------|--------|----------|
| Frontend API rewrite to backend | ✅ Configured | `frontend/vercel.json` |
| Backend serverless entrypoint | ✅ Configured | `backend/api/index.js`, `backend/vercel.json` |
| Security Sentinel (Helmet + Rate Limit + WAF) | ✅ Active | `backend/server.js` |
| `.env.example` template | ✅ Updated | `.env.example` |
| PostgreSQL schema (`schema-postgres.sql`) | ✅ Ready | `backend/schema-postgres.sql` |
| `DATABASE_URL` env var | ⬜ Set in Vercel | Vercel Backend Settings |
| `AT_USERNAME` / `AT_API_KEY` env vars | ⬜ Set in Vercel | Vercel Backend Settings |
| `JWT_SECRET` env var | ⬜ Set in Vercel | Vercel Backend Settings |
