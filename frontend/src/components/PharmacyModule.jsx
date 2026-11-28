// frontend/src/components/PharmacyModule.jsx
import React, { useState, useEffect } from 'react';
import {
  Pill, CheckCircle2, AlertOctagon, User, Building2, Clock,
  Search, ShieldAlert, Sparkles, Filter, Package, AlertTriangle, RefreshCw, PlusCircle
} from 'lucide-react';

export default function PharmacyModule({
  currentFacility, currentUser, t
}) {
  const [activeTab, setActiveTab] = useState('queue'); // 'queue' | 'inventory'
  const [queue, setQueue] = useState([]);
  const [inventory, setInventory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [inventoryLoading, setInventoryLoading] = useState(false);
  const [filterPatient, setFilterPatient] = useState('');
  const [filterStock, setFilterStock] = useState('');
  const [onlyLowStock, setOnlyLowStock] = useState(false);
  const [dispensingId, setDispensingId] = useState(null);

  // Quick Safety Test Simulator in Pharmacy
  const [testPatientId, setTestPatientId] = useState('PAT-001');
  const [testDrug, setTestDrug] = useState('Amoxicillin');
  const [safetyCheckResult, setSafetyCheckResult] = useState(null);
  const [checkingSafety, setCheckingSafety] = useState(false);

  const fetchPharmacyQueue = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/pharmacy/queue');
      const data = await res.json();
      setQueue(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const fetchInventory = async () => {
    setInventoryLoading(true);
    try {
      const params = new URLSearchParams();
      if (currentFacility?.id) params.append('facility_id', currentFacility.id);
      if (onlyLowStock) params.append('low_stock', 'true');
      const res = await fetch(`/api/pharmacy/inventory?${params.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setInventory(data);
      }
    } catch (err) {
      console.error(err);
    } finally {
      setInventoryLoading(false);
    }
  };

  useEffect(() => {
    fetchPharmacyQueue();
    fetchInventory();
  }, [currentFacility, onlyLowStock]);

  const handleDispense = async (prescriptionId) => {
    setDispensingId(prescriptionId);
    try {
      const res = await fetch(`/api/prescriptions/${prescriptionId}/dispense`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: currentUser?.id || 'USR-PHARM-01',
          user_name: currentUser?.full_name || 'Tigist Haile',
          user_role: currentUser?.role || 'PHARMACIST',
          facility_id: currentFacility?.id || 'FAC-JUMC'
        })
      });

      if (res.ok) {
        await fetchPharmacyQueue();
      }
    } catch (err) {
      alert('Dispensing failed');
    } finally {
      setDispensingId(null);
    }
  };

  const handleRunSafetyTest = async () => {
    setCheckingSafety(true);
    setSafetyCheckResult(null);
    try {
      const res = await fetch('/api/prescriptions/safety-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          patient_id: testPatientId,
          medication_name: testDrug
        })
      });
      const data = await res.json();
      setSafetyCheckResult(data);
    } catch (err) {
      console.error(err);
    } finally {
      setCheckingSafety(false);
    }
  };

  const filteredQueue = queue.filter(item =>
    item.medication_name.toLowerCase().includes(filterPatient.toLowerCase()) ||
    item.first_name.toLowerCase().includes(filterPatient.toLowerCase()) ||
    item.npdms_id.toLowerCase().includes(filterPatient.toLowerCase())
  );

  const filteredInventory = inventory.filter(item =>
    item.medication_name.toLowerCase().includes(filterStock.toLowerCase()) ||
    (item.generic_name && item.generic_name.toLowerCase().includes(filterStock.toLowerCase())) ||
    item.batch_number.toLowerCase().includes(filterStock.toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Top Header & Sub-Tabs */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Pill className="w-5 h-5 text-indigo-600" />
              {t.navPharmacy}
            </h2>
            <p className="text-xs text-slate-500">
              Real-time dispensing verification, drug stock tracking, batch expirations, and cross-facility allergy safety checks.
            </p>
          </div>

          {/* Sub Navigation Toggle */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
            <button
              onClick={() => setActiveTab('queue')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md transition ${activeTab === 'queue' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              Prescription Queue ({queue.length})
            </button>
            <button
              onClick={() => setActiveTab('inventory')}
              className={`px-3 py-1.5 text-xs font-bold rounded-md flex items-center gap-1.5 transition ${activeTab === 'inventory' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
            >
              <Package className="w-3.5 h-3.5" />
              Drug Inventory ({inventory.length})
            </button>
          </div>
        </div>
      </div>

      {activeTab === 'inventory' ? (
        /* MEDICATION INVENTORY & BATCH CONTROL VIEW */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-xs">
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input
                type="text"
                placeholder="Search drug, generic name, or batch..."
                value={filterStock}
                onChange={(e) => setFilterStock(e.target.value)}
                className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyLowStock}
                  onChange={(e) => setOnlyLowStock(e.target.checked)}
                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                Show Low Stock Only
              </label>

              <button
                onClick={fetchInventory}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg flex items-center gap-1.5 transition"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                  <Package className="w-4 h-4 text-indigo-600" />
                  Facility Pharmaceutical Stock Ledger
                </h3>
                <p className="text-[11px] text-slate-500">
                  Stock levels tracked in real-time with threshold alerts and expiration monitoring.
                </p>
              </div>
              <span className="text-xs font-bold px-2.5 py-1 bg-indigo-50 text-indigo-700 rounded-full border border-indigo-100">
                {currentFacility?.name || 'All Facilities'}
              </span>
            </div>

            {inventoryLoading ? (
              <div className="p-8 text-center text-slate-400 text-xs">Loading pharmaceutical inventory...</div>
            ) : filteredInventory.length === 0 ? (
              <div className="p-8 text-center text-slate-400 text-xs">No medication items match your criteria.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-4">Medication & Strength</th>
                      <th className="py-3 px-4">Generic / Form</th>
                      <th className="py-3 px-4">Batch Number</th>
                      <th className="py-3 px-4">Units in Stock</th>
                      <th className="py-3 px-4">Expiry Date</th>
                      <th className="py-3 px-4">Storage Location</th>
                      <th className="py-3 px-4 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredInventory.map(item => {
                      const isLow = item.quantity_in_stock <= item.min_threshold_alert;
                      const isExpiring = new Date(item.expiry_date) < new Date(Date.now() + 60 * 86400000);
                      return (
                        <tr key={item.id} className="hover:bg-slate-50/50 transition">
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-900">{item.medication_name}</div>
                            <div className="font-mono text-[10px] text-slate-400">{item.strength}</div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-medium text-slate-700">{item.generic_name || '—'}</div>
                            <div className="text-[10px] text-slate-400 font-bold">{item.dosage_form}</div>
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600 font-medium">
                            {item.batch_number}
                          </td>
                          <td className="py-3 px-4">
                            <div className={`font-bold ${isLow ? 'text-rose-600' : 'text-slate-800'}`}>
                              {item.quantity_in_stock} units
                            </div>
                            <div className="text-[10px] text-slate-400">Min: {item.min_threshold_alert}</div>
                          </td>
                          <td className="py-3 px-4">
                            <div className={`font-medium ${isExpiring ? 'text-amber-600 font-bold' : 'text-slate-700'}`}>
                              {item.expiry_date}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-slate-500 font-medium">
                            {item.storage_location || 'Main Pharmacy'}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {isLow ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <AlertTriangle className="w-3 h-3 text-rose-600" /> Low Stock
                              </span>
                            ) : isExpiring ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                Expiring Soon
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Sufficient
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* STANDARD PRESCRIPTION QUEUE VIEW */
        <div className="space-y-6">
          <div className="relative w-full sm:w-72">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input
              type="text"
              placeholder="Filter medication or patient..."
              value={filterPatient}
              onChange={(e) => setFilterPatient(e.target.value)}
              className="w-full pl-9 pr-4 py-2 border border-slate-200 rounded-lg text-xs focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>

      {/* Safety Engine Simulation Bar */}
      <div className="p-4 bg-gradient-to-r from-indigo-50 to-sky-50 border border-indigo-100 rounded-xl space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 font-bold text-xs text-indigo-950">
            <ShieldAlert className="w-4 h-4 text-indigo-600" />
            <span>Interactive Drug Safety & Allergy Engine (Test Simulation)</span>
          </div>
          <span className="text-[10px] bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded-full font-bold">
            Live Clinical Decision Support
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="text-slate-600 font-medium">Test Drug on Kemal Mohammed (PAT-001):</label>
          <input
            type="text"
            value={testDrug}
            onChange={(e) => setTestDrug(e.target.value)}
            className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-medium text-xs"
            placeholder="e.g. Amoxicillin, Penicillin, Bactrim, Amlodipine"
          />
          <button
            onClick={handleRunSafetyTest}
            disabled={checkingSafety}
            className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold rounded-lg transition"
          >
            {checkingSafety ? 'Checking...' : 'Run Safety Scan'}
          </button>
        </div>

        {safetyCheckResult && (
          <div className="p-3 bg-white rounded-lg border border-slate-200 text-xs space-y-1.5 animate-in fade-in">
            {safetyCheckResult.safe ? (
              <div className="flex items-center gap-2 text-emerald-700 font-bold">
                <CheckCircle2 className="w-4 h-4" />
                <span>Drug is safe! No documented allergies or active duplicate therapies detected.</span>
              </div>
            ) : (
              <div className="space-y-1.5">
                {safetyCheckResult.warnings.map((w, idx) => (
                  <div key={idx} className="p-2 bg-rose-50 border border-rose-300 rounded-md text-rose-950 font-medium">
                    <div className="flex items-center gap-1.5 text-rose-800 font-bold">
                      <AlertOctagon className="w-4 h-4 text-rose-600" />
                      <span>{w.title}</span>
                    </div>
                    <p className="mt-0.5 text-[11px]">{w.message}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Prescriptions Pending Dispensation Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 font-bold text-xs text-slate-700">
          Pending Prescriptions ({filteredQueue.length})
        </div>

        {loading ? (
          <div className="p-8 text-center text-slate-400 text-xs">Loading pharmacy queue...</div>
        ) : filteredQueue.length === 0 ? (
          <div className="p-8 text-center text-slate-400 text-xs">No active prescriptions pending dispensing.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase text-[11px]">
                  <th className="py-3 px-4">Patient</th>
                  <th className="py-3 px-4">Medication & Dosage</th>
                  <th className="py-3 px-4">Frequency / Duration</th>
                  <th className="py-3 px-4">Prescribed At</th>
                  <th className="py-3 px-4">Prescribing Doctor</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredQueue.map(item => (
                  <tr key={item.id} className="hover:bg-slate-50/50 transition">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{item.first_name} {item.father_name}</div>
                      <div className="font-mono text-[10px] text-sky-700 font-semibold">{item.npdms_id}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-indigo-900 text-sm">{item.medication_name}</div>
                      <div className="text-slate-500 font-medium">{item.dosage} ({item.route})</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      <div>{item.frequency}</div>
                      <div className="text-slate-500 text-[11px]">{item.duration}</div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800">{item.facility_name}</div>
                      <div className="text-[10px] text-slate-400">{item.prescribed_at}</div>
                    </td>
                    <td className="py-3 px-4 text-slate-700 font-medium">
                      {item.prescriber_name}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => handleDispense(item.id)}
                        disabled={dispensingId === item.id}
                        className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold rounded-lg shadow-2xs transition text-xs"
                      >
                        {dispensingId === item.id ? 'Dispensing...' : t.dispense}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
        </div>
      )}
    </div>
  );
}
