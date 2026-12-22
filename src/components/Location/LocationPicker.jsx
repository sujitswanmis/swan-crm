'use me';
'use client';

import React, { useState, useEffect } from 'react';
import { MapPin, Globe, AlertTriangle, Plus, Search, CheckCircle2, ChevronRight, X } from 'lucide-react';
import {
  getStatesCentral,
  getDistrictsCentral,
  getSubdistrictsCentral,
  getBlocksCentral,
  getSettlementsCentral,
  getPostOfficesCentral,
  submitLocationRequest
} from '@/app/actions/centralLocationMaster';

export default function LocationPicker({
  value = {},
  onChange = () => {},
  countryRequired = true,
  stateRequired = true,
  districtRequired = true,
  subdistrictEnabled = true,
  blockEnabled = true,
  settlementEnabled = true,
  postOfficeEnabled = true,
  pinEnabled = true,
  allowLocationRequest = true,
  disabled = false,
  readOnly = false,
  validationMode = 'strict',
  hideHeader = false,
  noStyle = false
}) {
  const [states, setStates] = useState([]);
  const [districts, setDistricts] = useState([]);
  const [subdistricts, setSubdistricts] = useState([]);
  const [blocks, setBlocks] = useState([]);
  const [settlements, setSettlements] = useState([]);
  const [postOffices, setPostOffices] = useState([]);

  const [selectedState, setSelectedState] = useState(value.state_id || '');
  const [selectedDistrict, setSelectedDistrict] = useState(value.district_id || '');
  const [selectedSubdistrict, setSelectedSubdistrict] = useState(value.subdistrict_id || '');
  const [selectedBlock, setSelectedBlock] = useState(value.block_id || '');
  const [selectedSettlement, setSelectedSettlement] = useState(value.settlement_id || '');
  const [selectedPostOffice, setSelectedPostOffice] = useState(value.post_office_id || '');
  const [pinCodeInput, setPinCodeInput] = useState(value.pin_code || '');

  // Guard warning for cross-state invalid combination
  const [hierarchyMismatch, setHierarchyMismatch] = useState('');

  // Location Not Found Modal
  const [showRequestModal, setShowRequestModal] = useState(false);
  const [requestForm, setRequestForm] = useState({
    requested_location_type: 'SETTLEMENT',
    proposed_name: '',
    reason: '',
    proposed_pin_code: ''
  });

  useEffect(() => {
    loadStates();
  }, []);

  const loadStates = async () => {
    const data = await getStatesCentral('00000000-0000-0000-0000-000000000001');
    setStates(data || []);
  };

  // State Change Handler
  const handleStateChange = async (e) => {
    const stId = e.target.value;
    setSelectedState(stId);
    setSelectedDistrict('');
    setSelectedSubdistrict('');
    setSelectedBlock('');
    setSelectedSettlement('');
    setSelectedPostOffice('');
    setDistricts([]);
    setSubdistricts([]);
    setBlocks([]);
    setSettlements([]);
    setPostOffices([]);
    setHierarchyMismatch('');

    if (stId) {
      const dists = await getDistrictsCentral(stId);
      setDistricts(dists || []);
    }
    emitChange({ state_id: stId, district_id: '', subdistrict_id: '', block_id: '', settlement_id: '', post_office_id: '', pin_code: pinCodeInput });
  };

  // District Change Handler
  const handleDistrictChange = async (e) => {
    const distId = e.target.value;
    setSelectedDistrict(distId);
    setSelectedSubdistrict('');
    setSelectedBlock('');
    setSelectedSettlement('');
    setSelectedPostOffice('');
    setSubdistricts([]);
    setBlocks([]);
    setSettlements([]);
    setPostOffices([]);
    setHierarchyMismatch('');

    if (distId) {
      const [subs, blks, setts, pos] = await Promise.all([
        subdistrictEnabled ? getSubdistrictsCentral(distId) : Promise.resolve([]),
        blockEnabled ? getBlocksCentral(distId) : Promise.resolve([]),
        settlementEnabled ? getSettlementsCentral(distId) : Promise.resolve([]),
        postOfficeEnabled ? getPostOfficesCentral('', distId) : Promise.resolve([])
      ]);
      setSubdistricts(subs || []);
      setBlocks(blks || []);
      setSettlements(setts || []);
      setPostOffices(pos || []);
    }
    emitChange({ state_id: selectedState, district_id: distId, subdistrict_id: '', block_id: '', settlement_id: '', post_office_id: '', pin_code: pinCodeInput });
  };

  // PIN Code Lookup Handler
  const handlePinLookup = async (pin) => {
    setPinCodeInput(pin);
    if (pin.length === 6) {
      const pos = await getPostOfficesCentral(pin);
      if (pos && pos.length > 0) {
        setPostOffices(pos);
      }
    }
    emitChange({ state_id: selectedState, district_id: selectedDistrict, subdistrict_id: selectedSubdistrict, block_id: selectedBlock, settlement_id: selectedSettlement, post_office_id: selectedPostOffice, pin_code: pin });
  };

  const emitChange = (newVal) => {
    onChange({
      country_id: '00000000-0000-0000-0000-000000000001',
      ...newVal
    });
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    try {
      await submitLocationRequest({
        ...requestForm,
        state_id: selectedState || null,
        district_id: selectedDistrict || null,
        reason: requestForm.reason || 'Location not found in Central Master'
      });
      setShowRequestModal(false);
      setRequestForm({ requested_location_type: 'SETTLEMENT', proposed_name: '', reason: '', proposed_pin_code: '' });
      alert('Location Request submitted to Location Admin successfully!');
    } catch (err) {
      alert('Failed to submit request: ' + err.message);
    }
  };

  return (
    <div className={noStyle ? undefined : 'crm-saas-card bg-surface border border-solid border-line p-5 rounded-xl shadow-[0_1px_3px_rgba(0,0,0,0.05)]'}>
      {!hideHeader && (
        <div className="flex justify-between items-center mb-4">
          <h4 className="m-0 text-[0.95rem] font-bold text-ink flex items-center gap-1.5">
            <MapPin size={18} className="text-[var(--spc-view-info,#2563eb)]" /> Cascading Location Picker (Central Master)
          </h4>
          {allowLocationRequest && (
            <button
              type="button"
              onClick={() => setShowRequestModal(true)}
              className="text-[0.78rem] bg-[var(--spc-view-info-bg,#eff6ff)] border border-solid border-[var(--spc-view-info-border,#bfdbfe)] text-[var(--spc-view-info,#2563eb)] font-bold px-2.5 py-1 rounded-md cursor-pointer flex items-center gap-1"
            >
              <Plus size={12} /> Location Not Found?
            </button>
          )}
        </div>
      )}

      {hierarchyMismatch && (
        <div className="bg-[var(--spc-view-danger-bg,#fef2f2)] border border-solid border-[var(--spc-view-danger-border,#fecaca)] text-[var(--spc-view-danger,#b91c1c)] px-3 py-2.5 rounded-md text-[0.82rem] mb-3.5 flex items-center gap-1.5">
          <AlertTriangle size={14} /> {hierarchyMismatch}
        </div>
      )}

      {/* Cascading Picker Form */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
        {/* Country */}
        <div>
          <label className="text-[0.78rem] font-semibold text-muted block mb-1">Country *</label>
          <select disabled className="w-full p-2.5 bg-raised border border-solid border-line-strong rounded-md text-ink text-[0.85rem] box-border">
            <option>India (IN)</option>
          </select>
        </div>

        {/* State */}
        <div>
          <label className="text-[0.78rem] font-semibold text-muted block mb-1">State / UT {stateRequired && '*'}</label>
          <select
            value={selectedState}
            onChange={handleStateChange}
            disabled={disabled || readOnly}
            className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border"
          >
            <option value="">Select State / UT...</option>
            {states.map(s => (
              <option key={s.id} value={s.id}>{s.state_name} ({s.state_code})</option>
            ))}
          </select>
        </div>

        {/* District */}
        <div>
          <label className="text-[0.78rem] font-semibold text-muted block mb-1">District {districtRequired && '*'}</label>
          <select
            value={selectedDistrict}
            onChange={handleDistrictChange}
            disabled={disabled || readOnly || !selectedState}
            className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border"
          >
            <option value="">{selectedState ? 'Select District...' : 'Select State First'}</option>
            {districts.map(d => (
              <option key={d.id} value={d.id}>{d.district_name}</option>
            ))}
          </select>
        </div>

        {/* Tehsil / Sub-District */}
        {subdistrictEnabled && (
          <div>
            <label className="text-[0.78rem] font-semibold text-muted block mb-1">Tehsil / Sub-District</label>
            <select
              value={selectedSubdistrict}
              onChange={e => {
                setSelectedSubdistrict(e.target.value);
                emitChange({ state_id: selectedState, district_id: selectedDistrict, subdistrict_id: e.target.value, block_id: selectedBlock, settlement_id: selectedSettlement, post_office_id: selectedPostOffice, pin_code: pinCodeInput });
              }}
              disabled={disabled || readOnly || !selectedDistrict}
              className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border"
            >
              <option value="">{selectedDistrict ? 'Select Tehsil / Mandal...' : 'Select District First'}</option>
              {subdistricts.map(sub => (
                <option key={sub.id} value={sub.id}>{sub.subdistrict_name} ({sub.subdistrict_type})</option>
              ))}
            </select>
          </div>
        )}

        {/* Development Block */}
        {blockEnabled && (
          <div>
            <label className="text-[0.78rem] font-semibold text-muted block mb-1">Development Block</label>
            <select
              value={selectedBlock}
              onChange={e => {
                setSelectedBlock(e.target.value);
                emitChange({ state_id: selectedState, district_id: selectedDistrict, subdistrict_id: selectedSubdistrict, block_id: e.target.value, settlement_id: selectedSettlement, post_office_id: selectedPostOffice, pin_code: pinCodeInput });
              }}
              disabled={disabled || readOnly || !selectedDistrict}
              className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border"
            >
              <option value="">{selectedDistrict ? 'Select Block...' : 'Select District First'}</option>
              {blocks.map(b => (
                <option key={b.id} value={b.id}>{b.block_name}</option>
              ))}
            </select>
          </div>
        )}

        {/* City / Village */}
        {settlementEnabled && (
          <div>
            <label className="text-[0.78rem] font-semibold text-muted block mb-1">City / Town / Village</label>
            <select
              value={selectedSettlement}
              onChange={e => {
                setSelectedSettlement(e.target.value);
                emitChange({ state_id: selectedState, district_id: selectedDistrict, subdistrict_id: selectedSubdistrict, block_id: selectedBlock, settlement_id: e.target.value, post_office_id: selectedPostOffice, pin_code: pinCodeInput });
              }}
              disabled={disabled || readOnly || !selectedDistrict}
              className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border"
            >
              <option value="">{selectedDistrict ? 'Select City / Village...' : 'Select District First'}</option>
              {settlements.map(st => (
                <option key={st.id} value={st.id}>{st.settlement_name} ({st.settlement_type})</option>
              ))}
            </select>
          </div>
        )}

        {/* PIN Code Lookup */}
        {pinEnabled && (
          <div>
            <label className="text-[0.78rem] font-semibold text-muted block mb-1">PIN Code</label>
            <input
              type="text"
              maxLength={6}
              value={pinCodeInput}
              onChange={e => handlePinLookup(e.target.value)}
              placeholder="e.g. 141001"
              disabled={disabled || readOnly}
              className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border tabular-nums"
            />
          </div>
        )}
      </div>

      {/* MODAL: LOCATION NOT FOUND REQUEST */}
      {showRequestModal && (
        <div className="fixed inset-0 bg-[rgba(15,23,42,0.6)] backdrop-blur-[4px] flex items-center justify-center z-[1000] p-4">
          <div className="crm-saas-modal bg-surface border border-solid border-line rounded-2xl p-6 w-full max-w-[440px] text-ink">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-[1.1rem] font-bold m-0 text-ink">Request New Location Registration</h3>
              <button type="button" onClick={() => setShowRequestModal(false)} className="bg-transparent border-0 text-muted cursor-pointer inline-flex items-center justify-center p-1"><X size={18} /></button>
            </div>
            <form onSubmit={handleSubmitRequest}>
              <div className="mb-3.5">
                <label className="text-[0.8rem] text-muted font-semibold block mb-1">Location Type</label>
                <select value={requestForm.requested_location_type} onChange={e => setRequestForm({ ...requestForm, requested_location_type: e.target.value })} className="w-full p-2.5 bg-raised border border-solid border-line-strong rounded-md text-ink box-border">
                  <option value="DISTRICT">District</option>
                  <option value="SUBDISTRICT">Tehsil / Sub-District</option>
                  <option value="BLOCK">Development Block</option>
                  <option value="SETTLEMENT">City / Village</option>
                  <option value="POST_OFFICE">Post Office / PIN</option>
                </select>
              </div>
              <div className="mb-3.5">
                <label className="text-[0.8rem] text-muted font-semibold block mb-1">Proposed Location Name *</label>
                <input type="text" required value={requestForm.proposed_name} onChange={e => setRequestForm({ ...requestForm, proposed_name: e.target.value })} placeholder="e.g. New Industrial Focal Point" className="w-full p-2.5 bg-raised border border-solid border-line-strong rounded-md text-ink box-border" />
              </div>
              <div className="mb-3.5">
                <label className="text-[0.8rem] text-muted font-semibold block mb-1">PIN Code (Optional)</label>
                <input type="text" value={requestForm.proposed_pin_code} onChange={e => setRequestForm({ ...requestForm, proposed_pin_code: e.target.value })} placeholder="6-digit PIN" className="w-full p-2.5 bg-raised border border-solid border-line-strong rounded-md text-ink box-border tabular-nums" />
              </div>
              <div className="mb-4">
                <label className="text-[0.8rem] text-muted font-semibold block mb-1">Reason / Details *</label>
                <textarea required rows={3} value={requestForm.reason} onChange={e => setRequestForm({ ...requestForm, reason: e.target.value })} placeholder="Why is this location required?" className="w-full p-2.5 bg-raised border border-solid border-line-strong rounded-md text-ink box-border" />
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowRequestModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line-strong rounded-md text-ink cursor-pointer">Cancel</button>
                <button type="submit" className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] border-0 rounded-md font-bold cursor-pointer">Submit to Admin</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
