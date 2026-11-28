// frontend/src/components/PrintSummaryModal.jsx
// Print-ready patient summary — opens browser print dialog for PDF export
import React, { useRef } from 'react';
import { X, Printer } from 'lucide-react';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default function PrintSummaryModal({ patient, encounters = [], onClose }) {
  const printRef = useRef();

  const fullName = [patient.first_name, patient.father_name, patient.grandfather_name]
    .filter(Boolean)
    .join(' ');
  const amharicName = [patient.first_name_amharic, patient.father_name_amharic]
    .filter(Boolean)
    .join(' ');

  const handlePrint = () => {
    const content = printRef.current?.innerHTML;
    if (!content) return;
    const win = window.open('', '_blank');
    if (!win) {
      alert('Popup blocked! Please allow popups for this site to print or save as PDF.');
      return;
    }
    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>Patient Summary — ${escapeHtml(fullName)}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11pt; color: #1a202c; background: #fff; }
    .page { width: 210mm; min-height: 297mm; padding: 18mm 20mm; margin: 0 auto; }
    @media print {
      body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
      .page { padding: 10mm 15mm; }
    }
  </style>
</head>
<body>
<div class="page">
  ${content}
</div>
</body>
</html>`);
    win.document.close();
    win.focus();
    setTimeout(() => { win.print(); }, 350);
  };

  const dob = patient.date_of_birth || '';
  const age = dob && !Number.isNaN(new Date(dob).getTime())
    ? Math.floor((Date.now() - new Date(dob).getTime()) / 31557600000)
    : '—';
  const now = new Date().toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });

  const recentEncounters = (encounters || []).slice(0, 5);
  const latestWithVitals = (encounters || []).find(e => e.vitals);

  // Gather diagnoses from nested encounters or direct property if provided
  const allDiagnoses = (patient.diagnoses && patient.diagnoses.length > 0)
    ? patient.diagnoses
    : (encounters || []).flatMap(enc =>
        (enc.diagnoses || []).map(dx => ({
          ...dx,
          provider_name: dx.provider_name || enc.provider_name,
          facility_name: dx.facility_name || enc.facility_name
        }))
      );

  // Gather lab investigations across encounters
  const allLabs = (encounters || []).flatMap(enc =>
    (enc.labs || []).map(lab => ({
      ...lab,
      encounter_date: enc.started_at || enc.encounter_date
    }))
  ).slice(0, 8);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-slate-900">📄 Patient Summary — Print / PDF Export</h2>
            <p className="text-xs text-slate-500 mt-0.5">Preview below · Click Print to open browser print / Save as PDF dialog</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center gap-2 px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm rounded-xl transition shadow cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </button>
            <button
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition cursor-pointer"
              aria-label="Close print preview"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Preview */}
        <div className="overflow-y-auto flex-1 p-6 bg-slate-50">
          <div ref={printRef} className="bg-white shadow-xs rounded-xl p-8 max-w-3xl mx-auto text-sm text-slate-800 font-sans">

            {/* ── PRINT HEADER ── */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '3px solid #0369a1', paddingBottom: '12px', marginBottom: '16px' }}>
              <div>
                <h1 style={{ fontSize: '16pt', fontWeight: 800, color: '#0369a1' }}>🏥 Ethiopian NPDMS</h1>
                <p style={{ fontSize: '9pt', color: '#64748b', marginTop: '2px' }}>Federal Ministry of Health · National Patient Data Management System</p>
              </div>
              <div style={{ textAlign: 'right', fontSize: '9pt', color: '#475569' }}>
                <div style={{ fontFamily: 'monospace', fontWeight: 700, color: '#0369a1', fontSize: '10pt' }}>{patient.npdms_id}</div>
                <div>Generated: {now}</div>
                {patient.fayda_status === 'VERIFIED' && (
                  <div style={{ marginTop: '4px' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', background: '#ecfdf5', border: '1px solid #6ee7b7', borderRadius: '20px', padding: '3px 10px', fontSize: '8.5pt', fontWeight: 700, color: '#064e3b' }}>
                      ✓ Fayda Verified · FIN: {patient.fayda_fin}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* ── ALLERGY BANNER ── */}
            {patient.allergies && patient.allergies.length > 0 && (
              <div style={{ background: '#fff1f2', border: '2px solid #f87171', borderRadius: '6px', padding: '10px 14px', marginBottom: '14px' }}>
                <h3 style={{ color: '#b91c1c', fontWeight: 700, marginBottom: '6px', fontSize: '10pt' }}>⚠ ACTIVE ALLERGY ALERTS</h3>
                {patient.allergies.map((a, i) => (
                  <span key={a.id || i} style={{ display: 'inline-block', background: '#fee2e2', border: '1px solid #fca5a5', borderRadius: '4px', padding: '2px 8px', fontSize: '9pt', color: '#7f1d1d', fontWeight: 600, margin: '2px 3px 2px 0' }}>
                    {a.allergen}{a.reaction ? ` — ${a.reaction}` : ''} [{a.severity}]
                  </span>
                ))}
              </div>
            )}

            {/* ── DEMOGRAPHICS ── */}
            <div style={{ marginBottom: '18px' }}>
              <div style={{ fontWeight: 700, color: '#0369a1', borderBottom: '1px solid #bae6fd', paddingBottom: '4px', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '10pt' }}>
                Patient Demographics
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
                {[
                  ['Full Name (English)', fullName || '—'],
                  ['Full Name (Amharic)', amharicName || '—'],
                  ['NPDMS ID', patient.npdms_id || '—'],
                  ['Date of Birth', dob || '—'],
                  ['Age', age === '—' ? '—' : `${age} years`],
                  ['Sex', patient.gender || '—'],
                  ['Blood Type', patient.blood_type || 'Unknown'],
                  ['Region', patient.region || '—'],
                  ['Zone / Woreda', patient.zone_woreda || '—'],
                  ['Kebele / House No.', [patient.kebele, patient.house_number].filter(Boolean).join(' · ') || '—'],
                  ['Phone Number', patient.phone_number || patient.phone || '—'],
                  ['Fayda Status', patient.fayda_status || 'UNLINKED'],
                ].map(([label, val]) => (
                  <div key={label} style={{ marginBottom: '4px' }}>
                    <div style={{ fontSize: '8pt', color: '#64748b', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{label}</div>
                    <div style={{ fontSize: '10pt', color: '#1e293b', fontWeight: 500 }}>{val}</div>
                  </div>
                ))}
              </div>
              {patient.registered_facility_name && (
                <div style={{ marginTop: '6px', fontSize: '9pt', color: '#475569' }}>
                  <strong>Registered Facility:</strong> {patient.registered_facility_name}
                </div>
              )}
              {patient.emergency_contact_name && (
                <div style={{ marginTop: '8px', padding: '8px', background: '#fefce8', border: '1px solid #fde68a', borderRadius: '5px', fontSize: '9pt' }}>
                  <strong>Emergency Contact:</strong> {patient.emergency_contact_name} ({patient.emergency_contact_relation || 'Kin'}) — {patient.emergency_contact_phone || 'N/A'}
                </div>
              )}
            </div>

            {/* ── LATEST VITAL SIGNS ── */}
            {latestWithVitals?.vitals && (
              <div style={{ marginBottom: '18px' }}>
                <div style={{ fontWeight: 700, color: '#0369a1', borderBottom: '1px solid #bae6fd', paddingBottom: '4px', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '10pt' }}>
                  Latest Recorded Vital Signs ({(latestWithVitals.started_at || latestWithVitals.encounter_date || '').slice(0, 10)})
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                  {[
                    ['BP', latestWithVitals.vitals.bp || '—'],
                    ['Pulse', latestWithVitals.vitals.pulse ? `${latestWithVitals.vitals.pulse} bpm` : '—'],
                    ['Temp', latestWithVitals.vitals.temp ? `${latestWithVitals.vitals.temp} °C` : '—'],
                    ['Resp Rate', latestWithVitals.vitals.resp_rate ? `${latestWithVitals.vitals.resp_rate} /min` : '—'],
                    ['SpO2', latestWithVitals.vitals.spo2 ? `${latestWithVitals.vitals.spo2}%` : '—'],
                    ['Weight', latestWithVitals.vitals.weight ? `${latestWithVitals.vitals.weight} kg` : '—'],
                    ['BMI', latestWithVitals.vitals.bmi || '—'],
                  ].map(([k, v]) => (
                    <div key={k} style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '5px', padding: '5px 12px', textAlign: 'center', minWidth: '72px' }}>
                      <div style={{ fontSize: '7.5pt', color: '#64748b', fontWeight: 700, textTransform: 'uppercase' }}>{k}</div>
                      <div style={{ fontSize: '10pt', fontWeight: 700, color: '#0c4a6e', fontFamily: 'monospace' }}>{v}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ── DIAGNOSES / PROBLEM LIST ── */}
            {allDiagnoses.length > 0 && (
              <div style={{ marginBottom: '18px' }}>
                <div style={{ fontWeight: 700, color: '#0369a1', borderBottom: '1px solid #bae6fd', paddingBottom: '4px', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '10pt' }}>
                  Problem List / Diagnoses ({allDiagnoses.length})
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
                  <thead>
                    <tr>
                      {['ICD-10', 'Condition', 'Type', 'Recorded', 'Provider'].map(h => (
                        <th key={h} style={{ background: '#f1f5f9', color: '#334155', fontWeight: 700, textAlign: 'left', padding: '6px 8px', border: '1px solid #e2e8f0', fontSize: '8pt', textTransform: 'uppercase' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {allDiagnoses.map((d, i) => (
                      <tr key={d.id || i} style={{ background: i % 2 === 0 ? '#fff' : '#f8fafc' }}>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0', fontFamily: 'monospace', fontWeight: 700, color: '#0369a1' }}>{d.icd10_code || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0', fontWeight: 600 }}>{d.condition_name}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>
                          <span style={{ background: d.diagnosis_type === 'CONFIRMED' ? '#fee2e2' : '#fef9c3', color: d.diagnosis_type === 'CONFIRMED' ? '#7f1d1d' : '#713f12', padding: '2px 6px', borderRadius: '4px', fontWeight: 700, fontSize: '8pt' }}>
                            {d.diagnosis_type || 'CONFIRMED'}
                          </span>
                        </td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{(d.recorded_at || d.diagnosis_date || '').slice(0, 10) || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{d.provider_name || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* ── ACTIVE MEDICATIONS ── */}
            {patient.activeMedications && patient.activeMedications.length > 0 && (
              <div style={{ marginBottom: '18px' }}>
                <div style={{ fontWeight: 700, color: '#0369a1', borderBottom: '1px solid #bae6fd', paddingBottom: '4px', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '10pt' }}>
                  Active Medications ({patient.activeMedications.length})
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
                  <thead>
                    <tr>
                      {['Medication', 'Dosage', 'Frequency', 'Route', 'Prescriber / Facility', 'Status'].map(h => (
                        <th key={h} style={{ background: '#f1f5f9', color: '#334155', fontWeight: 700, textAlign: 'left', padding: '6px 8px', border: '1px solid #e2e8f0', fontSize: '8pt', textTransform: 'uppercase' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {patient.activeMedications.map((rx, i) => (
                      <tr key={rx.id || i} style={{ background: i % 2 === 0 ? '#fff' : '#f8fafc' }}>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0', fontWeight: 600 }}>{rx.medication_name || rx.drug_name || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{rx.dosage || [rx.dose, rx.unit].filter(Boolean).join(' ') || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{rx.frequency || '—'}{rx.duration ? ` (${rx.duration})` : ''}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{rx.route || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{rx.prescriber_name || rx.facility_name || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>
                          <span style={{ background: '#dcfce7', color: '#14532d', padding: '2px 6px', borderRadius: '4px', fontWeight: 700, fontSize: '8pt' }}>{rx.status || 'ACTIVE'}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* ── RECENT LAB INVESTIGATIONS ── */}
            {allLabs.length > 0 && (
              <div style={{ marginBottom: '18px' }}>
                <div style={{ fontWeight: 700, color: '#0369a1', borderBottom: '1px solid #bae6fd', paddingBottom: '4px', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '10pt' }}>
                  Diagnostic Lab Investigations
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
                  <thead>
                    <tr>
                      {['Test Name', 'Category', 'Result', 'Normal Range', 'Interpretation'].map(h => (
                        <th key={h} style={{ background: '#f1f5f9', color: '#334155', fontWeight: 700, textAlign: 'left', padding: '6px 8px', border: '1px solid #e2e8f0', fontSize: '8pt', textTransform: 'uppercase' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {allLabs.map((lab, i) => (
                      <tr key={lab.id || i} style={{ background: i % 2 === 0 ? '#fff' : '#f8fafc' }}>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0', fontWeight: 600 }}>{lab.test_name}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{lab.category || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0', fontFamily: 'monospace', fontWeight: 600 }}>
                          {lab.result_value ? `${lab.result_value} ${lab.units || ''}`.trim() : lab.status}
                        </td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{lab.normal_range || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>
                          <span style={{
                            background: lab.interpretation === 'CRITICAL' ? '#fee2e2' : lab.interpretation === 'ABNORMAL' ? '#fef9c3' : '#dcfce7',
                            color: lab.interpretation === 'CRITICAL' ? '#7f1d1d' : lab.interpretation === 'ABNORMAL' ? '#713f12' : '#14532d',
                            padding: '2px 6px', borderRadius: '4px', fontWeight: 700, fontSize: '8pt'
                          }}>
                            {lab.interpretation || lab.status || '—'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* ── RECENT ENCOUNTERS ── */}
            {recentEncounters.length > 0 && (
              <div style={{ marginBottom: '18px' }}>
                <div style={{ fontWeight: 700, color: '#0369a1', borderBottom: '1px solid #bae6fd', paddingBottom: '4px', marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.05em', fontSize: '10pt' }}>
                  Recent Clinical Encounters (Last {recentEncounters.length})
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9pt' }}>
                  <thead>
                    <tr>
                      {['Date', 'Type', 'Provider', 'Facility', 'Chief Complaint', 'Status'].map(h => (
                        <th key={h} style={{ background: '#f1f5f9', color: '#334155', fontWeight: 700, textAlign: 'left', padding: '6px 8px', border: '1px solid #e2e8f0', fontSize: '8pt', textTransform: 'uppercase' }}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {recentEncounters.map((enc, i) => (
                      <tr key={enc.id || i} style={{ background: i % 2 === 0 ? '#fff' : '#f8fafc' }}>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{(enc.started_at || enc.encounter_date || '').slice(0, 10) || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>
                          <span style={{ background: '#dbeafe', color: '#1e3a8a', padding: '2px 6px', borderRadius: '4px', fontWeight: 700, fontSize: '8pt' }}>{enc.encounter_type || '—'}</span>
                        </td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{enc.provider_name || enc.provider_id || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{enc.facility_name || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>{enc.chief_complaint || '—'}</td>
                        <td style={{ padding: '6px 8px', border: '1px solid #e2e8f0' }}>
                          <span style={{ background: enc.status === 'COMPLETED' ? '#dcfce7' : '#fef9c3', color: enc.status === 'COMPLETED' ? '#14532d' : '#713f12', padding: '2px 6px', borderRadius: '4px', fontWeight: 700, fontSize: '8pt' }}>
                            {enc.status || '—'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* ── SIGNATURE ROW ── */}
            <div style={{ display: 'flex', gap: '40px', marginTop: '30px' }}>
              {['Attending Clinician', 'Reviewed By', 'Print Date'].map((label, i) => (
                <div key={label} style={{ flex: 1, borderTop: '1px solid #94a3b8', paddingTop: '6px', fontSize: '9pt', color: '#475569' }}>
                  {i === 2 ? now : ''}<br />
                  <strong>{label}</strong>
                </div>
              ))}
            </div>

            {/* ── FOOTER ── */}
            <div style={{ marginTop: '16px', borderTop: '1px solid #e2e8f0', paddingTop: '8px', display: 'flex', justifyContent: 'space-between', fontSize: '8pt', color: '#94a3b8' }}>
              <span><strong style={{ color: '#475569' }}>NPDMS v2.4</strong> · Ethiopian Federal Ministry of Health · Health Spine Platform</span>
              <span>CONFIDENTIAL — For authorized clinical use only</span>
            </div>

          </div>
        </div>
      </div>
    </div>
  );
}
