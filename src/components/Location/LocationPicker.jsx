'use client';

import React, { useState, useEffect, useRef } from 'react';
import { MapPin, AlertTriangle, Plus, X } from 'lucide-react';
import {
  getStatesCentral,
  getDistrictsCentral,
  getSubdistrictsCentral,
  getBlocksCentral,
  getSettlementsCentral,
  getPostOfficesCentral,
  submitLocationRequest
} from '@/app/actions/centralLocationMaster';

const DEFAULT_COUNTRY_ID = '00000000-0000-0000-0000-000000000001';

// Keep a saved historical value visible without offering it for new selections.
function locationOptions(rows, selected, label) {
  return rows.map(row => {
    const retired = row.status === 'INACTIVE' || row.is_active === false;
    if (retired && row.id !== selected) return null;
    return (
      <option key={row.id} value={row.id} disabled={retired}>
        {label(row)}{retired ? ' (inactive)' : ''}
      </option>
    );
  });
}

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

  const [selectedState, setSelectedState] = useState(value?.state_id || '');
  const [selectedDistrict, setSelectedDistrict] = useState(value?.district_id || '');
  const [selectedSubdistrict, setSelectedSubdistrict] = useState(value?.subdistrict_id || '');
  const [selectedBlock, setSelectedBlock] = useState(value?.block_id || '');
  const [selectedSettlement, setSelectedSettlement] = useState(value?.settlement_id || '');
  const [selectedPostOffice, setSelectedPostOffice] = useState(value?.post_office_id || '');
  const [pinCodeInput, setPinCodeInput] = useState(value?.pin_code || '');

  const [hierarchyMismatch, setHierarchyMismatch] = useState('');
  const [pinStatus, setPinStatus] = useState('');
  const [loadingChildren, setLoadingChildren] = useState(false);

  const [showRequestModal, setShowRequestModal] = useState(false);
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [requestForm, setRequestForm] = useState({
    requested_location_type: 'SETTLEMENT',
    proposed_name: '',
    reason: '',
    proposed_pin_code: ''
  });

  const lastEmittedRef = useRef('');

  useEffect(() => {
    let active = true;
    (async () => {
      const data = await getStatesCentral(DEFAULT_COUNTRY_ID);
      if (active) setStates(data || []);
    })();
    return () => { active = false; };
  }, []);

  // Sync external value prop changes into cascading dropdowns
  const extState = value?.state_id || '';
  const extDistrict = value?.district_id || '';
  const extSubdistrict = value?.subdistrict_id || '';
  const extBlock = value?.block_id || '';
  const extSettlement = value?.settlement_id || '';
  const extPostOffice = value?.post_office_id || '';
  const extPin = value?.pin_code || '';

  useEffect(() => {
    const key = [extState, extDistrict, extSubdistrict, extBlock, extSettlement, extPostOffice, extPin].join('|');
    if (key === lastEmittedRef.current) return;

    let active = true;
    setSelectedState(extState);
    setSelectedDistrict(extDistrict);
    setSelectedSubdistrict(extSubdistrict);
    setSelectedBlock(extBlock);
    setSelectedSettlement(extSettlement);
    setSelectedPostOffice(extPostOffice);
    setPinCodeInput(extPin);
    setHierarchyMismatch('');

    (async () => {
      if (!extState) {
        if (active) {
          setDistricts([]);
          setSubdistricts([]);
          setBlocks([]);
          setSettlements([]);
          setPostOffices([]);
        }
        return;
      }
      setLoadingChildren(true);
      try {
        const dists = await getDistrictsCentral(extState);
        if (!active) return;
        setDistricts(dists || []);

        if (extDistrict) {
          const belongs = (dists || []).some(d => d.id === extDistrict);
          if (!belongs && (dists || []).length > 0 && validationMode === 'strict') {
            setHierarchyMismatch('Selected District does not belong to the selected State.');
          }
          const [subs, blks, setts, pos] = await Promise.all([
            subdistrictEnabled ? getSubdistrictsCentral(extDistrict) : Promise.resolve([]),
            blockEnabled ? getBlocksCentral(extDistrict) : Promise.resolve([]),
            settlementEnabled ? getSettlementsCentral(extDistrict, extSubdistrict || null, extBlock || null) : Promise.resolve([]),
            postOfficeEnabled ? getPostOfficesCentral(extPin.length === 6 ? extPin : '', extDistrict) : Promise.resolve([])
          ]);
          if (!active) return;
          setSubdistricts(subs || []);
          setBlocks(blks || []);
          setSettlements(setts || []);
          setPostOffices(pos || []);
        } else {
          setSubdistricts([]);
          setBlocks([]);
          setSettlements([]);
          setPostOffices([]);
        }
      } finally {
        if (active) setLoadingChildren(false);
      }
    })();

    return () => { active = false; };
  }, [extState, extDistrict, extSubdistrict, extBlock, extSettlement, extPostOffice, extPin, subdistrictEnabled, blockEnabled, settlementEnabled, postOfficeEnabled, validationMode]);

  const emitChange = (newVal) => {
    const next = {
      country_id: DEFAULT_COUNTRY_ID,
      state_id: selectedState,
      district_id: selectedDistrict,
      subdistrict_id: selectedSubdistrict,
      block_id: selectedBlock,
      settlement_id: selectedSettlement,
      post_office_id: selectedPostOffice,
      pin_code: pinCodeInput,
      ...newVal
    };
    lastEmittedRef.current = [next.state_id, next.district_id, next.subdistrict_id, next.block_id, next.settlement_id, next.post_office_id, next.pin_code].join('|');
    onChange(next);
  };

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
    setPinStatus('');

    if (stId) {
      setLoadingChildren(true);
      const dists = await getDistrictsCentral(stId);
      setDistricts(dists || []);
      setLoadingChildren(false);
    }
    emitChange({ state_id: stId, district_id: '', subdistrict_id: '', block_id: '', settlement_id: '', post_office_id: '', pin_code: pinCodeInput });
  };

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
    setPinStatus('');

    if (distId) {
      setLoadingChildren(true);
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
      setLoadingChildren(false);
    }
    emitChange({ state_id: selectedState, district_id: distId, subdistrict_id: '', block_id: '', settlement_id: '', post_office_id: '', pin_code: pinCodeInput });
  };

  const handleSubdistrictChange = async (e) => {
    const subId = e.target.value;
    setSelectedSubdistrict(subId);
    setSelectedSettlement('');
    if (settlementEnabled && selectedDistrict) {
      const setts = await getSettlementsCentral(selectedDistrict, subId || null, selectedBlock || null);
      setSettlements(setts || []);
    }
    emitChange({ subdistrict_id: subId, settlement_id: '' });
  };

  const handleBlockChange = async (e) => {
    const blkId = e.target.value;
    setSelectedBlock(blkId);
    setSelectedSettlement('');
    if (settlementEnabled && selectedDistrict) {
      const setts = await getSettlementsCentral(selectedDistrict, selectedSubdistrict || null, blkId || null);
      setSettlements(setts || []);
    }
    emitChange({ block_id: blkId, settlement_id: '' });
  };

  const handlePostOfficeChange = (e) => {
    const poId = e.target.value;
    setSelectedPostOffice(poId);
    const chosen = postOffices.find(p => p.id === poId);
    const nextPin = chosen?.pin_code || pinCodeInput;
    if (chosen?.pin_code) setPinCodeInput(chosen.pin_code);
    emitChange({
      post_office_id: poId,
      pin_code: nextPin,
      settlement_id: chosen?.settlement_id || selectedSettlement
    });
  };

  const handlePinLookup = async (rawPin) => {
    const pin = String(rawPin || '').replace(/\D/g, '').slice(0, 6);
    setPinCodeInput(pin);
    setPinStatus('');

    let nextState = selectedState;
    let nextDistrict = selectedDistrict;
    let nextPostOffice = selectedPostOffice;

    if (pin.length === 6) {
      setLoadingChildren(true);
      const pos = await getPostOfficesCentral(pin);
      setLoadingChildren(false);
      if (pos && pos.length > 0) {
        setPostOffices(pos);
        const first = pos[0];
        setPinStatus(`${pos.length} post office${pos.length > 1 ? 's' : ''} found for ${pin}.`);
        if (first.state_id && !selectedState) {
          nextState = first.state_id;
          setSelectedState(first.state_id);
          const dists = await getDistrictsCentral(first.state_id);
          setDistricts(dists || []);
        }
        if (first.district_id && !selectedDistrict) {
          nextDistrict = first.district_id;
          setSelectedDistrict(first.district_id);
        }
        if (pos.length === 1) {
          nextPostOffice = first.id;
          setSelectedPostOffice(first.id);
        }
        if (selectedState && first.state_id && first.state_id !== selectedState && validationMode === 'strict') {
          setHierarchyMismatch(`PIN ${pin} belongs to ${first.state_name || 'another State'}, not the selected State.`);
        } else {
          setHierarchyMismatch('');
        }
      } else {
        setPinStatus(`No post office registered for PIN ${pin}.`);
      }
    } else if (pin.length > 0) {
      setPinStatus('Enter a 6-digit numeric PIN code.');
    }

    emitChange({
      state_id: nextState,
      district_id: nextDistrict,
      post_office_id: nextPostOffice,
      pin_code: pin
    });
  };

  const handleSubmitRequest = async (e) => {
    e.preventDefault();
    setRequestSubmitting(true);
    try {
      await submitLocationRequest({
        ...requestForm,
        state_id: selectedState || null,
        district_id: selectedDistrict || null,
        subdistrict_id: selectedSubdistrict || null,
        block_id: selectedBlock || null,
        reason: requestForm.reason || 'Location not found in Central Master'
      });
      setShowRequestModal(false);
      setRequestForm({ requested_location_type: 'SETTLEMENT', proposed_name: '', reason: '', proposed_pin_code: '' });
      alert('Location Request submitted to Location Admin successfully!');
    } catch (err) {
      alert('Failed to submit request: ' + err.message);
    } finally {
      setRequestSubmitting(false);
    }
  };

  return (
    <div className={noStyle ? undefined : 'crm-saas-card bg-surface border border-solid border-line p-5 rounded-xl shadow-[0_1px_3px_rgba(0,0,0,0.05)]'}>
      {!hideHeader && (
        <div className="flex justify-between items-center mb-4 flex-wrap gap-2">
          <h4 className="m-0 text-[0.95rem] font-bold text-ink flex items-center gap-1.5">
            <MapPin size={18} className="text-[var(--spc-view-info,#2563eb)]" /> Cascading Location Picker (Central Master)
            {loadingChildren && <span className="text-[0.72rem] text-muted font-medium ml-1">Loading…</span>}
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

      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
        {/* Country */}
        <div>
          <label className="text-[0.78rem] font-semibold text-muted block mb-1">Country {countryRequired && '*'}</label>
          <select disabled className="w-full p-2.5 bg-raised border border-solid border-line-strong rounded-md text-ink text-[0.85rem] box-border">
            <option value={DEFAULT_COUNTRY_ID}>India (IN)</option>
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
            {locationOptions(states, selectedState, row => row.state_name + ' (' + row.state_code + ')')}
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
            {locationOptions(districts, selectedDistrict, row => row.district_name)}
          </select>
        </div>

        {/* Tehsil / Sub-District */}
        {subdistrictEnabled && (
          <div>
            <label className="text-[0.78rem] font-semibold text-muted block mb-1">Tehsil / Sub-District</label>
            <select
              value={selectedSubdistrict}
              onChange={handleSubdistrictChange}
              disabled={disabled || readOnly || !selectedDistrict}
              className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border"
            >
              <option value="">{selectedDistrict ? 'Select Tehsil / Mandal...' : 'Select District First'}</option>
              {locationOptions(subdistricts, selectedSubdistrict, row => row.subdistrict_name + ' (' + row.subdistrict_type + ')')}
            </select>
          </div>
        )}

        {/* Development Block */}
        {blockEnabled && (
          <div>
            <label className="text-[0.78rem] font-semibold text-muted block mb-1">Development Block</label>
            <select
              value={selectedBlock}
              onChange={handleBlockChange}
              disabled={disabled || readOnly || !selectedDistrict}
              className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border"
            >
              <option value="">{selectedDistrict ? 'Select Block...' : 'Select District First'}</option>
              {locationOptions(blocks, selectedBlock, row => row.block_name)}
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
                emitChange({ settlement_id: e.target.value });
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
              inputMode="numeric"
              maxLength={6}
              value={pinCodeInput}
              onChange={e => handlePinLookup(e.target.value)}
              placeholder="e.g. 141001"
              disabled={disabled || readOnly}
              className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border tabular-nums"
            />
            {pinStatus && (
              <div className="text-[0.72rem] text-muted mt-1">{pinStatus}</div>
            )}
          </div>
        )}

        {/* Post Office */}
        {postOfficeEnabled && (
          <div>
            <label className="text-[0.78rem] font-semibold text-muted block mb-1">Post Office</label>
            <select
              value={selectedPostOffice}
              onChange={handlePostOfficeChange}
              disabled={disabled || readOnly || (!selectedDistrict && postOffices.length === 0)}
              className="w-full p-2.5 bg-surface border border-solid border-line-strong rounded-md text-ink text-[0.85rem] outline-none box-border"
            >
              <option value="">
                {postOffices.length > 0 ? 'Select Post Office...' : (selectedDistrict || pinCodeInput.length === 6 ? 'No Post Offices Found' : 'Select District or Enter PIN')}
              </option>
              {postOffices.map(po => (
                <option key={po.id} value={po.id}>
                  {po.post_office_name}{po.pin_code ? ` (${po.pin_code})` : ''}
                </option>
              ))}
            </select>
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
                  <option value="STATE">State / UT</option>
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
                <input type="text" inputMode="numeric" maxLength={6} value={requestForm.proposed_pin_code} onChange={e => setRequestForm({ ...requestForm, proposed_pin_code: e.target.value.replace(/\D/g, '').slice(0, 6) })} placeholder="6-digit PIN" className="w-full p-2.5 bg-raised border border-solid border-line-strong rounded-md text-ink box-border tabular-nums" />
              </div>
              <div className="mb-4">
                <label className="text-[0.8rem] text-muted font-semibold block mb-1">Reason / Details *</label>
                <textarea required rows={3} value={requestForm.reason} onChange={e => setRequestForm({ ...requestForm, reason: e.target.value })} placeholder="Why is this location required?" className="w-full p-2.5 bg-raised border border-solid border-line-strong rounded-md text-ink box-border" />
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowRequestModal(false)} className="px-4 py-2 bg-transparent border border-solid border-line-strong rounded-md text-ink cursor-pointer">Cancel</button>
                <button type="submit" disabled={requestSubmitting} className="px-4 py-2 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] border-0 rounded-md font-bold cursor-pointer disabled:opacity-60">
                  {requestSubmitting ? 'Submitting…' : 'Submit to Admin'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
