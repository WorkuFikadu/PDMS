# NPDMS Production Setup Guide
## Ethiopian National Patient Data Management System

---

## 1. 🗄️ Neon PostgreSQL (Cloud Database)

### Why Neon?
- Serverless PostgreSQL compatible with Vercel
- Free tier: 512MB storage, 190 compute hours/month
- Branches for dev/staging/prod
- Auto-suspend to save costs

### Setup Steps

#### Step 1 — Create Neon Project
1. Go to [neon.tech](https://neon.tech) → Sign up / Log in
2. Click **New Project** → Name: `npdms-ethiopia`
3. Region: Choose closest (e.g., EU Central for lower latency to Ethiopia)
4. Click **Create Project**
5. Copy your `DATABASE_URL` from the dashboard — it looks like:
   ```
   postgresql://npdms_user:password@ep-xxx.eu-central-1.aws.neon.tech/npdmsdb?sslmode=require
   ```

#### Step 2 — Apply Schema
```bash
# In your PDMS directory:
psql "$DATABASE_URL" -f backend/schema-postgres.sql
```
Or using the Neon SQL Editor (paste contents of `backend/schema-postgres.sql`).

#### Step 3 — Seed Initial Data
```bash
# Set env var then run seed
DATABASE_URL="your-neon-url" node backend/seed.js
```

#### Step 4 — Set Vercel Environment Variable
```bash
# Install Vercel CLI if needed
npm i -g vercel

# Add the env var to your Vercel project
vercel env add DATABASE_URL production
# Paste your Neon DATABASE_URL when prompted
```

Or via Vercel Dashboard:
- Go to your project → **Settings** → **Environment Variables**
- Add: `DATABASE_URL` = `postgresql://...` (for Production + Preview + Development)

#### Step 5 — Update backend/database.js
The current code uses SQLite. To switch to PostgreSQL, update the DB client:

```js
// backend/database.js — PostgreSQL mode
import pg from 'pg';
const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false
});

export default pool;
```

> **Note:** The app currently uses SQLite for local dev (zero-config). 
> PostgreSQL is activated when `DATABASE_URL` is set.

---

## 2. 📱 AfricasTalking SMS (Real SMS for Ethiopia)

### Why AfricasTalking?
- Official SMS gateway for Ethiopia (Ethio Telecom partnership)
- Sandbox mode for free testing
- Pay-as-you-go for production (~ETB 0.5 per SMS)

### Setup Steps

#### Step 1 — Register Account
1. Go to [africastalking.com](https://africastalking.com) → Sign Up
2. Verify your email
3. Go to **API Key** in the dashboard → Copy your API key

#### Step 2 — Get Sandbox / Production Credentials
| Environment | Username | API Key |
|-------------|----------|---------|
| Sandbox (testing) | `sandbox` | From dashboard |
| Production | Your app username | From dashboard |

#### Step 3 — Install SDK
```bash
cd backend
npm install africastalking
```

#### Step 4 — Set Environment Variables
In your `.env` file (locally) or Vercel env vars:
```env
AT_USERNAME=sandbox           # or your production username
AT_API_KEY=your_api_key_here
AT_SENDER_ID=NPDMS            # Request from AfricasTalking for branded sender
```

#### Step 5 — Update backend/sms.js
```js
// backend/sms.js
import AfricasTalking from 'africastalking';

const AT = AfricasTalking({
  apiKey: process.env.AT_API_KEY,
  username: process.env.AT_USERNAME
});

const sms = AT.SMS;

export async function sendSms(to, message) {
  if (!process.env.AT_API_KEY) {
    console.log(`[SMS MOCK] To: ${to} | Msg: ${message}`);
    return { mock: true };
  }
  try {
    const result = await sms.send({
      to: [to],           // e.g. '+251911234567'
      message,
      from: process.env.AT_SENDER_ID || 'NPDMS'
    });
    return result;
  } catch (err) {
    console.error('SMS send error:', err);
    throw err;
  }
}
```

#### Step 6 — Test SMS via API
```bash
curl -X POST http://localhost:5000/api/admin/test-sms \
  -H "Content-Type: application/json" \
  -d '{"phone": "+251911234567", "message": "NPDMS Test: Hello from Health Spine!"}'
```

---

## 3. 🔑 Complete .env Template

```env
# ── DATABASE ──────────────────────────────────────────────────
# Local SQLite (default — no config needed)
# DATABASE_URL=                    # Leave blank for SQLite

# Neon PostgreSQL (production)
DATABASE_URL=postgresql://user:pass@ep-xxx.neon.tech/npdmsdb?sslmode=require

# ── AUTHENTICATION ────────────────────────────────────────────
JWT_SECRET=your-super-secret-jwt-key-at-least-32-chars
SESSION_SECRET=your-session-secret-key

# ── SMS — AfricasTalking ──────────────────────────────────────
AT_USERNAME=sandbox
AT_API_KEY=your_africastalking_api_key
AT_SENDER_ID=NPDMS

# ── FAYDA IDENTITY (Mock — replace with real in production) ──
FAYDA_API_URL=https://api.fayda.et/v1
FAYDA_API_KEY=your_fayda_api_key

# ── SERVER ────────────────────────────────────────────────────
PORT=5000
NODE_ENV=production

# ── VERCEL (auto-set by platform) ────────────────────────────
# VERCEL=1
```

---

## 4. 🚀 Vercel Deployment Checklist

| Step | Status | Notes |
|------|--------|-------|
| Push to `main` branch | ✅ Auto | Triggers Vercel build |
| `DATABASE_URL` env var | ⬜ Set in Vercel dashboard | Required for PostgreSQL |
| `JWT_SECRET` env var | ⬜ Set in Vercel dashboard | Required for auth |
| `AT_API_KEY` env var | ⬜ Set in Vercel dashboard | Required for real SMS |
| CORS origins configured | ✅ Done | In `server.js` |
| Background jobs disabled | ✅ Done | Gated with `!process.env.VERCEL` |
| Health Sentinel API endpoints | ✅ Done | On-demand via `/api/admin/health-sentinel/*` |

---

## 5. 🏥 Architecture Summary

```
┌─────────────────────────────────────────┐
│           Vercel (Frontend)              │
│  React + Vite + Tailwind CSS            │
│  Auto-deploy on git push to main        │
└──────────────────┬──────────────────────┘
                   │ HTTPS API calls
┌──────────────────▼──────────────────────┐
│          Vercel Serverless (Backend)     │
│  Node.js + Express API                  │
│  /api/* routes                          │
└──────────┬──────────────────────────────┘
           │                    │
┌──────────▼──────┐    ┌────────▼────────┐
│   Neon.tech     │    │  AfricasTalking │
│  PostgreSQL DB  │    │  SMS Gateway    │
│  (Production)   │    │  (Ethiopia)     │
└─────────────────┘    └─────────────────┘
```

---

*Last updated: November 2026 | NPDMS v2.4 | Jimma University Capstone Project*
