'use client';

import MobileTableView from '@/components/common/MobileTableView';
import React, { useState, useEffect } from 'react';
import { MapPin, Globe, Map, Compass, UserCheck, ShieldAlert, Plus, RefreshCw, CheckCircle2, Search, ArrowRight, Layers, Building, X } from 'lucide-react';
import { getStates, createState, getDistricts, createDistrict, createSubdistrict, resolveLocationAlias, createLocationRequest } from '@/app/actions/locationMaster';
import { getSubdistrictsCentral, getBlocksCentral } from '@/app/actions/centralLocationMaster';
import { getTerritories, createTerritory, assignTerritoryEmployee } from '@/app/actions/territoryBuilder';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';

const DEFAULT_TERRITORY_COL_WIDTHS = {
  code: 160,
  name: 200,
  type: 140,
  state: 180,
  assigned: 220,
  status: 120
};

export default function LocationTerritoryModule() {
  const [subTab, setSubTab] = useState('locations'); // 'locations' | 'territories' | 'alias'
  const [loading, setLoading] = useState(false);

  const [states, setStates] = useState([]);
  const [selectedState, setSelectedState] = useState('');
  const [districts, setDistricts] = useState([]);
  const [selectedDistrict, setSelectedDistrict] = useState(null);
  const [subdistricts, setSubdistricts] = useState([]);
  const [blocks, setBlocks] = useState([]);

  const [territories, setTerritories] = useState([]);

  // Column resizing hook for Territory table
  const {
    columnWidths: territoryColWidths,
    isResizing: isTerritoryResizing,
    handleMouseDown: handleTerritoryResizeStart,
    handleTouchStart: handleTerritoryTouchStart,
    handleDoubleClickReset: handleTerritoryReset,
    getTableTotalWidth: getTerritoryTotalWidth
  } = useTableColumnResize(DEFAULT_TERRITORY_COL_WIDTHS, 'workplace_territory_col_widths');

  // Modals for Registration
  const [showAddStateModal, setShowAddStateModal] = useState(false);
  const [stateForm, setStateForm] = useState({ name: '', code: '' });

  const [showAddDistrictModal, setShowAddDistrictModal] = useState(false);
  const [districtForm, setDistrictForm] = useState({ name: '', code: '' });

  const [showAddSubdistrictModal, setShowAddSubdistrictModal] = useState(false);
  const [subdistrictForm, setSubdistrictForm] = useState({ name: '', code: '' });

  // Alias Resolver State
  const [aliasQuery, setAliasQuery] = useState('');
  const [resolvedAlias, setResolvedAlias] = useState(null);

  // New Territory Form
  const [showAddTerritoryModal, setShowAddTerritoryModal] = useState(false);
  const [territoryForm, setTerritoryForm] = useState({
    territory_name: '',
    territory_type: 'TERRITORY',
    state_name: '',
    district_name: ''
  });

  const loadInitialData = async () => {
    setLoading(true);
    try {
      const [stList, terrList] = await Promise.all([
        getStates(),
        getTerritories()
      ]);
      setStates(stList || []);
      setTerritories(terrList || []);
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadInitialData();
  }, []);

  const handleStateChange = async (stId) => {
    setSelectedState(stId);
    setSelectedDistrict(null);
    setSubdistricts([]);
    setBlocks([]);
    if (!stId) {
      setDistricts([]);
      return;
    }
    const distList = await getDistricts(stId);
    setDistricts(distList || []);
  };

  const handleDistrictSelect = async (dist) => {
    setSelectedDistrict(dist);
    setSubdistricts([]);
    setBlocks([]);
    if (!dist?.id) return;
    const [subs, blks] = await Promise.all([
      getSubdistrictsCentral(dist.id, dist.name),
      getBlocksCentral(dist.id, dist.name)
    ]);
    setSubdistricts(subs || []);
    setBlocks(blks || []);
  };

  const handleCreateState = async (e) => {
    e.preventDefault();
    try {
      await createState(stateForm);
      setShowAddStateModal(false);
      setStateForm({ name: '', code: '' });
      loadInitialData();
      alert('State / UT registered successfully!');
    } catch (err) {
      alert('Error registering state: ' + err.message);
    }
  };

  const handleCreateDistrict = async (e) => {
    e.preventDefault();
    if (!selectedState) {
      alert('Please select a State first!');
      return;
    }
    try {
      await createDistrict({ ...districtForm, state_id: selectedState });
      setShowAddDistrictModal(false);
      setDistrictForm({ name: '', code: '' });
      const distList = await getDistricts(selectedState);
      setDistricts(distList || []);
      alert('District registered successfully!');
    } catch (err) {
      alert('Error registering district: ' + err.message);
    }
  };

  const handleCreateSubdistrict = async (e) => {
    e.preventDefault();
    if (!selectedDistrict) {
      alert('Please select a District first!');
      return;
    }
    try {
      await createSubdistrict({ ...subdistrictForm, state_id: selectedState, district_id: selectedDistrict.id, district_name: selectedDistrict.name });
      setShowAddSubdistrictModal(false);
      setSubdistrictForm({ name: '', code: '' });
      const subs = await getSubdistrictsCentral(selectedDistrict.id, selectedDistrict.name);
      setSubdistricts(subs || []);
      alert('Tehsil / Mandal registered successfully!');
    } catch (err) {
      alert('Error registering tehsil: ' + err.message);
    }
  };

  const handleTestAlias = async () => {
    if (!aliasQuery) return;
    const res = await resolveLocationAlias(aliasQuery);
    setResolvedAlias(res);
  };

  const handleCreateTerritory = async (e) => {
    e.preventDefault();
    try {
      await createTerritory(territoryForm);
      setShowAddTerritoryModal(false);
      setTerritoryForm({ territory_name: '', territory_type: 'TERRITORY', state_name: '', district_name: '' });
      loadInitialData();
      alert('Territory created successfully!');
    } catch (err) {
      alert('Error creating territory: ' + err.message);
    }
  };

  return (
    <div className="p-3 md:p-4 text-ink">
      {/* Sub-tab Switcher */}
      <div className="flex flex-nowrap md:flex-wrap overflow-x-auto no-scrollbar whitespace-nowrap gap-2 mb-4 md:mb-6 border-0 border-b border-solid border-line pb-3">
        <button
          type="button"
          onClick={() => setSubTab('locations')}
          className={`sub-tab-btn shrink-0 whitespace-nowrap border border-solid border-line ${subTab === 'locations' ? 'active' : ''}`}
        >
          <Globe size={18} /> Universal Location Registration & Master
        </button>
        <button
          type="button"
          onClick={() => setSubTab('territories')}
          className={`sub-tab-btn shrink-0 whitespace-nowrap border border-solid border-line ${subTab === 'territories' ? 'active' : ''}`}
        >
          <Map size={18} /> Sales Territory Builder
        </button>
        <button
          type="button"
          onClick={() => setSubTab('alias')}
          className={`sub-tab-btn shrink-0 whitespace-nowrap border border-solid border-line ${subTab === 'alias' ? 'active' : ''}`}
        >
          <Compass size={18} /> Smart Location Alias & Fuzzy Resolver
        </button>
      </div>

      {/* 1. UNIVERSAL LOCATION REGISTRATION & MASTER */}
      {subTab === 'locations' && (
        <div>
          <div className="grid grid-cols-1 lg:grid-cols-[280px_340px_1fr] gap-5">
            {/* 1. State Registration & Selector */}
            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5">
              <div className="flex flex-wrap gap-2 justify-between items-center mb-4">
                <h3 className="text-base font-bold m-0 text-sky-600">1. States / UTs</h3>
                <button
                  type="button"
                  onClick={() => setShowAddStateModal(true)}
                  className="px-2.5 py-1.5 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] hover:opacity-90 border-0 rounded-md font-bold cursor-pointer text-xs inline-flex items-center gap-1 transition-opacity"
                >
                  <Plus size={14} /> Add State
                </button>
              </div>
              <div className="max-h-[450px] overflow-y-auto">
                {states.length === 0 ? (
                  <div className="text-muted text-[0.85rem]">Loading states...</div>
                ) : (
                  states.map(st => {
                    const isSelected = selectedState === st.id;
                    return (
                      <div
                        key={st.id}
                        onClick={() => handleStateChange(st.id)}
                        className={`px-3 py-2.5 mb-1.5 rounded-md cursor-pointer text-[0.88rem] flex justify-between items-center border border-solid transition-colors ${
                          isSelected
                            ? 'bg-blue-500/15 border-blue-500 text-blue-600 font-bold'
                            : 'bg-raised border-transparent text-ink font-normal hover:border-line'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate">{st.name}</span>
                          {st.code && (
                            <span
                              className={`text-[0.7rem] font-extrabold px-1.5 py-0.5 rounded border border-solid tabular-nums shrink-0 ${
                                isSelected
                                  ? 'bg-blue-500/20 text-blue-700 border-blue-500/30'
                                  : 'bg-sky-500/15 text-sky-600 border-sky-500/30'
                              }`}
                            >
                              {st.code}
                            </span>
                          )}
                        </div>
                        <ArrowRight size={14} className={isSelected ? 'opacity-100 shrink-0' : 'opacity-40 shrink-0'} />
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* 2. District Registration & Selector */}
            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5">
              <div className="flex flex-wrap gap-2 justify-between items-center mb-4">
                <h3 className="text-base font-bold m-0 text-emerald-600 tabular-nums">
                  2. Districts {selectedState && `(${districts.length})`}
                </h3>
                {selectedState && (
                  <button
                    type="button"
                    onClick={() => setShowAddDistrictModal(true)}
                    className="px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 border-0 rounded-md text-white font-bold cursor-pointer text-xs inline-flex items-center gap-1 transition-colors"
                  >
                    <Plus size={14} /> Add District
                  </button>
                )}
              </div>
              {!selectedState ? (
                <div className="text-muted p-8 text-center text-[0.85rem]">
                  Select a state on the left to view districts.
                </div>
              ) : districts.length === 0 ? (
                <div className="text-muted p-8 text-center text-[0.85rem]">
                  No districts found. Click "+ Add District" to register a district.
                </div>
              ) : (
                <div className="max-h-[450px] overflow-y-auto">
                  {districts.map(d => {
                    const isSelected = selectedDistrict?.id === d.id;
                    return (
                      <div
                        key={d.id}
                        onClick={() => handleDistrictSelect(d)}
                        className={`px-3 py-2.5 mb-1.5 rounded-md cursor-pointer text-[0.88rem] flex items-center justify-between border border-solid transition-colors ${
                          isSelected
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 font-bold'
                            : 'bg-raised border-transparent text-ink font-medium hover:border-line'
                        }`}
                      >
                        <span className="truncate"><MapPin size={14} className="inline mr-2" />{d.name}</span>
                        <ArrowRight size={14} className={isSelected ? 'opacity-100 shrink-0' : 'opacity-40 shrink-0'} />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 3. Tehsil / Mandal / Block Breakdown & Registration */}
            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-5">
              <div className="flex flex-wrap gap-2 justify-between items-center mb-4">
                <h3 className="text-base font-bold m-0 text-amber-600">
                  3. Tehsil / Mandal / Block Breakdown
                </h3>
                {selectedDistrict && (
                  <button
                    type="button"
                    onClick={() => setShowAddSubdistrictModal(true)}
                    className="px-2.5 py-1.5 bg-amber-500 hover:bg-amber-600 border-0 rounded-md text-slate-950 font-bold cursor-pointer text-xs inline-flex items-center gap-1 transition-colors"
                  >
                    <Plus size={14} /> Add Tehsil
                  </button>
                )}
              </div>
              {!selectedDistrict ? (
                <div className="text-muted p-12 text-center text-[0.88rem]">
                  Select a district on the left to view Tehsils, Mandals, Blocks & Villages.
                </div>
              ) : (
                <div>
                  <div className="bg-raised p-3.5 rounded-lg mb-4 border border-solid border-line">
                    <div className="text-xs text-muted">Selected District:</div>
                    <div className="text-[1.1rem] font-bold text-emerald-600">{selectedDistrict.name}</div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Tehsils / Mandals */}
                    <div className="bg-raised p-3.5 rounded-lg border border-solid border-line">
                      <h4 className="text-sky-600 m-0 mb-2 text-[0.9rem] font-bold">Tehsils / Mandals / Talukas ({subdistricts.length})</h4>
                      <div className="text-[0.85rem] text-ink space-y-1">
                        {subdistricts.length === 0 ? (
                          <div className="text-muted">No Tehsils registered yet for this district.</div>
                        ) : (
                          subdistricts.map(sub => (
                            <div key={sub.id}>• {sub.subdistrict_name || sub.name} ({sub.subdistrict_type || 'TEHSIL'})</div>
                          ))
                        )}
                      </div>
                    </div>

                    {/* Development Blocks */}
                    <div className="bg-raised p-3.5 rounded-lg border border-solid border-line">
                      <h4 className="text-amber-600 m-0 mb-2 text-[0.9rem] font-bold">Development Blocks ({blocks.length})</h4>
                      <div className="text-[0.85rem] text-ink space-y-1">
                        {blocks.length === 0 ? (
                          <div className="text-muted">No Development Blocks registered yet for this district.</div>
                        ) : (
                          blocks.map(blk => (
                            <div key={blk.id}>• {blk.block_name || blk.name}</div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 2. TERRITORY BUILDER & EMPLOYEE ASSIGNMENTS */}
      {subTab === 'territories' && (
        <div>
          <div className="flex flex-wrap gap-2 justify-between items-center mb-4">
            <h3 className="text-[1.1rem] font-bold m-0 text-ink">Sales Territories & Hierarchy</h3>
            <button
              type="button"
              onClick={() => setShowAddTerritoryModal(true)}
              className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 border-0 rounded-lg text-white font-semibold cursor-pointer inline-flex items-center gap-1.5 text-sm transition-colors"
            >
              <Plus size={16} /> Create Territory
            </button>
          </div>

          <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl overflow-hidden">
            <MobileTableView id="Workplace/LocationTerritoryModule-1"><table className="table-fixed border-collapse text-[0.9rem]" style={{ width: `${Math.max(980, getTerritoryTotalWidth())}px` }}>
              <thead>
                <tr className="bg-raised text-muted border-0 border-b border-solid border-line">
                  <th className="relative px-4 py-3 text-left font-semibold" style={{ width: `${territoryColWidths.code}px` }}>
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">Territory Code</div>
                    <ColumnResizer columnKey="code" isResizing={isTerritoryResizing('code')} onMouseDown={(e) => handleTerritoryResizeStart('code', e)} onTouchStart={(e) => handleTerritoryTouchStart('code', e)} onDoubleClick={() => handleTerritoryReset('code')} />
                  </th>
                  <th className="relative px-4 py-3 text-left font-semibold" style={{ width: `${territoryColWidths.name}px` }}>
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">Territory Name</div>
                    <ColumnResizer columnKey="name" isResizing={isTerritoryResizing('name')} onMouseDown={(e) => handleTerritoryResizeStart('name', e)} onTouchStart={(e) => handleTerritoryTouchStart('name', e)} onDoubleClick={() => handleTerritoryReset('name')} />
                  </th>
                  <th className="relative px-4 py-3 text-left font-semibold" style={{ width: `${territoryColWidths.type}px` }}>
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">Type</div>
                    <ColumnResizer columnKey="type" isResizing={isTerritoryResizing('type')} onMouseDown={(e) => handleTerritoryResizeStart('type', e)} onTouchStart={(e) => handleTerritoryTouchStart('type', e)} onDoubleClick={() => handleTerritoryReset('type')} />
                  </th>
                  <th className="relative px-4 py-3 text-left font-semibold" style={{ width: `${territoryColWidths.state}px` }}>
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">State / Region</div>
                    <ColumnResizer columnKey="state" isResizing={isTerritoryResizing('state')} onMouseDown={(e) => handleTerritoryResizeStart('state', e)} onTouchStart={(e) => handleTerritoryTouchStart('state', e)} onDoubleClick={() => handleTerritoryReset('state')} />
                  </th>
                  <th className="relative px-4 py-3 text-left font-semibold" style={{ width: `${territoryColWidths.assigned}px` }}>
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">Assigned RSM / ASM</div>
                    <ColumnResizer columnKey="assigned" isResizing={isTerritoryResizing('assigned')} onMouseDown={(e) => handleTerritoryResizeStart('assigned', e)} onTouchStart={(e) => handleTerritoryTouchStart('assigned', e)} onDoubleClick={() => handleTerritoryReset('assigned')} />
                  </th>
                  <th className="relative px-4 py-3 text-left font-semibold" style={{ width: `${territoryColWidths.status}px` }}>
                    <div className="flex items-center w-full whitespace-normal break-words leading-tight">Status</div>
                    <ColumnResizer columnKey="status" isResizing={isTerritoryResizing('status')} onMouseDown={(e) => handleTerritoryResizeStart('status', e)} onTouchStart={(e) => handleTerritoryTouchStart('status', e)} onDoubleClick={() => handleTerritoryReset('status')} />
                  </th>
                </tr>
              </thead>
              <tbody>
                {territories.length === 0 ? (
                  <tr>
                    <td colSpan="6" className="p-8 text-center text-muted">
                      No Territories created yet. Click "Create Territory" to set up Sales Zones & Regions.
                    </td>
                  </tr>
                ) : (
                  territories.map(t => (
                    <tr key={t.id} className="border-0 border-b border-solid border-line text-ink hover:bg-raised transition-colors">
                      <td className="px-4 py-3 font-bold text-accent overflow-hidden text-ellipsis tabular-nums" title={t.territory_code}>{t.territory_code}</td>
                      <td className="px-4 py-3 font-semibold overflow-hidden text-ellipsis" title={t.territory_name}>{t.territory_name}</td>
                      <td className="px-4 py-3 text-muted overflow-hidden text-ellipsis" title={t.territory_type}>{t.territory_type}</td>
                      <td className="px-4 py-3 text-muted overflow-hidden text-ellipsis" title={t.state_name || 'Multi-State'}>{t.state_name || 'Multi-State'}</td>
                      <td className="px-4 py-3 text-emerald-600 overflow-hidden text-ellipsis" title={t.territory_employee_assignments?.[0]?.employee?.emp_name || 'Unassigned'}>{t.territory_employee_assignments?.[0]?.employee?.emp_name || 'Unassigned'}</td>
                      <td className="px-4 py-3">
                        <span className="text-xs font-bold bg-emerald-500/15 text-emerald-600 px-2 py-0.5 rounded">Active</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table></MobileTableView>
          </div>
        </div>
      )}

      {/* 3. LOCATION ALIAS RESOLVER */}
      {subTab === 'alias' && (
        <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl p-4 md:p-6 max-w-[650px]">
          <h3 className="text-[1rem] md:text-[1.1rem] font-bold m-0 mb-2 text-ink">Location Alias Resolver Engine</h3>
          <p className="hidden md:block text-muted text-[0.85rem] m-0 mb-5">
            Automatically normalizes non-standard raw location names (e.g. <code>Gurgaon $\rightarrow$ Gurugram</code>, <code>Dist Sirsa $\rightarrow$ Sirsa</code>, <code>Mohali $\rightarrow$ Sahibzada Ajit Singh Nagar</code>).
          </p>

          <div className="flex flex-col sm:flex-row gap-2.5 sm:gap-3 mb-4">
            <input
              type="text"
              value={aliasQuery}
              onChange={e => setAliasQuery(e.target.value)}
              placeholder="Enter raw location name (e.g. Gurgaon)"
              className="w-full sm:flex-1 px-3 py-2.5 bg-raised border border-solid border-line-strong rounded-lg text-ink outline-none focus:border-accent"
            />
            <button
              type="button"
              onClick={handleTestAlias}
              className="w-full sm:w-auto px-5 py-2.5 bg-[var(--spc-view-action,var(--accent-color))] text-[var(--crm-theme-on-accent,#ffffff)] hover:opacity-90 border-0 rounded-lg font-semibold cursor-pointer transition-opacity"
            >
              Resolve Alias
            </button>
          </div>

          {resolvedAlias && (
            <div className="bg-raised border border-solid border-emerald-500 p-4 rounded-lg text-ink">
              <div className="text-[0.85rem] text-muted">Resolved Official Name:</div>
              <div className="text-[1.2rem] font-bold text-emerald-600 mt-1">{resolvedAlias}</div>
            </div>
          )}
        </div>
      )}

      {/* MODAL: ADD STATE */}
      {showAddStateModal && (
        <div className="modal-overlay">
          <div className="modal-card p-6 w-full max-w-[420px]">
            <h3 className="text-[1.2rem] font-bold m-0 mb-4 text-ink">Register New State / UT</h3>
            <form onSubmit={handleCreateState}>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5">State / UT Name *</label>
                <input
                  type="text"
                  required
                  value={stateForm.name}
                  onChange={e => setStateForm({ ...stateForm, name: e.target.value })}
                  placeholder="e.g. Telangana"
                  className="w-full box-border px-3 py-2 bg-raised border border-solid border-line-strong rounded-md text-ink text-sm outline-none focus:border-accent"
                />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5">State Code (Optional)</label>
                <input
                  type="text"
                  value={stateForm.code}
                  onChange={e => setStateForm({ ...stateForm, code: e.target.value })}
                  placeholder="e.g. TS"
                  className="w-full box-border px-3 py-2 bg-raised border border-solid border-line-strong rounded-md text-ink text-sm outline-none focus:border-accent"
                />
              </div>
              <div className="flex justify-end gap-3 mt-5">
                <button type="button" onClick={() => setShowAddStateModal(false)} className="btn-action-secondary border border-solid border-line">Cancel</button>
                <button type="submit" className="btn-primary border border-solid border-transparent rounded-lg">Register State</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD DISTRICT */}
      {showAddDistrictModal && (
        <div className="modal-overlay">
          <div className="modal-card p-6 w-full max-w-[420px]">
            <h3 className="text-[1.2rem] font-bold m-0 mb-4 text-ink">Register New District</h3>
            <form onSubmit={handleCreateDistrict}>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5">District Name *</label>
                <input
                  type="text"
                  required
                  value={districtForm.name}
                  onChange={e => setDistrictForm({ ...districtForm, name: e.target.value })}
                  placeholder="e.g. Ludhiana"
                  className="w-full box-border px-3 py-2 bg-raised border border-solid border-line-strong rounded-md text-ink text-sm outline-none focus:border-accent"
                />
              </div>
              <div className="flex justify-end gap-3 mt-5">
                <button type="button" onClick={() => setShowAddDistrictModal(false)} className="btn-action-secondary border border-solid border-line">Cancel</button>
                <button type="submit" className="btn-primary border border-solid border-transparent rounded-lg">Register District</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD TEHSIL / SUBDISTRICT */}
      {showAddSubdistrictModal && (
        <div className="modal-overlay">
          <div className="modal-card p-6 w-full max-w-[420px]">
            <h3 className="text-[1.2rem] font-bold m-0 mb-4 text-ink">Register Tehsil / Mandal / Taluka</h3>
            <form onSubmit={handleCreateSubdistrict}>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5">Tehsil / Mandal Name *</label>
                <input
                  type="text"
                  required
                  value={subdistrictForm.name}
                  onChange={e => setSubdistrictForm({ ...subdistrictForm, name: e.target.value })}
                  placeholder="e.g. Khanna Tehsil"
                  className="w-full box-border px-3 py-2 bg-raised border border-solid border-line-strong rounded-md text-ink text-sm outline-none focus:border-accent"
                />
              </div>
              <div className="flex justify-end gap-3 mt-5">
                <button type="button" onClick={() => setShowAddSubdistrictModal(false)} className="btn-action-secondary border border-solid border-line">Cancel</button>
                <button type="submit" className="btn-primary border border-solid border-transparent rounded-lg">Register Tehsil</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CREATE TERRITORY MODAL */}
      {showAddTerritoryModal && (
        <div className="modal-overlay">
          <div className="modal-card p-6 w-full max-w-[480px]">
            <h3 className="text-[1.2rem] font-bold m-0 mb-4 text-ink">Create Sales Territory</h3>
            <form onSubmit={handleCreateTerritory}>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5">Territory Name *</label>
                <input
                  type="text"
                  required
                  value={territoryForm.territory_name}
                  onChange={e => setTerritoryForm({ ...territoryForm, territory_name: e.target.value })}
                  placeholder="e.g. Malwa South Territory"
                  className="w-full box-border px-3 py-2 bg-raised border border-solid border-line-strong rounded-md text-ink text-sm outline-none focus:border-accent"
                />
              </div>
              <div className="mb-4">
                <label className="text-[0.85rem] text-muted block mb-1.5">Territory Type</label>
                <select
                  value={territoryForm.territory_type}
                  onChange={e => setTerritoryForm({ ...territoryForm, territory_type: e.target.value })}
                  className="w-full box-border px-3 py-2 bg-raised border border-solid border-line-strong rounded-md text-ink text-sm outline-none focus:border-accent"
                >
                  <option value="ZONE">ZONE</option>
                  <option value="REGION">REGION</option>
                  <option value="TERRITORY">TERRITORY</option>
                  <option value="SALES_AREA">SALES AREA</option>
                </select>
              </div>
              <div className="flex justify-end gap-3 mt-5">
                <button
                  type="button"
                  onClick={() => setShowAddTerritoryModal(false)}
                  className="px-4 py-2 bg-transparent border border-solid border-line-strong rounded-lg text-muted font-medium cursor-pointer hover:bg-raised transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 border-0 rounded-lg text-white font-semibold cursor-pointer transition-colors"
                >
                  Create Territory
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
