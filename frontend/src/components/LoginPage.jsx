// frontend/src/components/LoginPage.jsx — Clear, Fast, Professional NPDMS Login
import React, { useState, useEffect, useRef } from 'react';
import { apiFetch } from '../api';
import HealthTechBg from './HealthTechBg';
import {
  Shield, Eye, EyeOff, Fingerprint, ArrowRight, ArrowLeft,
  CheckCircle2, AlertCircle, Loader2, Lock, KeyRound, Phone,
  RefreshCw, ChevronDown, Building2, User, X, Clock
} from 'lucide-react';

// ── Fallback Ethiopian Facility List ──────────────────────────────────────────
const DEFAULT_FACILITIES = [
  { id: 'FAC-JUMC',  name: 'Jimma Medical Center (JMC)',               code: 'JMC-ETH',    region: 'Oromia' },
  { id: 'FAC-TASH',  name: 'Tikur Anbessa (Black Lion) Hosp.',         code: 'TASH-ETH',   region: 'Addis Ababa' },
  { id: 'FAC-ALERT', name: 'ALERT Hospital',                           code: 'ALERT-ETH',  region: 'Addis Ababa' },
  { id: 'FAC-YEKAT', name: 'Yekatit 12 Hospital Medical College',      code: 'YEK12-ETH',  region: 'Addis Ababa' },
  { id: 'FAC-GHION', name: "St. Paul's Hospital Millennium Med. Col.", code: 'SPHMMC-ETH', region: 'Addis Ababa' },
  { id: 'FAC-SHENEN',name: 'Shenen Gibe General Hospital',             code: 'SGGH-ETH',   region: 'Oromia' },
  { id: 'FAC-AGARO', name: 'Agaro General Hospital',                   code: 'AGARO-ETH',  region: 'Oromia' },
  { id: 'FAC-NEKMT', name: 'Nekemte Specialized Hospital',             code: 'NSH-ETH',    region: 'Oromia' },
  { id: 'FAC-GONDAR',name: 'Univ. of Gondar Comprehensive Hospital',   code: 'UOG-ETH',    region: 'Amhara' },
  { id: 'FAC-HAWASA',name: 'Hawassa Univ. Comprehensive Referral H.',  code: 'HUCSH-ETH',  region: 'Sidama' },
  { id: 'FAC-MEKELE',name: 'Ayder Comprehensive Specialized Hospital', code: 'AYDER-ETH',  region: 'Tigray' },
  { id: 'FAC-DESIE', name: 'Dessie Comprehensive Specialized Hospital',code: 'DCSH-ETH',   region: 'Amhara' },
  { id: 'FAC-ADAMA', name: 'Adama Hospital Medical College',           code: 'AHMC-ETH',   region: 'Oromia' },
];

// ── Quick-select clinical roles for fast portal switching ─────────────────────
const QUICK_ROLES = [
  { label: 'Doctor',     icon: '🩺', username: 'dr_abebe',     facId: 'FAC-JUMC', twoFa: true  },
  { label: 'Nurse',      icon: '👩‍⚕️', username: 'nurse_fatuma', facId: 'FAC-JUMC', twoFa: false },
  { label: 'Pharmacy',   icon: '💊', username: 'pharm_tigist', facId: 'FAC-JUMC', twoFa: false },
  { label: 'Lab Tech',   icon: '🔬', username: 'lab_dawit',    facId: 'FAC-JUMC', twoFa: false },
  { label: 'Records',    icon: '📋', username: 'reg_almaz',    facId: 'FAC-JUMC', twoFa: false },
  { label: 'Admin',      icon: '🛡️', username: 'admin_worku',  facId: 'FAC-JUMC', twoFa: true  },
];

// ── Ethiopian National Emblem SVG ─────────────────────────────────────────────
function EthioEmblem({ size = 'md' }) {
  const box = size === 'sm' ? 'w-7 h-7 rounded-lg' : 'w-9 h-9 rounded-xl';
  const inner = size === 'sm' ? 'rounded-[6px]' : 'rounded-[10px]';
  const star = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <div className={`${box} bg-gradient-to-tr from-sky-600 via-indigo-600 to-emerald-500 p-0.5 shadow-md flex items-center justify-center shrink-0`}>
      <div className={`w-full h-full bg-slate-950 ${inner} flex items-center justify-center text-amber-400`}>
        <svg viewBox="0 0 100 100" className={`${star} fill-current`}>
          <polygon points="50,15 61,38 85,38 66,53 73,77 50,62 27,77 34,53 15,38 39,38" />
        </svg>
      </div>
    </div>
  );
}

// ── Reusable UI Primitives ────────────────────────────────────────────────────
function InputField({ label, rightLabel, type = 'text', value, onChange, placeholder, icon: Icon, rightEl, autoFocus, disabled }) {
  return (
    <div className="space-y-1.5">
      {(label || rightLabel) && (
        <div className="flex items-center justify-between">
          {label && <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wide">{label}</label>}
          {rightLabel}
        </div>
      )}
      <div className="relative">
        {Icon && <Icon className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />}
        <input
          type={type}
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder}
          autoFocus={autoFocus}
          disabled={disabled}
          className={`w-full ${Icon ? 'pl-10' : 'pl-4'} ${rightEl ? 'pr-10' : 'pr-4'} py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-slate-100 placeholder-slate-500 text-sm focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/40 transition disabled:opacity-50`}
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

function DemoBox({ label, value, onFill }) {
  if (!value) return null;
  return (
    <div className="flex items-center justify-between gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2 text-xs text-amber-300">
      <div className="flex items-center gap-2">
        <span className="font-semibold">{label}:</span>
        <span className="font-mono tracking-widest font-bold text-amber-200">{value}</span>
        <span className="text-amber-500/80 hidden sm:inline">(Simulation)</span>
      </div>
      {onFill && (
        <button
          type="button"
          onClick={() => onFill(value)}
          className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 font-bold text-[11px] border border-amber-400/30 transition cursor-pointer shrink-0"
        >
          Auto-Fill
        </button>
      )}
    </div>
  );
}

function PrimaryBtn({ children, onClick, loading, disabled, type = 'button' }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={loading || disabled}
      className="w-full flex items-center justify-center gap-2 py-2.5 px-6 bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 disabled:from-slate-700 disabled:to-slate-700 disabled:text-slate-500 text-white font-bold rounded-xl transition text-sm cursor-pointer disabled:cursor-not-allowed shadow-lg shadow-sky-950/40"
    >
      {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : children}
    </button>
  );
}

// ── Rock-solid 6-digit OTP input (typing, paste, autofill, backspace, arrows) ─
function OtpInput({ value, onChange }) {
  const inputRefs = useRef([]);
  const cleanVal = String(value || '').replace(/\D/g, '').slice(0, 6);
  const chars = Array.from({ length: 6 }, (_, i) => cleanVal[i] || '');

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  const updateDigit = (index, raw) => {
    const typed = raw.replace(/\D/g, '');
    if (!typed) {
      // Cleared this cell
      const next = [...chars];
      next[index] = '';
      onChange(next.join('').slice(0, 6));
      return;
    }
    if (typed.length > 1) {
      // Multi-digit input (autofill or paste via onChange)
      const merged = typed.slice(0, 6);
      onChange(merged);
      const focusIdx = Math.min(merged.length, 5);
      inputRefs.current[focusIdx]?.focus();
      return;
    }
    const next = [...chars];
    next[index] = typed;
    onChange(next.join('').slice(0, 6));
    if (index < 5) inputRefs.current[index + 1]?.focus();
  };

  const handleKeyDown = (index, e) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      const next = [...chars];
      if (next[index]) {
        next[index] = '';
        onChange(next.join(''));
      } else if (index > 0) {
        next[index - 1] = '';
        onChange(next.join(''));
        inputRefs.current[index - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (pasted) {
      onChange(pasted);
      const focusIdx = Math.min(pasted.length - 1, 5);
      inputRefs.current[Math.max(focusIdx, 0)]?.focus();
    }
  };

  return (
    <div className="flex gap-2 justify-center">
      {chars.map((ch, i) => (
        <input
          key={i}
          ref={el => { inputRefs.current[i] = el; }}
          type="text"
          inputMode="numeric"
          autoComplete={i === 0 ? 'one-time-code' : 'off'}
          maxLength={6}
          value={ch}
          onChange={e => updateDigit(i, e.target.value)}
          onKeyDown={e => handleKeyDown(i, e)}
          onPaste={handlePaste}
          onFocus={e => e.target.select()}
          aria-label={`OTP digit ${i + 1}`}
          className="w-11 h-12 text-center text-xl font-bold bg-slate-800 border border-slate-600 rounded-xl text-white focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/40 transition"
        />
      ))}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════════════════
export default function LoginPage({ onLoginSuccess, facilities = [], lang = 'en', setLang }) {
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
  const [step2fa, setStep2fa]         = useState(false);
  const [userId2fa, setUid]           = useState('');
  const [otp2fa, setOtp2fa]           = useState('');
  const [masked2fa, setMasked]        = useState('');
  const [demo2fa, setDemo2fa]         = useState('');
  const [challenge2fa, setCh2fa]      = useState('');
  const [loading2fa, setL2fa]         = useState(false);

  // ── Fayda state ─────────────────────────────────────────────────────────────
  const [fin, setFin]                 = useState('1985-7821-4923');
  const [faydaStep, setFStep]         = useState(1);      // 1=FIN, 2=OTP
  const [faydaOtp, setFOtp]           = useState('');
  const [faydaMasked, setFMask]       = useState('');
  const [faydaDemo, setFDemo]         = useState('');
  const [faydaChallenge, setFCh]      = useState('');
  const [faydaLoad, setFLoad]         = useState(false);

  // ── Forgot password state ───────────────────────────────────────────────────
  const [showForgot, setShowForgot] = useState(false);
  const [fpStep, setFpStep]         = useState(1);
  const [fpId, setFpId]             = useState('');
  const [fpOtp, setFpOtp]           = useState('');
  const [fpDemoOtp, setFpDemo]      = useState('');
  const [fpChallenge, setFpCh]      = useState('');
  const [fpMasked, setFpMasked]     = useState('');
  const [fpPw, setFpPw]             = useState('');
  const [fpPw2, setFpPw2]           = useState('');
  const [fpLoad, setFpLoad]         = useState(false);
  const [fpErr, setFpErr]           = useState('');
  const [fpOk, setFpOk]             = useState('');
  const [showFpPw, setShowFpPw]     = useState(false);

  const activeQuickRole = QUICK_ROLES.find(r => r.username === username.trim().toLowerCase());

  const handleSelectQuickRole = (role) => {
    setUsername(role.username);
    setPassword('demo123');
    setError('');
  };

  // ── Auth Handlers ───────────────────────────────────────────────────────────
  const completeLogin = (user, token) => {
    localStorage.setItem('npdms_auth_user', JSON.stringify(user));
    localStorage.setItem('npdms_last_activity', String(Date.now()));
    if (token) localStorage.setItem('npdms_auth_token', token);
    onLoginSuccess(user);
  };

  const handleLogin = async e => {
    e?.preventDefault();
    if (!username.trim()) { setError('Please enter your username or professional ID.'); return; }
    if (!password) { setError('Please enter your password.'); return; }
    setError(''); setLoading(true);
    try {
      const res  = await apiFetch('/api/auth/login', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password, facility_id: facilityId })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Authentication failed.');
      } else if (data.requires2FA) {
        setStep2fa(true);
        setUid(data.userId);
        setMasked(data.maskedPhone || '');
        setDemo2fa(data.demoOtp || '');
        setCh2fa(data.challengeToken || '');
        setOtp2fa('');
      } else {
        completeLogin(data.user, data.token);
      }
    } catch {
      setError('Network error. Check connection and retry.');
    } finally {
      setLoading(false);
    }
  };

  const handle2faVerify = async e => {
    e?.preventDefault();
    const cleanOtp = otp2fa.replace(/\D/g, '');
    if (cleanOtp.length < 6) {
      setError('Please enter the full 6-digit verification code.');
      return;
    }
    setError(''); setL2fa(true);
    try {
      const res  = await apiFetch('/api/auth/2fa/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId2fa, otp: cleanOtp, challenge_token: challenge2fa })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Invalid verification code.');
      } else {
        completeLogin(data.user, data.token);
      }
    } catch {
      setError('Network error. Check connection and retry.');
    } finally {
      setL2fa(false);
    }
  };

  const resend2fa = async () => {
    setError('');
    try {
      const res  = await apiFetch('/api/auth/2fa/resend', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: userId2fa, facility_id: facilityId })
      });
      const data = await res.json();
      if (data.success) {
        setDemo2fa(data.demoOtp || '');
        setCh2fa(data.challengeToken || '');
        setOtp2fa('');
      } else {
        setError(data.error || 'Could not resend code.');
      }
    } catch {
      setError('Network error resending code.');
    }
  };

  const faydaSendOtp = async e => {
    e?.preventDefault();
    if (!fin.trim()) { setError('Please enter your 12-digit Fayda National ID (FIN).'); return; }
    setError(''); setFLoad(true);
    try {
      const res  = await apiFetch('/api/auth/fayda-otp/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fayda_fin: fin.trim(), facility_id: facilityId })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Failed to send OTP.');
      } else {
        setFMask(data.maskedPhone || '');
        setFDemo(data.demoOtp || '');
        setFCh(data.challengeToken || '');
        setFStep(2);
        setFOtp('');
      }
    } catch {
      setError('Network error connecting to Fayda service.');
    } finally {
      setFLoad(false);
    }
  };

  const faydaVerifyOtp = async e => {
    e?.preventDefault();
    const cleanOtp = faydaOtp.replace(/\D/g, '');
    if (cleanOtp.length < 6) {
      setError('Please enter the full 6-digit OTP code.');
      return;
    }
    setError(''); setLoading(true);
    try {
      const res  = await apiFetch('/api/auth/fayda-otp/verify', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fayda_fin: fin.trim(),
          otp: cleanOtp,
          facility_id: facilityId,
          biometric_verified: false,
          challenge_token: faydaChallenge
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'OTP verification failed.');
      } else {
        completeLogin(data.user, data.token);
      }
    } catch {
      setError('Network error verifying OTP.');
    } finally {
      setLoading(false);
    }
  };

  const fpRequestOtp = async e => {
    e?.preventDefault();
    if (!fpId.trim()) { setFpErr('Please enter your username or email.'); return; }
    setFpErr(''); setFpLoad(true);
    try {
      const res  = await apiFetch('/api/auth/forgot-password/request-otp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: fpId.trim() })
      });
      const data = await res.json();
      if (!res.ok) {
        setFpErr(data.error || 'Account not found.');
      } else {
        setFpMasked(data.maskedPhone || '');
        setFpDemo(data.demoOtp || '');
        setFpCh(data.challengeToken || '');
        setFpStep(2);
      }
    } catch {
      setFpErr('Network error.');
    } finally {
      setFpLoad(false);
    }
  };

  const fpReset = async e => {
    e?.preventDefault();
    setFpErr('');
    if (!fpOtp.trim()) { setFpErr('Please enter the verification code.'); return; }
    if (fpPw.length < 6) { setFpErr('Password must be at least 6 characters.'); return; }
    if (fpPw !== fpPw2) { setFpErr('Passwords do not match.'); return; }
    setFpLoad(true);
    try {
      const res  = await apiFetch('/api/auth/forgot-password/reset', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: fpId.trim(),
          otp: fpOtp.trim(),
          new_password: fpPw,
          challenge_token: fpChallenge
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setFpErr(data.error || 'Reset failed.');
      } else {
        setFpOk(data.message || 'Password reset successfully!');
        setFpStep(3);
        setPassword(fpPw);
        setUsername(fpId.trim());
      }
    } catch {
      setFpErr('Network error.');
    } finally {
      setFpLoad(false);
    }
  };

  const resetForgot = () => {
    setShowForgot(false); setFpStep(1); setFpId(''); setFpOtp('');
    setFpPw(''); setFpPw2(''); setFpErr(''); setFpOk(''); setFpCh('');
  };

  // ── Render ──────────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen flex flex-col font-sans text-slate-100 overflow-x-hidden relative bg-[#07101f]">

      {/* ── Background layers ──────────────────────────────────────────────── */}
      <div className="fixed inset-0 bg-gradient-to-br from-[#020c1b] via-[#071428] to-[#030b18] z-0" />
      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-32 -left-32 w-[500px] h-[500px] rounded-full opacity-20"
          style={{ background: 'radial-gradient(circle, #0ea5e9, transparent 70%)', animation: 'orb1 18s ease-in-out infinite alternate' }} />
        <div className="absolute -bottom-48 -right-32 w-[600px] h-[600px] rounded-full opacity-15"
          style={{ background: 'radial-gradient(circle, #6366f1, transparent 70%)', animation: 'orb2 22s ease-in-out infinite alternate' }} />
        <div className="absolute top-1/2 left-1/3 w-[400px] h-[400px] rounded-full opacity-10"
          style={{ background: 'radial-gradient(circle, #10b981, transparent 70%)', animation: 'orb3 26s ease-in-out infinite alternate-reverse' }} />
      </div>
      <div className="fixed inset-0 z-0 opacity-[0.06] pointer-events-none"
        style={{ backgroundImage: 'radial-gradient(circle, #60a5fa 1px, transparent 1px)', backgroundSize: '36px 36px' }} />
      <div className="fixed inset-0 z-0"><HealthTechBg variant="dark" /></div>

      <style>{`
        @keyframes orb1 { from { transform: translate(0,0) scale(1); } to { transform: translate(60px,80px) scale(1.1); } }
        @keyframes orb2 { from { transform: translate(0,0) scale(1); } to { transform: translate(-50px,-70px) scale(1.08); } }
        @keyframes orb3 { from { transform: translate(0,0) scale(1); } to { transform: translate(40px,-50px) scale(0.92); } }
      `}</style>

      {/* ── TOP SYSTEM HEADER BAR (Always shows full system name!) ──────────── */}
      <header className="relative z-20 px-4 sm:px-8 py-3 border-b border-slate-800/80 bg-slate-950/70 backdrop-blur-md flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <EthioEmblem />
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-base sm:text-lg font-black tracking-tight text-white">NPDMS</span>
              <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-300 border border-sky-500/30">
                Ethiopia MOH
              </span>
            </div>
            <p className="text-[11px] sm:text-xs text-slate-400 font-medium truncate">
              National Patient Data Management System · FDRE Ministry of Health
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <div className="hidden md:flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-[11px] font-semibold text-emerald-300">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span>National Health Spine Online</span>
          </div>

          {setLang && (
            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5 text-[11px] font-bold">
              {[
                { code: 'en', label: 'EN' },
                { code: 'om', label: 'OM' },
                { code: 'am', label: 'አማ' },
              ].map(l => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => setLang(l.code)}
                  className={`px-2 py-1 rounded-md transition cursor-pointer ${
                    lang === l.code ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {/* ── MAIN TWO-COLUMN CONTENT ────────────────────────────────────────── */}
      <div className="flex-1 flex flex-col lg:flex-row relative z-10">

        {/* ── LEFT HERO PANEL ──────────────────────────────────────────────── */}
        <div className="hidden lg:flex flex-col justify-between w-[48%] p-10 xl:p-14">
          <div className="space-y-6 my-auto">
            <div className="inline-flex items-center gap-2 bg-sky-500/10 border border-sky-500/25 rounded-full px-3.5 py-1 text-xs text-sky-300 font-semibold">
              <Shield className="w-3.5 h-3.5 text-sky-400" />
              <span>National Patient Data Management System (NPDMS)</span>
            </div>

            <h1 className="text-4xl xl:text-5xl font-black leading-tight text-white">
              One Patient.<br />One Record.
              <span className="block text-transparent bg-clip-text bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 mt-1">
                Treated Anywhere<br />in Ethiopia.
              </span>
            </h1>

            <p className="text-sm text-slate-400 leading-relaxed max-w-md">
              Unified longitudinal electronic health records anchored to verified Ethiopian Fayda National Digital IDs — synchronizing histories, labs, surgeries, and prescriptions across regional hospitals.
            </p>

            {/* Key Capabilities */}
            <div className="grid grid-cols-2 gap-3 pt-1 max-w-lg">
              {[
                { icon: '🏥', val: `${allFacilities.length}+ Hospitals`, label: 'Connected Network' },
                { icon: '🧬', val: 'Fayda FIN', label: 'National Digital ID' },
                { icon: '🤖', val: 'Clinical AI', label: 'SOAP & Diagnostics' },
                { icon: '🔐', val: '20-Min Lock', label: 'Zero-Trust RBAC + 2FA' },
              ].map(s => (
                <div key={s.label} className="flex items-center gap-3 bg-white/[0.04] border border-white/[0.08] rounded-xl p-3">
                  <span className="text-xl">{s.icon}</span>
                  <div>
                    <div className="text-sm font-bold text-white">{s.val}</div>
                    <div className="text-[11px] text-slate-400">{s.label}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── RIGHT LOGIN FORM PANEL ───────────────────────────────────────── */}
        <div className="flex-1 flex flex-col items-center justify-center p-4 sm:p-8">
          <div className="w-full max-w-md">
            <div className="bg-slate-900/85 backdrop-blur-xl border border-slate-700/60 rounded-2xl p-6 sm:p-7 shadow-2xl space-y-5">

              {/* Card Brand Strip — ensures System Name is ALWAYS visible on the form */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                <div className="flex items-center gap-2.5">
                  <EthioEmblem size="sm" />
                  <div>
                    <div className="text-xs font-black tracking-tight text-white">NPDMS Healthcare Portal</div>
                    <div className="text-[10px] text-slate-400">National Patient Data Management System</div>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400 bg-slate-800/80 px-2 py-1 rounded-lg border border-slate-700/70">
                  <Clock className="w-3 h-3 text-sky-400" /> 20m lock
                </span>
              </div>

              {/* ════════════ STEP: 2FA OTP ════════════ */}
              {step2fa ? (
                <form onSubmit={handle2faVerify} className="space-y-4">
                  <div className="text-center space-y-1">
                    <div className="w-11 h-11 rounded-2xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center mx-auto mb-2">
                      <Phone className="w-5 h-5 text-sky-400" />
                    </div>
                    <h2 className="text-lg font-bold text-white">Two-Factor Verification</h2>
                    <p className="text-xs text-slate-400">
                      Enter the 6-digit SMS code sent to <span className="text-slate-200 font-mono">{masked2fa}</span>
                    </p>
                  </div>

                  <DemoBox label="OTP Code" value={demo2fa} onFill={code => { setOtp2fa(code); setError(''); }} />
                  <OtpInput value={otp2fa} onChange={val => { setOtp2fa(val); if (error) setError(''); }} />
                  <ErrorBox msg={error} />

                  <PrimaryBtn type="submit" loading={loading2fa}>
                    <CheckCircle2 className="w-4 h-4" /> Verify &amp; Sign In
                  </PrimaryBtn>

                  <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                    <button
                      type="button"
                      onClick={() => { setStep2fa(false); setError(''); setOtp2fa(''); }}
                      className="hover:text-white transition flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" /> Back to login
                    </button>
                    <button
                      type="button"
                      onClick={resend2fa}
                      className="hover:text-sky-400 transition flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Resend code
                    </button>
                  </div>
                </form>

              ) : (
                <>
                  {/* ── Auth Mode Tabs ────────────────────────────────────── */}
                  <div className="flex bg-slate-800/70 rounded-xl p-1 gap-1">
                    {[
                      { id: 'staff', label: '🏥 Staff Credentials' },
                      { id: 'fayda', label: '🪪 Fayda FIN / OTP' },
                    ].map(t => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => { setTab(t.id); setError(''); setFStep(1); }}
                        className={`flex-1 py-2 text-xs font-bold rounded-lg transition cursor-pointer ${
                          tab === t.id ? 'bg-sky-600 text-white shadow' : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {/* ════════ STAFF LOGIN ════════ */}
                  {tab === 'staff' && (
                    <form onSubmit={handleLogin} className="space-y-3.5">
                      {/* Quick Role Pills */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wide">Quick Role Select</span>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                            activeQuickRole?.twoFa
                              ? 'bg-amber-500/10 text-amber-300 border-amber-500/25'
                              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                          }`}>
                            {activeQuickRole ? (activeQuickRole.twoFa ? '2FA SMS Protected' : '1-Step Instant Login') : 'Custom Account'}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {QUICK_ROLES.map(r => {
                            const selected = username.trim().toLowerCase() === r.username;
                            return (
                              <button
                                key={r.username}
                                type="button"
                                onClick={() => handleSelectQuickRole(r)}
                                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                                  selected
                                    ? 'bg-sky-600/25 border-sky-500 text-white shadow-sm'
                                    : 'bg-slate-800/60 border-slate-700/70 text-slate-400 hover:text-slate-200 hover:border-slate-600'
                                }`}
                              >
                                <span>{r.icon}</span>
                                <span className="truncate">{r.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Healthcare Institution */}
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-semibold text-slate-400 uppercase tracking-wide">
                          Healthcare Institution
                        </label>
                        <div className="relative">
                          <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                          <select
                            value={facilityId}
                            onChange={e => setFacId(e.target.value)}
                            className="w-full pl-10 pr-8 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-slate-100 text-sm focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/40 transition appearance-none"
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
                        label="Username / Professional ID"
                        value={username}
                        onChange={val => { setUsername(val); if (error) setError(''); }}
                        placeholder="e.g. dr_abebe or nurse_fatuma"
                        icon={User}
                        autoFocus
                      />

                      {/* Password */}
                      <InputField
                        label="Password"
                        rightLabel={<span className="text-[10px] text-slate-500 font-mono">Demo: demo123</span>}
                        type={showPw ? 'text' : 'password'}
                        value={password}
                        onChange={val => { setPassword(val); if (error) setError(''); }}
                        placeholder="Enter your password"
                        icon={Lock}
                        rightEl={
                          <button type="button" onClick={() => setShowPw(p => !p)} className="text-slate-500 hover:text-slate-300 cursor-pointer transition" aria-label="Toggle password visibility">
                            {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        }
                      />

                      <ErrorBox msg={error} />

                      <PrimaryBtn type="submit" loading={loading}>
                        Sign In to NPDMS <ArrowRight className="w-4 h-4" />
                      </PrimaryBtn>

                      <div className="flex items-center justify-between text-xs pt-0.5">
                        <span className="text-[11px] text-slate-500">Auto-locks after 20 min idle</span>
                        <button
                          type="button"
                          onClick={() => { setShowForgot(true); setFpId(username); setFpStep(1); setFpErr(''); setFpOk(''); }}
                          className="text-sky-400 hover:text-sky-300 font-semibold transition cursor-pointer"
                        >
                          Forgot password?
                        </button>
                      </div>
                    </form>
                  )}

                  {/* ════════ FAYDA / FIN LOGIN ════════ */}
                  {tab === 'fayda' && (
                    <form onSubmit={faydaStep === 1 ? faydaSendOtp : faydaVerifyOtp} className="space-y-4">
                      <div>
                        <h2 className="text-base font-bold text-white">Fayda Digital ID Sign-In</h2>
                        <p className="text-xs text-slate-400 mt-0.5">
                          {faydaStep === 1
                            ? 'Authenticate using your 12-digit Ethiopian Fayda FIN'
                            : `Enter the 6-digit SMS OTP sent to ${faydaMasked}`}
                        </p>
                      </div>

                      {/* Facility selector */}
                      <div className="relative">
                        <Building2 className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                        <select
                          value={facilityId}
                          onChange={e => setFacId(e.target.value)}
                          className="w-full pl-10 pr-8 py-2.5 bg-slate-800/80 border border-slate-700 rounded-xl text-slate-100 text-sm focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500/40 transition appearance-none"
                        >
                          {allFacilities.map(f => (
                            <option key={f.id} value={f.id}>{f.name} — {f.region}</option>
                          ))}
                        </select>
                        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-500 pointer-events-none" />
                      </div>

                      {faydaStep === 1 ? (
                        <>
                          <InputField
                            label="Fayda National ID (FIN)"
                            rightLabel={
                              <button
                                type="button"
                                onClick={() => setFin('1985-7821-4923')}
                                className="text-[10px] text-sky-400 hover:text-sky-300 font-mono cursor-pointer"
                              >
                                Demo FIN
                              </button>
                            }
                            value={fin}
                            onChange={val => { setFin(val); if (error) setError(''); }}
                            placeholder="e.g. 1985-7821-4923"
                            icon={Fingerprint}
                            autoFocus
                          />
                          <ErrorBox msg={error} />
                          <PrimaryBtn type="submit" loading={faydaLoad}>
                            <Phone className="w-4 h-4" /> Send Verification SMS
                          </PrimaryBtn>
                        </>
                      ) : (
                        <>
                          <DemoBox label="Fayda OTP" value={faydaDemo} onFill={code => { setFOtp(code); setError(''); }} />
                          <OtpInput value={faydaOtp} onChange={val => { setFOtp(val); if (error) setError(''); }} />
                          <ErrorBox msg={error} />
                          <PrimaryBtn type="submit" loading={loading}>
                            <CheckCircle2 className="w-4 h-4" /> Verify &amp; Sign In
                          </PrimaryBtn>
                          <div className="flex items-center justify-between text-xs text-slate-400">
                            <button type="button" onClick={() => { setFStep(1); setError(''); setFOtp(''); }} className="hover:text-white cursor-pointer flex items-center gap-1 transition">
                              <ArrowLeft className="w-3.5 h-3.5" /> Change FIN
                            </button>
                            <button type="button" onClick={faydaSendOtp} className="hover:text-sky-400 cursor-pointer flex items-center gap-1 transition">
                              <RefreshCw className="w-3.5 h-3.5" /> Resend OTP
                            </button>
                          </div>
                        </>
                      )}
                    </form>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── FOOTER (with full system name + Worku Fikadu credit) ─────────────── */}
      <footer className="relative z-10 px-6 py-3.5 border-t border-slate-800/80 bg-slate-950/70 backdrop-blur-md flex flex-col sm:flex-row items-center justify-between text-[11px] text-slate-400 gap-2">
        <div className="flex items-center gap-2">
          <Shield className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          <span><strong className="text-slate-200">NPDMS Ethiopia</strong> — National Patient Data Management System · FDRE Ministry of Health</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-center">
          <span className="text-slate-500">Proclamation No. 1110/2019 · HL7 FHIR R4</span>
          <span className="text-slate-700">|</span>
          <span>
            🛠 Developed by{' '}
            <a
              href="https://my-portfolio-psi-indol-75.vercel.app/"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-sky-400 hover:text-sky-300 underline underline-offset-2 transition"
            >
              Worku Fikadu
            </a>
          </span>
        </div>
      </footer>

      {/* ══════════════════════════════════════════════════════════════════════
          FORGOT PASSWORD MODAL
      ══════════════════════════════════════════════════════════════════════ */}
      {showForgot && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl p-6 shadow-2xl space-y-5 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-sky-400" />
                <span className="font-bold text-white">
                  {fpStep === 1 ? 'NPDMS Account Recovery' : fpStep === 2 ? 'Verify & Reset Password' : 'Password Reset'}
                </span>
              </div>
              <button onClick={resetForgot} className="text-slate-500 hover:text-slate-300 cursor-pointer transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex gap-2 justify-center">
              {[1, 2, 3].map(s => (
                <div key={s} className={`h-1.5 rounded-full transition-all duration-300 ${s === fpStep ? 'w-8 bg-sky-500' : s < fpStep ? 'w-4 bg-sky-700' : 'w-4 bg-slate-700'}`} />
              ))}
            </div>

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

            {fpStep === 2 && (
              <form onSubmit={fpReset} className="space-y-3.5">
                <p className="text-xs text-slate-400">Code sent to <span className="text-slate-200 font-mono">{fpMasked}</span></p>
                <DemoBox label="Reset Code" value={fpDemoOtp} onFill={code => { setFpOtp(code); setFpErr(''); }} />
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
