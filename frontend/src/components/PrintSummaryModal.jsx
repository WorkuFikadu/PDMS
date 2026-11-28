// frontend/src/components/PrintSummaryModal.jsx
// Print-ready patient summary — opens browser print dialog for PDF export
import React, { useRef } from 'react';
import { X, Printer } from 'lucide-react';

export default function PrintSummaryModal({ patient, encounters, onClose }) {
  const printRef = useRef();

  const handlePrint = () => {
    const content = printRef.current.innerHTML;
    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <title>Patient Summary — ${patient.first_name} ${patient.father_name} ${patient.grandfather_name || ''}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: 'Segoe UI', Arial, sans-serif; font-size: 11pt; color: #1a202c; background: #fff; }
    .page { width: 210mm; min-height: 297mm; padding: 18mm 20mm; margin: 0 auto; }
    
    /* Header */
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #0369a1; padding-bottom: 12px; margin-bottom: 16px; }
    .header-left h1 { font-size: 16pt; font-weight: 800; color: #0369a1; }
    .header-left p { font-size: 9pt; color: #64748b; margin-top: 2px; }
    .header-right { text-align: right; font-size: 9pt; color: #475569; }
    .header-right .npdms-id { font-family: monospace; font-weight: 700; color: #0369a1; font-size: 10pt; }

    /* Alert Banner */
    .allergy-banner { background: #fff1f2; border: 2px solid #f87171; border-radius: 6px; padding: 10px 14px; margin-bottom: 14px; }
    .allergy-banner h3 { color: #b91c1c; font-size: 10pt; font-weight: 700; margin-bottom: 6px; }
    .allergy-tag { display: inline-block; background: #fee2e2; border: 1px solid #fca5a5; border-radius: 4px; padding: 2px 8px; font-size: 9pt; color: #7f1d1d; font-weight: 600; margin: 2px 3px 2px 0; }

    /* Section headers */
    .section { margin-bottom: 18px; }
    .section-title { font-size: 10pt; font-weight: 700; color: #0369a1; border-bottom: 1px solid #bae6fd; padding-bottom: 4px; margin-bottom: 10px; text-transform: uppercase; letter-spacing: 0.05em; }

    /* Demographics grid */
    .demo-grid { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; }
    .demo-item label { font-size: 8pt; color: #64748b; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; display: block; }
    .demo-item span { font-size: 10pt; color: #1e293b; font-weight: 500; }

    /* Fayda Badge */
    .fayda-badge { display: inline-flex; align-items: center; gap: 5px; background: #ecfdf5; border: 1px solid #6ee7b7; border-radius: 20px; padding: 3px 10px; font-size: 8.5pt; font-weight: 700; color: #064e3b; }

    /* Tables */
    table { width: 100%; border-collapse: collapse; font-size: 9.5pt; margin-top: 4px; }
    th { background: #f1f5f9; color: #334155; font-weight: 700; text-align: left; padding: 6px 8px; border: 1px solid #e2e8f0; font-size: 8.5pt; text-transform: uppercase; letter-spacing: 0.03em; }
    td { padding: 6px 8px; border: 1px solid #e2e8f0; vertical-align: top; }
    tr:nth-child(even) td { background: #f8fafc; }

    /* Status badges */
    .badge { display: inline-block; padding: 2px 7px; border-radius: 4px; font-size: 8pt; font-weight: 700; }
    .badge-green { background: #dcfce7; color: #14532d; }
    .badge-blue  { background: #dbeafe; color: #1e3a8a; }
    .badge-amber { background: #fef9c3; color: #713f12; }
    .badge-red   { background: #fee2e2; color: #7f1d1d; }

    /* Vitals row */
    .vitals-row { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 4px; }
    .vital-box { background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 5px; padding: 4px 10px; text-align: center; }
    .vital-box label { display: block; font-size: 7.5pt; color: #64748b; font-weight: 600; }
    .vital-box span { font-size: 10.5pt; font-weight: 700; color: #0c4a6e; }

    /* Footer */
    .footer { margin-top: 20px; border-top: 1px solid #e2e8f0; padding-top: 10px; display: flex; justify-content: space-between; font-size: 8pt; color: #94a3b8; }
    .footer strong { color: #475569; }

    /* Signature row */
    .sig-row { display: flex; gap: 40px; margin-top: 30px; }
    .sig-box { flex: 1; border-top: 1px solid #94a3b8; padding-top: 6px; font-size: 9pt; color: #475569; }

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
    setTimeout(() => { win.print(); }, 400);
  };

  const dob = patient.date_of_birth || '';
  const age = dob ? Math.floor((Date.now() - new Date(dob)) / 31557600000) : '—';
  const fullName = [patient.first_name, patient.father_name, patient.grandfather_name].filter(Boolean).join(' ');
  const amharicName = [patient.first_name_amharic, patient.father_name_amharic].filter(Boolean).join(' ');
  const now = new Date().toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });

  const recentEncounters = (encounters || []).slice(0, 5);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-5 border-b border-slate-200">
          <div>
            <h2 className="text-lg font-bold text-slate-900">📄 Patient Summary — Print / PDF Export</h2>
            <p className="text-xs text-slate-500 mt-0.5">Preview below · Click Print to open browser print dialog</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handlePrint}
              className="flex items-center gap-2 px-4 py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-bold text-sm rounded-xl transition shadow"
            >
              <Printer className="w-4 h-4" />
              Print / Save PDF
            </button>
            <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-700 rounded-lg transition">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Preview */}
        <div className="overflow-y-auto flex-1 p-6 bg-slate-50">
          <div ref={printRef} className="bg-white shadow-xs rounded-xl p-8 max-w-3xl mx-auto text-sm text-slate-800 font-[Arial]">

            {/* ── PRINT HEADER ── */}
            <div className="header" style={{display:'flex',justifyContent:'space-between',alignItems:'center',borderBottom:'3px solid #0369a1',paddingBottom:'12px',marginBottom:'16px'}}>
              <div>
                <h1 style={{fontSize:'16pt',fontWeight:800,color:'#0369a1'}}>🏥 Ethiopian NPDMS</h1>
                <p style={{fontSize:'9pt',color:'#64748b',marginTop:'2px'}}>Federal Ministry of Health · National Patient Data Management System</p>
              </div>
              <div style={{textAlign:'right',fontSize:'9pt',color:'#475569'}}>
                <div style={{fontFamily:'monospace',fontWeight:700,color:'#0369a1',fontSize:'10pt'}}>{patient.npdms_id}</div>
                <div>Generated: {now}</div>
                {patient.fayda_status === 'VERIFIED' && (
                  <div style={{marginTop:'4px'}}>
                    <span className="fayda-badge" style={{display:'inline-flex',alignItems:'center',gap:'5px',background:'#ecfdf5',border:'1px solid #6ee7b7',borderRadius:'20px',padding:'3px 10px',fontSize:'8.5pt',fontWeight:700,color:'#064e3b'}}>
                      ✓ Fayda Verified · FIN: {patient.fayda_fin}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* ── ALLERGY BANNER ── */}
            {patient.allergies && patient.allergies.length > 0 && (
              <div className="allergy-banner" style={{background:'#fff1f2',border:'2px solid #f87171',borderRadius:'6px',padding:'10px 14px',marginBottom:'14px'}}>
                <h3 style={{color:'#b91c1c',fontWeight:700,marginBottom:'6px'}}>⚠ ACTIVE ALLERGY ALERTS</h3>
                {patient.allergies.map((a, i) => (
                  <span key={i} className="allergy-tag" style={{display:'inline-block',background:'#fee2e2',border:'1px solid #fca5a5',borderRadius:'4px',padding:'2px 8px',fontSize:'9pt',color:'#7f1d1d',fontWeight:600,margin:'2px 3px 2px 0'}}>
                    {a.allergen} — {a.reaction} [{a.severity}]
                  </span>
                ))}
              </div>
            )}

            {/* ── DEMOGRAPHICS ── */}
            <div className="section" style={{marginBottom:'18px'}}>
              <div className="section-title" style={{fontWeight:700,color:'#0369a1',borderBottom:'1px solid #bae6fd',paddingBottom:'4px',marginBottom:'10px',textTransform:'uppercase',letterSpacing:'0.05em'}}>
                Patient Demographics
              </div>
              <div style={{display:'grid',gridTemplateColumns:'1fr 1fr 1fr',gap:'10px'}}>
                {[
                  ['Full Name (English)', fullName],
                  ['Full Name (Amharic)', amharicName || '—'],
                  ['NPDMS ID', patient.npdms_id],
                  ['Date of Birth', patient.date_of_birth || '—'],
                  ['Age', `${age} years`],
                  ['Sex', patient.gender || '—'],
                  ['Blood Type', patient.blood_type || 'Unknown'],
                  ['Region', patient.region || '—'],
                  ['Zone / Woreda', patient.zone_woreda || '—'],
                  ['Phone', patient.phone || '—'],
                  ['Occupation', patient.occupation || '—'],
                  ['Insurance', patient.insurance_status || 'None'],
                ].map(([label, val]) => (
                  <div key={label} style={{marginBottom:'6px'}}>
                    <div style={{fontSize:'8pt',color:'#64748b',fontWeight:600,textTransform:'uppercase',letterSpacing:'0.04em'}}>{label}</div>
                    <div style={{fontSize:'10pt',color:'#1e293b',fontWeight:500}}>{val}</div>
                  </div>
                ))}
              </div>
              {patient.emergency_contact_name && (
                <div style={{marginTop:'8px',padding:'8px',background:'#fefce8',border:'1px solid #fde68a',borderRadius:'5px',fontSize:'9pt'}}>
                  <strong>Emergency Contact:</strong> {patient.emergency_contact_name} ({patient.emergency_contact_relation}) — {patient.emergency_contact_phone}
                </div>
              )}
            </div>

            {/* ── RECENT ENCOUNTERS ── */}
            {recentEncounters.length > 0 && (
              <div className="section" style={{marginBottom:'18px'}}>
                <div className="section-title" style={{fontWeight:700,color:'#0369a1',borderBottom:'1px solid #bae6fd',paddingBottom:'4px',marginBottom:'10px',textTransform:'uppercase',letterSpacing:'0.05em'}}>
                  Recent Clinical Encounters (Last {recentEncounters.length})
                </div>
                <table style={{width:'100%',borderCollapse:'collapse',fontSize:'9pt'}}>
                  <thead>
                    <tr>
                      {['Date','Type','Provider','Facility','Chief Complaint','Status'].map(h => (
                        <th key={h} style={{background:'#f1f5f9',color:'#334155',fontWeight:700,textAlign:'left',padding:'6px 8px',border:'1px solid #e2e8f0',fontSize:'8pt',textTransform:'uppercase'}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {recentEncounters.map((enc, i) => (
                      <tr key={enc.id || i} style={{background: i%2===0?'#fff':'#f8fafc'}}>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{enc.encounter_date?.slice(0,10) || '—'}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>
                          <span style={{background:'#dbeafe',color:'#1e3a8a',padding:'2px 6px',borderRadius:'4px',fontWeight:700,fontSize:'8pt'}}>{enc.encounter_type || '—'}</span>
                        </td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{enc.provider_name || enc.provider_id || '—'}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{enc.facility_name || '—'}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{enc.chief_complaint || '—'}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>
                          <span style={{background: enc.status==='COMPLETED'?'#dcfce7':'#fef9c3', color: enc.status==='COMPLETED'?'#14532d':'#713f12', padding:'2px 6px',borderRadius:'4px',fontWeight:700,fontSize:'8pt'}}>
                            {enc.status || '—'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* ── ACTIVE MEDICATIONS ── */}
            {patient.activeMedications && patient.activeMedications.length > 0 && (
              <div className="section" style={{marginBottom:'18px'}}>
                <div className="section-title" style={{fontWeight:700,color:'#0369a1',borderBottom:'1px solid #bae6fd',paddingBottom:'4px',marginBottom:'10px',textTransform:'uppercase',letterSpacing:'0.05em'}}>
                  Active Medications
                </div>
                <table style={{width:'100%',borderCollapse:'collapse',fontSize:'9pt'}}>
                  <thead>
                    <tr>
                      {['Drug Name','Dose','Frequency','Route','Prescriber','Status'].map(h => (
                        <th key={h} style={{background:'#f1f5f9',color:'#334155',fontWeight:700,textAlign:'left',padding:'6px 8px',border:'1px solid #e2e8f0',fontSize:'8pt',textTransform:'uppercase'}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {patient.activeMedications.map((rx, i) => (
                      <tr key={rx.id || i} style={{background: i%2===0?'#fff':'#f8fafc'}}>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0',fontWeight:600}}>{rx.drug_name}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{rx.dose} {rx.unit}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{rx.frequency}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{rx.route || '—'}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{rx.prescriber_name || '—'}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>
                          <span style={{background:'#dcfce7',color:'#14532d',padding:'2px 6px',borderRadius:'4px',fontWeight:700,fontSize:'8pt'}}>{rx.status}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* ── DIAGNOSES ── */}
            {patient.diagnoses && patient.diagnoses.length > 0 && (
              <div className="section" style={{marginBottom:'18px'}}>
                <div className="section-title" style={{fontWeight:700,color:'#0369a1',borderBottom:'1px solid #bae6fd',paddingBottom:'4px',marginBottom:'10px',textTransform:'uppercase',letterSpacing:'0.05em'}}>
                  Problem List / Diagnoses
                </div>
                <table style={{width:'100%',borderCollapse:'collapse',fontSize:'9pt'}}>
                  <thead>
                    <tr>
                      {['ICD-10','Condition','Type','Status','Date','Provider'].map(h => (
                        <th key={h} style={{background:'#f1f5f9',color:'#334155',fontWeight:700,textAlign:'left',padding:'6px 8px',border:'1px solid #e2e8f0',fontSize:'8pt',textTransform:'uppercase'}}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {patient.diagnoses.map((d, i) => (
                      <tr key={d.id || i} style={{background: i%2===0?'#fff':'#f8fafc'}}>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0',fontFamily:'monospace',fontWeight:700,color:'#0369a1'}}>{d.icd10_code || '—'}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0',fontWeight:600}}>{d.condition_name}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{d.diagnosis_type || '—'}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>
                          <span style={{background: d.status==='ACTIVE'?'#fee2e2':'#f1f5f9', color: d.status==='ACTIVE'?'#7f1d1d':'#475569',padding:'2px 6px',borderRadius:'4px',fontWeight:700,fontSize:'8pt'}}>{d.status}</span>
                        </td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{d.diagnosis_date?.slice(0,10) || '—'}</td>
                        <td style={{padding:'6px 8px',border:'1px solid #e2e8f0'}}>{d.provider_name || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* ── SIGNATURE ROW ── */}
            <div style={{display:'flex',gap:'40px',marginTop:'30px'}}>
              {['Attending Clinician','Reviewed By','Print Date'].map((label, i) => (
                <div key={i} style={{flex:1,borderTop:'1px solid #94a3b8',paddingTop:'6px',fontSize:'9pt',color:'#475569'}}>
                  {i === 2 ? now : ''}<br/>
                  <strong>{label}</strong>
                </div>
              ))}
            </div>

            {/* ── FOOTER ── */}
            <div style={{marginTop:'16px',borderTop:'1px solid #e2e8f0',paddingTop:'8px',display:'flex',justifyContent:'space-between',fontSize:'8pt',color:'#94a3b8'}}>
              <span><strong style={{color:'#475569'}}>NPDMS v2.4</strong> · Ethiopian Federal Ministry of Health · Health Spine Platform</span>
              <span>CONFIDENTIAL — For authorized clinical use only</span>
            </div>

          </div>{/* end preview card */}
        </div>{/* end scrollable */}
      </div>
    </div>
  );
}
