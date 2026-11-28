// frontend/src/components/LoginPage.jsx  — Clean Professional Redesign
import React, { useState, useEffect, useRef } from 'react';
import { apiFetch } from '../api';
import HealthTechBg from './HealthTechBg';
import {
  Shield, Eye, EyeOff, Fingerprint, ArrowRight, ArrowLeft,
  CheckCircle2, AlertCircle, Loader2, Lock, KeyRound, Phone,
  RefreshCw, ChevronDown, Building2, User, HeartPulse, X
} from 'lucide-react';

// ── Fallback facility list ────────────────────────────────────────────────────
const DEFAULT_FACILITIES = [
  { id: 'FAC-JUMC',  name: 'Jimma Medical Center (JMC)',              code: 'JMC-ETH',    region: 'Oromia' },
  { id: 'FAC-TASH',  name: 'Tikur Anbessa (Black Lion) Hosp.',        code: 'TASH-ETH',   region: 'Addis Ababa' },
  { id: 'FAC-ALERT', name: 'ALERT Hospital',                          code: 'ALERT-ETH',  region: 'Addis Ababa' },
  { id: 'FAC-YEKAT', name: 'Yekatit 12 Hospital Medical College',     code: 'YEK12-ETH',  region: 'Addis Ababa' },
  { id: 'FAC-GHION', name: "St. Paul's Hospital Millennium Med. Col.", code: 'SPHMMC-ETH', region: 'Addis Ababa' },
  { id: 'FAC-SHENEN',name: 'Shenen Gibe General Hospital',            code: 'SGGH-ETH',   region: 'Oromia' },
  { id: 'FAC-AGARO', name: 'Agaro General Hospital',                  code: 'AGARO-ETH',  region: 'Oromia' },
  { id: 'FAC-NEKMT', name: 'Nekemte Specialized Hospital',            code: 'NSH-ETH',    region: 'Oromia' },
  { id: 'FAC-GONDAR',name: 'Univ. of Gondar Comprehensive Hospital',  code: 'UOG-ETH',    region: 'Amhara' },
  { id: 'FAC-HAWASA',name: 'Hawassa Univ. Comprehensive Referral H.', code: 'HUCSH-ETH',  region: 'Sidama' },
  { id: 'FAC-MEKELE',name: 'Ayder Comprehensive Specialized Hospital',code: 'AYDER-ETH',  region: 'Tigray' },
  { id: 'FAC-DESIE', name: 'Dessie Comprehensive Specialized Hospital',code: 'DCSH-ETH',  region: 'Amhara' },
  { id: 'FAC-ADAMA', name: 'Adama Hospital Medical College',          code: 'AHMC-ETH',   region: 'Oromia' },
];

// ── Reusable sub-components ───────────────────────────────────────────────────
function InputField({ label, type = 'text', value, onChange, placeholder, icon: Icon, rightEl, autoFocus, disabled }) {
  return (
    <div className="space-y-1.5">
      {label && <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wide">{label}</label>}
      <div className="relative">
        {Icon && <Icon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />}
        <input
          type={type}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          autoFocus={autoFocus}
          disabled={disabled}
          className={`w-full ${Icon ? 'pl-10' : 'pl-4'} ${rightEl ? 'pr-10' : 'pr-4'} py-3 bg-slate-800/80 border border-slate-700 rounded-xl text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/40 transition disabled:opacity-50`}
        />
        {rightEl && <div className="absolute right-3 top-1/2 -translate-y-1/2">{rightEl}</div>}
      </div>
    </div>
  );
}

function ErrorBox({ msg }) {
  if (!msg) return null;
  return (
    <div className="flex items-start gap-2 bg-rose-500/10 border border-rose-500/30 rounded-xl px-3 py-2.5 text-xs text-rose-300">
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
      <span>{msg}</span>
    </div>
  );
}

function DemoBox({ label, value }) {
  if (!value) return null;
  return (
    <div className="flex items-center gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-amber-300">
      <span className="font-semibold">{label}:</span>
      <span className="font-mono tracking-widest font-bold text-amber-200">{value}</span>
      <span className="text-amber-500 ml-auto">(Simulation)</span>
    </div>
  );
}

function PrimaryBtn({ children, onClick, loading, disabled, type = 'button' }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={loading || disabled}
      className="w-full flex items-center justify-center gap-2 py-3 px-6 bg-sky-600 hover:bg-sky-500 disabled:bg-slate-700 disabled:text-slate-500 text-white font-bold rounded-xl transition text-sm cursor-pointer disabled:cursor-not-allowed"
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : children}
    </button>
  );
}

// ── OTP digit input ───────────────────────────────────────────────────────────
function OtpInput({ value, onChange }) {
  const digits = (value + '      ').slice(0, 6).split('');
  const refs = Array.from({ length: 6 }, () => useRef(null));
  const handleKey = (i, e) => {
    if (e.key === 'Backspace') {
      const next = [...digits]; next[i] = ' ';
      onChange(next.join('').trimEnd());
      if (i > 0) refs[i - 1].current?.focus();
    } else if (/^\d$/.test(e.key)) {
      const next = [...digits]; next[i] = e.key;
      onChange(next.join('').trimEnd());
      if (i < 5) refs[i + 1].current?.focus();
    }
  };
  return (
    <div className="flex gap-2 justify-center">
      {digits.map((d, i) => (
        <input
          key={i}
          ref={refs[i]}
          type="text"
          inputMode="numeric"
          maxLength={1}
          value={d.trim()}
          onKeyDown={e => handleKey(i, e)}
          onChange={() => {}}
          onClick={() => refs[i].current?.select()}
          className="w-11 h-12 text-center text-xl font-bold bg-slate-800 border border-slate-600 rounded-xl text-white focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500/40 transition"
        />
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
export default function LoginPage({ onLoginSuccess, facilities = [] }) {
  const allFacilities = facilities.length > 0 ? facilities : DEFAULT_FACILITIES;

  // ── Form state ──────────────────────────────────────────────────────────────
  const [tab, setTab]           = useState('staff');       // 'staff' | 'fayda'
  const [facilityId, setFacId]  = useState('FAC-JUMC');
  const [username, setUsername] = useState('dr_abebe');
  const [password, setPassword] = useState('demo123');
  const [showPw, setShowPw]     = useState(false);
  const [loading, setLoading]   = useState(false);
  const [error, setError]       = useState('');

  // ── 2FA state ───────────────────────────────────────────────────────────────
  const [step2fa, setStep2fa]   = useState(false);
  const [userId2fa, setUid]     = useState('');
  const [otp2fa, setOtp2fa]     = useState('');
  const [masked2fa, setMasked]  = useState('');
  const [demo2fa, setDemo2fa]   = useState('');
  const [loading2fa, setL2fa]   = useState(false);

  // ── Fayda state ─────────────────────────────────────────────────────────────
  const [fin, setFin]           = useState('1985-7821-4923');
  const [faydaStep, setFStep]   = useState(1);            // 1=FIN, 2=OTP
  const [faydaOtp, setFOtp]     = useState('');
  const [faydaMasked, setFMask] = useState('');
  const [faydaDemo, setFDemo]   = useState('');
  const [faydaLoad, setFLoad]   = useState(false);

  // ── Forgot password state ───────────────────────────────────────────────────
  const [showForgot, setShowForgot] = useState(false);
  const [fpStep, setFpStep]     = useState(1);
  const [fpId, setFpId]         = useState('');
  const [fpOtp, setFpOtp]       = useState('');
  const [fpDemoOtp, setFpDemo]  = useState('');
  const [fpMasked, setFpMasked] = useState('');
  const [fpPw, setFpPw]         = useState('');
  const [fpPw2, setFpPw2]       = useState('');
  const [fpLoad, setFpLoad]     = useState(false);
  const [fpErr, setFpErr]       = useState('');
  const [fpOk, setFpOk]         = useState('');
  const [showFpPw, setShowFpPw] = useState(false);

  // ── Handlers ────────────────────────────────────────────────────────────────
  const handleLogin = async e => {
    e?.preventDefault();
    setError(''); setLoading(true);
    try {
      const res  = await apiFetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, facility_id: facilityId })
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Authentication failed.'); }
      else if (data.requires2FA) {
        setStep2fa(true); setUid(data.userId);
        setMasked(data.maskedPhone || ''); setDemo2fa(data.demoOtp || '');
      } else {
        localStorage.setItem('npdms_auth_user', JSON.stringify(data.user));
        if (data.token) localStorage.setItem('npdms_auth_token', data.token);
        onLoginSuccess(data.user);
      }
    } catch { setError('Network error. Check connection and retry.'); }
    finally { setLoading(false); }
  };

  const handle2faVerify = async e => {
    e?.preventDefault();
    setError(''); setL2fa(true);
    try {
      const res  = await apiFetch('/api/auth/2fa/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId2fa, otp: otp2fa.trim() })
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Invalid code.'); }
      else {
        localStorage.setItem('npdms_auth_user', JSON.stringify(data.user));
        if (data.token) localStorage.setItem('npdms_auth_token', data.token);
        onLoginSuccess(data.user);
      }
    } catch { setError('Network error.'); }
    finally { setL2fa(false); }
  };

  const resend2fa = async () => {
    try {
      const res  = await apiFetch('/api/auth/2fa/resend', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId2fa })
      });
      const data = await res.json();
      if (data.success) { setDemo2fa(data.demoOtp || ''); setError(''); }
    } catch {}
  };

  const faydaSendOtp = async () => {
    setError(''); setFLoad(true);
    try {
      const res  = await apiFetch('/api/auth/fayda-otp/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fayda_fin: fin.trim(), facility_id: facilityId })
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Failed to send OTP.'); }
      else { setFMask(data.maskedPhone || ''); setFDemo(data.demoOtp || ''); setFStep(2); setFOtp(''); }
    } catch { setError('Network error.'); }
    finally { setFLoad(false); }
  };

  const faydaVerifyOtp = async () => {
    setError(''); setLoading(true);
    try {
      const res  = await apiFetch('/api/auth/fayda-otp/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fayda_fin: fin.trim(), otp: faydaOtp.trim(), facility_id: facilityId, biometric_verified: false })
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'OTP verification failed.'); }
      else {
        localStorage.setItem('npdms_auth_user', JSON.stringify(data.user));
        if (data.token) localStorage.setItem('npdms_auth_token', data.token);
        onLoginSuccess(data.user);
      }
    } catch { setError('Network error.'); }
    finally { setLoading(false); }
  };

  const fpRequestOtp = async e => {
    e?.preventDefault();
    setFpErr(''); setFpLoad(true);
    try {
      const res  = await apiFetch('/api/auth/forgot-password/request-otp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: fpId.trim() })
      });
      const data = await res.json();
      if (!res.ok) { setFpErr(data.error || 'Account not found.'); }
      else { setFpMasked(data.maskedPhone || ''); setFpDemo(data.demoOtp || ''); setFpStep(2); }
    } catch { setFpErr('Network error.'); }
    finally { setFpLoad(false); }
  };

  const fpReset = async e => {
    e?.preventDefault();
    setFpErr('');
    if (fpPw.length < 6) { setFpErr('Password must be at least 6 characters.'); return; }
    if (fpPw !== fpPw2) { setFpErr('Passwords do not match.'); return; }
    setFpLoad(true);
    try {
      const res  = await apiFetch('/api/auth/forgot-password/reset', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: fpId.trim(), otp: fpOtp.trim(), new_password: fpPw })
      });
      const data = await res.json();
      if (!res.ok) { setFpErr(data.error || 'Reset failed.'); }
      else { setFpOk(data.message || 'Password reset successfully!'); setFpStep(3); setPassword(fpPw); setUsername(fpId.trim()); }
    } catch { setFpErr('Network error.'); }
    finally { setFpLoad(false); }
  };

  const resetForgot = () => { setShowForgot(false); setFpStep(1); setFpId(''); setFpOtp(''); setFpPw(''); setFpPw2(''); setFpErr(''); setFpOk(''); };

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen flex font-sans text-slate-100 overflow-hidden relative bg-[#07101f]">

      {/* ── Background ─────────────────────────────────────────────────────── */}
      <div className="fixed inset-0 bg-gradient-to-br from-[#020c1b] via-[#071428] to-[#030b18] z-0" />
      {/* Orbs */}
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-32 -left-32 w-[500px] h-[500px] rounded-full opacity-20"
          style={{ background: 'radial-gradient(circle, #0ea5e9, transparent 70%)', animation: 'orb1 18s ease-in-out infinite alternate' }} />
        <div className="absolute -bottom-48 -right-32 w-[600px] h-[600px] rounded-full opacity-15"
          style={{ background: 'radial-gradient(circle, #6366f1, transparent 70%)', animation: 'orb2 22s ease-in-out infinite alternate' }} />
        <div className="absolute top-1/2 left-1/3 w-[400px] h-[400px] rounded-full opacity-10"
          style={{ background: 'radial-gradient(circle, #10b981, transparent 70%)', animation: 'orb3 26s ease-in-out infinite alternate-reverse' }} />
      </div>
      {/* Dot grid */}
      <div className="fixed inset-0 z-0 opacity-[0.06] pointer-events-none"
        style={{ backgroundImage: 'radial-gradient(circle, #60a5fa 1px, transparent 1px)', backgroundSize: '36px 36px' }} />
      <div className="fixed inset-0 z-0"><HealthTechBg variant="dark" /></div>

      <style>{`
        @keyframes orb1 { from { transform: translate(0,0) scale(1); } to { transform: translate(60px,80px) scale(1.1); } }
        @keyframes orb2 { from { transform: translate(0,0) scale(1); } to { transform: translate(-50px,-70px) scale(1.08); } }
        @keyframes orb3 { from { transform: translate(0,0) scale(1); } to { transform: translate(40px,-50px) scale(0.92); } }
      `}</style>

      {/* ── LEFT HERO PANEL ────────────────────────────────────────────────── */}
      <div className="hidden lg:flex flex-col justify-between w-[46%] min-h-screen relative z-10 p-10 xl:p-14">
        {/* Top badge */}
        <div className="flex items-center gap-2 text-xs text-slate-400 font-medium">
          <div className="w-5 h-5 rounded-md bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center">
            <HeartPulse className="w-3 h-3 text-white" />
          </div>
          <span>Federal Democratic Republic of Ethiopia · Ministry of Health</span>
        </div>

        {/* Hero text */}
        <div className="space-y-6">
          <div className="inline-flex items-center gap-2 bg-sky-500/10 border border-sky-500/20 rounded-full px-3 py-1 text-xs text-sky-400 font-semibold">
            <div className="w-1.5 h-1.5 rounded-full bg-sky-400 animate-pulse" />
            Unified Health Identity & EHR System
          </div>
          <h1 className="text-4xl xl:text-5xl font-black leading-tight text-white">
            One Patient.<br />One Record.
            <span className="block text-transparent bg-clip-text bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 mt-1">
              Treated Anywhere<br />in Ethiopia.
            </span>
          </h1>
          <p className="text-sm text-slate-400 leading-relaxed max-w-md">
            Seamless longitudinal medical records anchored to verified Ethiopian Fayda National Digital IDs — synchronizing patient histories, surgeries, allergies, prescriptions, and maternal health across all regional and specialized facilities.
          </p>

          {/* Stats */}
          <div className="grid grid-cols-2 gap-3 pt-2">
            {[
              { icon: '🏥', val: '20+', label: 'Connected Hospitals' },
              { icon: '🧬', val: 'Fayda', label: 'Biometric Identity' },
              { icon: '🤖', val: 'AI-Powered', label: 'Clinical Engine' },
              { icon: '🔐', val: 'HL7 FHIR R4', label: 'Interoperable' },
            ].map(s => (
              <div key={s.label} className="flex items-center gap-3 bg-white/4 border border-white/8 rounded-xl p-3">
                <span className="text-xl">{s.icon}</span>
                <div>
                  <div className="text-sm font-bold text-white">{s.val}</div>
                  <div className="text-[11px] text-slate-500">{s.label}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer credit */}
        <div className="text-[11px] text-slate-600 space-y-1">
          <div>NPDMS Ethiopia © {new Date().getFullYear()} · Proclamation No. 1110/2019 · HL7 FHIR R4</div>
          <div>
            🛠 Developed by{' '}
            <a href="https://my-portfolio-psi-indol-75.vercel.app/" target="_blank" rel="noopener noreferrer"
              className="text-sky-500 hover:text-sky-400 underline underline-offset-2 transition">
              Worku Fikadu
            </a>
          </div>
        </div>
      </div>

      {/* ── RIGHT FORM PANEL ───────────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col items-center justify-center relative z-10 p-4 sm:p-8 min-h-screen">

        {/* Mobile logo */}
        <div className="lg:hidden mb-6 text-center space-y-1">
          <div className="inline-flex items-center gap-2">
            <HeartPulse className="w-6 h-6 text-sky-400" />
            <span className="text-lg font-black text-white">NPDMS Ethiopia</span>
          </div>
          <p className="text-xs text-slate-500">Ministry of Health · National Patient Data System</p>
        </div>

        <div className="w-full max-w-md">
          {/* ── Card ─────────────────────────────────────────────────────── */}
          <div className="bg-slate-900/80 backdrop-blur-xl border border-slate-700/60 rounded-2xl p-6 sm:p-8 shadow-2xl">

            {/* ════════════ STEP: 2FA OTP ════════════ */}
            {step2fa ? (
              <div className="space-y-5">
                <div className="text-center space-y-1">
                  <div className="w-12 h-12 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center mx-auto mb-3">
                    <Phone className="w-6 h-6 text-sky-400" />
                  </div>
                  <h2 className="text-lg font-bold text-white">Two-Factor Verification</h2>
                  <p className="text-xs text-slate-400">Code sent to <span className="text-slate-200 font-mono">{masked2fa}</span></p>
                </div>
                <DemoBox label="Code" value={demo2fa} />
                <OtpInput value={otp2fa} onChange={setOtp2fa} />
                <ErrorBox msg={error} />
                <PrimaryBtn loading={loading2fa} onClick={handle2faVerify}>
                  <CheckCircle2 className="w-4 h-4" /> Verify & Sign In
                </PrimaryBtn>
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <button onClick={() => { setStep2fa(false); setError(''); }} className="hover:text-slate-300 transition flex items-center gap-1 cursor-pointer">
                    <ArrowLeft className="w-3 h-3" /> Back
                  </button>
                  <button onClick={resend2fa} className="hover:text-sky-400 transition flex items-center gap-1 cursor-pointer">
                    <RefreshCw className="w-3 h-3" /> Resend code
                  </button>
                </div>
              </div>

            ) : (
              <>
                {/* ── Tabs ─────────────────────────────────────────────── */}
                <div className="flex bg-slate-800/60 rounded-xl p-1 mb-6 gap-1">
                  {[
                    { id: 'staff', label: '🏥 Staff Login' },
                    { id: 'fayda', label: '🪪 Fayda / FIN' },
                  ].map(t => (
                    <button
                      key={t.id}
                      onClick={() => { setTab(t.id); setError(''); setFStep(1); }}
                      className={`flex-1 py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${tab === t.id ? 'bg-sky-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'}`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>

                {/* ════════ STAFF LOGIN ════════ */}
                {tab === 'staff' && (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <div>
                      <h2 className="text-lg font-bold text-white">Healthcare Portal Login</h2>
                      <p className="text-xs text-slate-500 mt-0.5">Sign in with your NPDMS credentials</p>
                    </div>

                    {/* Facility */}
                    <div className="space-y-1.5">
                      <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wide">Healthcare Institution</label>
                      <div className="relative">
                        <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                        <select
                          value={facilityId}
                          onChange={e => setFacId(e.target.value)}
                          className="w-full pl-10 pr-8 py-3 bg-slate-800/80 border border-slate-700 rounded-xl text-slate-100 text-sm focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/40 transition appearance-none"
                        >
                          {allFacilities.map(f => (
                            <option key={f.id} value={f.id}>{f.name} — {f.region}</option>
                          ))}
                        </select>
                        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                      </div>
                    </div>

                    {/* Username */}
                    <InputField
                      label="Professional ID / Username"
                      value={username}
                      onChange={setUsername}
                      placeholder="e.g. dr_abebe"
                      icon={User}
                      autoFocus
                    />

                    {/* Password */}
                    <InputField
                      label="Password"
                      type={showPw ? 'text' : 'password'}
                      value={password}
                      onChange={setPassword}
                      placeholder="••••••••"
                      icon={Lock}
                      rightEl={
                        <button type="button" onClick={() => setShowPw(p => !p)} className="text-slate-500 hover:text-slate-300 cursor-pointer transition">
                          {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      }
                    />

                    <ErrorBox msg={error} />

                    <PrimaryBtn type="submit" loading={loading}>
                      Sign In <ArrowRight className="w-4 h-4" />
                    </PrimaryBtn>

                    <button
                      type="button"
                      onClick={() => { setShowForgot(true); setFpId(username); setFpStep(1); setFpErr(''); setFpOk(''); }}
                      className="w-full text-center text-xs text-slate-500 hover:text-sky-400 transition cursor-pointer pt-1"
                    >
                      Forgot password?
                    </button>
                  </form>
                )}

                {/* ════════ FAYDA / FIN LOGIN ════════ */}
                {tab === 'fayda' && (
                  <div className="space-y-4">
                    <div>
                      <h2 className="text-lg font-bold text-white">Fayda National ID Login</h2>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {faydaStep === 1 ? 'Enter your 12-digit Fayda National ID (FIN)' : `OTP sent to ${faydaMasked}`}
                      </p>
                    </div>

                    {/* Facility for Fayda too */}
                    <div className="relative">
                      <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                      <select
                        value={facilityId}
                        onChange={e => setFacId(e.target.value)}
                        className="w-full pl-10 pr-8 py-3 bg-slate-800/80 border border-slate-700 rounded-xl text-slate-100 text-sm focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/40 transition appearance-none"
                      >
                        {allFacilities.map(f => (
                          <option key={f.id} value={f.id}>{f.name} — {f.region}</option>
                        ))}
                      </select>
                      <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                    </div>

                    {faydaStep === 1 && (
                      <>
                        <InputField
                          label="Fayda FIN"
                          value={fin}
                          onChange={setFin}
                          placeholder="e.g. 1985-7821-4923"
                          icon={Fingerprint}
                          autoFocus
                        />
                        <ErrorBox msg={error} />
                        <PrimaryBtn loading={faydaLoad} onClick={faydaSendOtp}>
                          <Phone className="w-4 h-4" /> Send OTP to Phone
                        </PrimaryBtn>
                      </>
                    )}

                    {faydaStep === 2 && (
                      <>
                        <DemoBox label="OTP" value={faydaDemo} />
                        <OtpInput value={faydaOtp} onChange={setFOtp} />
                        <ErrorBox msg={error} />
                        <PrimaryBtn loading={loading} onClick={faydaVerifyOtp}>
                          <CheckCircle2 className="w-4 h-4" /> Verify & Sign In
                        </PrimaryBtn>
                        <button onClick={() => { setFStep(1); setError(''); }} className="w-full text-xs text-center text-slate-500 hover:text-slate-300 cursor-pointer flex items-center justify-center gap-1 transition">
                          <ArrowLeft className="w-3 h-3" /> Change FIN
                        </button>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Mobile developer credit */}
          <p className="lg:hidden text-center text-[11px] text-slate-600 mt-4">
            🛠 Developed by{' '}
            <a href="https://my-portfolio-psi-indol-75.vercel.app/" target="_blank" rel="noopener noreferrer"
              className="text-sky-500 hover:text-sky-400 underline underline-offset-2">
              Worku Fikadu
            </a>
            {' '}· NPDMS Ethiopia © {new Date().getFullYear()}
          </p>
        </div>
      </div>

      {/* ══════════════════════════════════════════════════════════════════════
          FORGOT PASSWORD MODAL
      ══════════════════════════════════════════════════════════════════════ */}
      {showForgot && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-5 animate-in zoom-in-95 duration-150">

            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-sky-400" />
                <span className="font-bold text-white">
                  {fpStep === 1 ? 'Recover Account' : fpStep === 2 ? 'Verify & Reset' : 'Password Reset'}
                </span>
              </div>
              <button onClick={resetForgot} className="text-slate-500 hover:text-slate-300 cursor-pointer transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Step dots */}
            <div className="flex gap-2 justify-center">
              {[1, 2, 3].map(s => (
                <div key={s} className={`h-1.5 rounded-full transition-all duration-300 ${s === fpStep ? 'w-8 bg-sky-500' : s < fpStep ? 'w-4 bg-sky-700' : 'w-4 bg-slate-700'}`} />
              ))}
            </div>

            {/* Step 1: enter identifier */}
            {fpStep === 1 && (
              <form onSubmit={fpRequestOtp} className="space-y-4">
                <p className="text-xs text-slate-400">Enter your username or email to receive a reset code via SMS.</p>
                <InputField
                  label="Username or Email"
                  value={fpId}
                  onChange={setFpId}
                  placeholder="e.g. dr_abebe"
                  icon={User}
                  autoFocus
                />
                <ErrorBox msg={fpErr} />
                <PrimaryBtn type="submit" loading={fpLoad}>
                  Send Reset Code <ArrowRight className="w-4 h-4" />
                </PrimaryBtn>
              </form>
            )}

            {/* Step 2: enter OTP + new password */}
            {fpStep === 2 && (
              <form onSubmit={fpReset} className="space-y-4">
                <p className="text-xs text-slate-400">Code sent to <span className="text-slate-200 font-mono">{fpMasked}</span></p>
                <DemoBox label="Code" value={fpDemoOtp} />
                <InputField label="Verification Code" value={fpOtp} onChange={setFpOtp} placeholder="6-digit code" icon={KeyRound} autoFocus />
                <InputField
                  label="New Password"
                  type={showFpPw ? 'text' : 'password'}
                  value={fpPw}
                  onChange={setFpPw}
                  placeholder="Min 6 characters"
                  icon={Lock}
                  rightEl={
                    <button type="button" onClick={() => setShowFpPw(p => !p)} className="text-slate-500 hover:text-slate-300 cursor-pointer transition">
                      {showFpPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  }
                />
                <InputField label="Confirm New Password" type="password" value={fpPw2} onChange={setFpPw2} placeholder="Repeat password" icon={Lock} />
                <ErrorBox msg={fpErr} />
                <PrimaryBtn type="submit" loading={fpLoad}>
                  Reset Password <ArrowRight className="w-4 h-4" />
                </PrimaryBtn>
              </form>
            )}

            {/* Step 3: success */}
            {fpStep === 3 && (
              <div className="text-center space-y-4 py-2">
                <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
                <div>
                  <p className="font-bold text-white text-sm">Password Reset Successfully!</p>
                  <p className="text-xs text-slate-400 mt-1">{fpOk}</p>
                </div>
                <PrimaryBtn onClick={resetForgot}>
                  Back to Login <ArrowRight className="w-4 h-4" />
                </PrimaryBtn>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
