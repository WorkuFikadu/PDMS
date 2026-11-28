// frontend/src/components/HealthTechBg.jsx
// Reusable health-tech decorative background — SVG icons + subtle grid + gradient
// Usage:
//   <HealthTechBg variant="dark" />   → for login page (dark blue)
//   <HealthTechBg variant="light" />  → for app shell (pale slate)
//   <HealthTechBg variant="accent" /> → for modals / highlighted panels

import React from 'react';

// ── Tiny inline SVG health-tech icons (no external dependency) ──────────────
const DNA = ({ className }) => (
  <svg className={className} viewBox="0 0 48 80" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M12 4 C28 12 28 28 12 36 C28 44 28 60 12 68" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none"/>
    <path d="M36 4 C20 12 20 28 36 36 C20 44 20 60 36 68" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none"/>
    <line x1="13" y1="20" x2="35" y2="20" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    <line x1="13" y1="36" x2="35" y2="36" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    <line x1="13" y1="52" x2="35" y2="52" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
  </svg>
);

const Heartbeat = ({ className }) => (
  <svg className={className} viewBox="0 0 120 40" fill="none" xmlns="http://www.w3.org/2000/svg">
    <polyline points="0,20 20,20 30,5 40,35 50,10 60,30 70,20 90,20 100,20 110,20 120,20"
      stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
  </svg>
);

const Stethoscope = ({ className }) => (
  <svg className={className} viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="20" cy="12" r="6" stroke="currentColor" strokeWidth="2.5" fill="none"/>
    <path d="M14 12 C14 32 32 36 32 52" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none"/>
    <circle cx="32" cy="56" r="6" stroke="currentColor" strokeWidth="2.5" fill="none"/>
    <circle cx="32" cy="56" r="2.5" fill="currentColor"/>
    <path d="M26 12 C26 32 44 36 44 44 C44 50 40 54 38 54" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none"/>
  </svg>
);

const MicroscopeIcon = ({ className }) => (
  <svg className={className} viewBox="0 0 64 80" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="22" y="4" width="12" height="28" rx="4" stroke="currentColor" strokeWidth="2.5" fill="none"/>
    <line x1="28" y1="32" x2="28" y2="52" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
    <ellipse cx="28" cy="56" rx="20" ry="4" stroke="currentColor" strokeWidth="2" fill="none"/>
    <line x1="10" y1="52" x2="46" y2="52" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    <line x1="34" y1="8" x2="52" y2="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    <circle cx="52" cy="4" r="2.5" fill="currentColor"/>
  </svg>
);

const PillIcon = ({ className }) => (
  <svg className={className} viewBox="0 0 64 32" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="2" y="6" width="60" height="20" rx="10" stroke="currentColor" strokeWidth="2.5" fill="none"/>
    <line x1="32" y1="6" x2="32" y2="26" stroke="currentColor" strokeWidth="2" strokeDasharray="3 2"/>
    <line x1="10" y1="16" x2="22" y2="16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    <line x1="42" y1="13" x2="52" y2="13" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
    <line x1="42" y1="19" x2="52" y2="19" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
  </svg>
);

const ShieldHealth = ({ className }) => (
  <svg className={className} viewBox="0 0 64 72" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M32 4 L58 16 L58 36 C58 54 32 68 32 68 C32 68 6 54 6 36 L6 16 Z"
      stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" fill="none"/>
    <line x1="32" y1="26" x2="32" y2="46" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
    <line x1="22" y1="36" x2="42" y2="36" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
  </svg>
);

const BrainIcon = ({ className }) => (
  <svg className={className} viewBox="0 0 72 60" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M36 50 C20 50 8 40 8 28 C8 18 16 10 26 10 C28 6 32 4 36 4 C40 4 44 6 46 10 C56 10 64 18 64 28 C64 40 52 50 36 50Z"
      stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" fill="none"/>
    <path d="M36 10 L36 50" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3"/>
    <path d="M20 24 C24 20 28 26 32 22" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none"/>
    <path d="M40 22 C44 26 48 20 52 24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" fill="none"/>
    <line x1="36" y1="50" x2="36" y2="58" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
    <line x1="28" y1="58" x2="44" y2="58" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
  </svg>
);

const NetworkIcon = ({ className }) => (
  <svg className={className} viewBox="0 0 80 60" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="40" cy="30" r="6" stroke="currentColor" strokeWidth="2" fill="none"/>
    <circle cx="10" cy="10" r="5" stroke="currentColor" strokeWidth="2" fill="none"/>
    <circle cx="70" cy="10" r="5" stroke="currentColor" strokeWidth="2" fill="none"/>
    <circle cx="10" cy="50" r="5" stroke="currentColor" strokeWidth="2" fill="none"/>
    <circle cx="70" cy="50" r="5" stroke="currentColor" strokeWidth="2" fill="none"/>
    <line x1="15" y1="13" x2="35" y2="26" stroke="currentColor" strokeWidth="1.5"/>
    <line x1="65" y1="13" x2="45" y2="26" stroke="currentColor" strokeWidth="1.5"/>
    <line x1="15" y1="47" x2="35" y2="34" stroke="currentColor" strokeWidth="1.5"/>
    <line x1="65" y1="47" x2="45" y2="34" stroke="currentColor" strokeWidth="1.5"/>
  </svg>
);

const HospitalIcon = ({ className }) => (
  <svg className={className} viewBox="0 0 72 72" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="8" y="20" width="56" height="48" rx="2" stroke="currentColor" strokeWidth="2.5" fill="none"/>
    <path d="M24 20 L24 8 L48 8 L48 20" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" fill="none"/>
    <line x1="36" y1="30" x2="36" y2="46" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
    <line x1="28" y1="38" x2="44" y2="38" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"/>
    <rect x="22" y="52" width="12" height="16" rx="1" stroke="currentColor" strokeWidth="2" fill="none"/>
    <rect x="38" y="52" width="12" height="16" rx="1" stroke="currentColor" strokeWidth="2" fill="none"/>
  </svg>
);

// ── Decoration positions: variant → array of { x%, y%, icon, size, rot, opacity } ──
const DECOR_SETS = {
  dark: [
    { x: 3,  y: 5,  icon: 'dna',       size: 70,  rot: -15, opacity: 0.12 },
    { x: 88, y: 3,  icon: 'shield',    size: 80,  rot: 20,  opacity: 0.10 },
    { x: 72, y: 55, icon: 'dna',       size: 60,  rot: 10,  opacity: 0.09 },
    { x: 5,  y: 60, icon: 'hospital',  size: 90,  rot: -5,  opacity: 0.11 },
    { x: 45, y: 2,  icon: 'heartbeat', size: 140, rot: 0,   opacity: 0.14 },
    { x: 15, y: 35, icon: 'stethoscope', size: 65, rot: -20, opacity: 0.10 },
    { x: 80, y: 28, icon: 'brain',     size: 80,  rot: 15,  opacity: 0.09 },
    { x: 55, y: 70, icon: 'network',   size: 100, rot: 0,   opacity: 0.10 },
    { x: 30, y: 80, icon: 'pill',      size: 90,  rot: -10, opacity: 0.09 },
    { x: 92, y: 72, icon: 'micro',     size: 70,  rot: 10,  opacity: 0.08 },
    { x: 2,  y: 82, icon: 'heartbeat', size: 120, rot: 5,   opacity: 0.08 },
    { x: 60, y: 40, icon: 'shield',    size: 55,  rot: -8,  opacity: 0.07 },
  ],
  light: [
    { x: 1,  y: 2,  icon: 'dna',       size: 60,  rot: -10, opacity: 0.07 },
    { x: 85, y: 2,  icon: 'shield',    size: 70,  rot: 15,  opacity: 0.06 },
    { x: 70, y: 60, icon: 'dna',       size: 55,  rot: 8,   opacity: 0.06 },
    { x: 2,  y: 55, icon: 'hospital',  size: 80,  rot: -5,  opacity: 0.07 },
    { x: 40, y: 1,  icon: 'heartbeat', size: 130, rot: 0,   opacity: 0.08 },
    { x: 12, y: 30, icon: 'stethoscope', size: 60, rot: -15, opacity: 0.06 },
    { x: 82, y: 30, icon: 'brain',     size: 72,  rot: 12,  opacity: 0.06 },
    { x: 50, y: 72, icon: 'network',   size: 90,  rot: 0,   opacity: 0.07 },
    { x: 25, y: 78, icon: 'pill',      size: 85,  rot: -8,  opacity: 0.06 },
    { x: 90, y: 70, icon: 'micro',     size: 65,  rot: 8,   opacity: 0.05 },
    { x: 1,  y: 80, icon: 'heartbeat', size: 110, rot: 3,   opacity: 0.05 },
    { x: 62, y: 38, icon: 'shield',    size: 48,  rot: -6,  opacity: 0.05 },
  ],
  accent: [
    { x: 2,  y: 5,  icon: 'shield',    size: 55,  rot: -8,  opacity: 0.09 },
    { x: 85, y: 5,  icon: 'dna',       size: 50,  rot: 15,  opacity: 0.08 },
    { x: 2,  y: 70, icon: 'heartbeat', size: 110, rot: 0,   opacity: 0.08 },
    { x: 60, y: 70, icon: 'network',   size: 80,  rot: 5,   opacity: 0.07 },
    { x: 85, y: 65, icon: 'hospital',  size: 65,  rot: -5,  opacity: 0.07 },
  ],
};

const renderIcon = (icon, className) => {
  switch (icon) {
    case 'dna':         return <DNA className={className} />;
    case 'heartbeat':   return <Heartbeat className={className} />;
    case 'stethoscope': return <Stethoscope className={className} />;
    case 'micro':       return <MicroscopeIcon className={className} />;
    case 'pill':        return <PillIcon className={className} />;
    case 'shield':      return <ShieldHealth className={className} />;
    case 'brain':       return <BrainIcon className={className} />;
    case 'network':     return <NetworkIcon className={className} />;
    case 'hospital':    return <HospitalIcon className={className} />;
    default:            return null;
  }
};

// ── Gradient / grid configs per variant ──────────────────────────────────────
const VARIANT_STYLES = {
  dark: {
    wrapper:  'absolute inset-0 overflow-hidden pointer-events-none select-none',
    color:    'text-sky-200',
    gridColor: 'rgba(148,210,255,0.06)',
    // no extra gradient — caller controls the bg color
  },
  light: {
    wrapper:  'absolute inset-0 overflow-hidden pointer-events-none select-none',
    color:    'text-blue-400',
    gridColor: 'rgba(59,130,246,0.05)',
  },
  accent: {
    wrapper:  'absolute inset-0 overflow-hidden pointer-events-none select-none',
    color:    'text-emerald-400',
    gridColor: 'rgba(52,211,153,0.06)',
  },
};

export default function HealthTechBg({ variant = 'light' }) {
  const cfg   = VARIANT_STYLES[variant] || VARIANT_STYLES.light;
  const decors = DECOR_SETS[variant]    || DECOR_SETS.light;

  return (
    <div className={cfg.wrapper} aria-hidden="true">
      {/* Subtle dot / grid pattern via SVG background */}
      <svg
        className="absolute inset-0 w-full h-full"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <pattern id={`grid-${variant}`} width="40" height="40" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill={cfg.gridColor} />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill={`url(#grid-${variant})`} />
      </svg>

      {/* Floating health-tech icons */}
      {decors.map((d, i) => (
        <div
          key={i}
          className={`absolute ${cfg.color}`}
          style={{
            left:      `${d.x}%`,
            top:       `${d.y}%`,
            width:     d.size,
            opacity:   d.opacity,
            transform: `rotate(${d.rot}deg)`,
            // stagger a gentle float animation
            animation: `htbg-float ${6 + (i % 4)}s ease-in-out infinite alternate`,
            animationDelay: `${(i * 0.7) % 4}s`,
          }}
        >
          {renderIcon(d.icon, 'w-full h-full')}
        </div>
      ))}

      {/* Inject keyframes once — only if not already present */}
      <style>{`
        @keyframes htbg-float {
          from { transform: translateY(0px) rotate(var(--r, 0deg)); }
          to   { transform: translateY(-10px) rotate(var(--r, 0deg)); }
        }
      `}</style>
    </div>
  );
}
