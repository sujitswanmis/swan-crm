'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Calendar, Clock, Settings, Search, Filter, CheckCircle2,
  AlertCircle, RefreshCw, Edit3, Sparkles, Building2, X
} from 'lucide-react';
import WorkspaceDataTable from '@/components/common/WorkspaceDataTable';
import { TableViewToggle, useTableViewPreference } from '@/components/common/MobileTableView';
import { useCRMPageSize } from '@/components/common/CRMDesignSystem';
import { calculateNextDueDate } from '@/utils/orderFrequency';
import { upsertPartyOrderSchedule } from '@/app/actions/orderFulfillment';
import MaskedPhoneDisplay from '../common/MaskedPhoneDisplay';
import { buildPartyContactEntries, extractAllPartyPhones } from '../Party/partyContactUtils';
import StandardTablePagination from '../common/StandardTablePagination';
import { B2B_OPERATIONAL_STATUSES } from '@/components/Party/StageConfigModal';

const formatOrdinalDay = (value) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value ?? '');
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
};

const resolvePartnerOperationalStatus = (party) => {
  if (!party) return { id: 'Draft', label: '📝 Draft', color: '#94a3b8', bg: 'rgba(100, 116, 139, 0.15)', border: '#64748b', substage: '' };
  const rawStatus = party.activation_status || party.operational_status?.status || party.party_status || party.final_status || 'Draft';
  const substage = party.activation_substage || party.operational_status?.substage || '';

  const found = B2B_OPERATIONAL_STATUSES?.find(s => s.id === rawStatus);
  if (found) {
    return {
      id: found.id,
      label: found.label,
      color: found.color,
      bg: found.bg,
      border: found.border,
      substage
    };
  }

  if (rawStatus === 'Active') {
    return { id: 'Active', label: '🟢 Active', color: '#16a34a', bg: 'rgba(22, 163, 74, 0.15)', border: '#16a34a', substage };
  }
  if (rawStatus === 'Draft' || rawStatus === 'Draft_From_Lead') {
    return { id: 'Draft', label: '📝 Draft', color: '#94a3b8', bg: 'rgba(100, 116, 139, 0.15)', border: '#64748b', substage };
  }
  return {
    id: rawStatus,
    label: rawStatus,
    color: '#d97706',
    bg: 'rgba(217, 119, 6, 0.15)',
    border: '#d97706',
    substage
  };
};

const FREQUENCY_OPTIONS = [
  { id: 'DAILY', label: 'Daily (Every Working Day)', desc: 'Call every single day' },
  { id: 'WEEKLY', label: 'Weekly (Select Days)', desc: 'Call on specific days of week' },
  { id: 'HALF_MONTHLY', label: 'Half Month (Fortnightly)', desc: '1st & 16th of every month' },
  { id: 'MONTHLY', label: 'Monthly (Select Date)', desc: 'Specific date every month' },
  { id: 'QUARTERLY', label: 'Quarterly (Every 3 Months)', desc: 'Quarterly business review' },
  { id: 'HALF_YEARLY', label: 'Half Yearly (Every 6 Months)', desc: 'Bi-annual check' },
  { id: 'YEARLY', label: 'Yearly (Annual Review)', desc: 'Once a year' },
  { id: 'CUSTOM_DAYS', label: 'Custom Days Interval', desc: 'Every N days (e.g. 15, 45)' }
];

const WEEKDAY_OPTIONS = [
  { id: 'MON', label: 'Mon' },
  { id: 'TUE', label: 'Tue' },
  { id: 'WED', label: 'Wed' },
  { id: 'THU', label: 'Thu' },
  { id: 'FRI', label: 'Fri' },
  { id: 'SAT', label: 'Sat' },
  { id: 'SUN', label: 'Sun' }
];

export default function OrderFrequencyMasterTable({
  schedules = [],
  loading = false,
  onRefresh,
  tenantId
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [frequencyFilter, setFrequencyFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [editingSchedule, setEditingSchedule] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useCRMPageSize(setCurrentPage);

  // Form State for editing frequency
  const [formState, setFormState] = useState({
    frequency_type: 'MONTHLY',
    weekly_days: ['MON'],
    monthly_date: 1,
    half_monthly_dates: [1, 16],
    custom_interval_days: 15,
    preferred_time_slot: 'ANYTIME',
    notes: ''
  });

  const [frequencyView, setFrequencyView] = useTableViewPreference('order_frequency_table_widths');

  const openEditModal = (schedule) => {
    setEditingSchedule(schedule);
    setSaveSuccessMsg('');
    let rawWeekly = schedule.weekly_days;
    if (typeof rawWeekly === 'string') {
      try { rawWeekly = JSON.parse(rawWeekly); } catch (_) { rawWeekly = ['MON']; }
    }
    if (!Array.isArray(rawWeekly) || rawWeekly.length === 0) rawWeekly = ['MON'];

    setFormState({
      frequency_type: schedule.frequency_type || 'MONTHLY',
      weekly_days: rawWeekly,
      monthly_date: Number(schedule.monthly_date) || 1,
      half_monthly_dates: schedule.half_monthly_dates || [1, 16],
      custom_interval_days: Number(schedule.custom_interval_days) || 15,
      preferred_time_slot: schedule.preferred_time_slot || 'ANYTIME',
      notes: schedule.notes || ''
    });
  };

  // Live preview of next calculated due date
  const calculatedNextDuePreview = useMemo(() => {
    try {
      return calculateNextDueDate(formState);
    } catch (_) {
      return 'N/A';
    }
  }, [formState]);

  const toggleWeekday = (dayId) => {
    setFormState(prev => {
      const exists = prev.weekly_days.includes(dayId);
      const nextDays = exists
        ? prev.weekly_days.filter(d => d !== dayId)
        : [...prev.weekly_days, dayId];
      return { ...prev, weekly_days: nextDays.length > 0 ? nextDays : ['MON'] };
    });
  };

  const handleSaveSchedule = async (e) => {
    e.preventDefault();
    if (!editingSchedule) return;
    setSaving(true);
    try {
      const res = await upsertPartyOrderSchedule({
        party_id: editingSchedule.party_id,
        ...formState,
        next_due_date: calculatedNextDuePreview
      }, tenantId);

      if (res.success) {
        setSaveSuccessMsg('Frequency rule updated successfully!');
        if (onRefresh) onRefresh();
        setTimeout(() => {
          setEditingSchedule(null);
          setSaveSuccessMsg('');
        }, 800);
      } else {
        alert('Failed to save rule: ' + (res.error || 'Unknown error'));
      }
    } catch (err) {
      alert('Error updating schedule: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  // Filtered schedules
  const filteredSchedules = useMemo(() => {
    return schedules.filter(item => {
      const p = item.party;
      if (!p) return false;

      // Exclude unconfirmed S00 handoffs / drafts (strictly match Party Master Report)
      const isUnconfirmedHandoff = p.party_status === 'Draft_From_Lead' || p.onboarding_stage === 'S00_Party_Entry';
      if (isUnconfirmedHandoff) return false;

      if (frequencyFilter !== 'ALL' && item.frequency_type !== frequencyFilter) return false;
      if (tierFilter !== 'ALL' && (p.party_type || '').toLowerCase() !== tierFilter.toLowerCase()) return false;

      if (!searchTerm) return true;
      const term = searchTerm.toLowerCase().trim();
      const code = (p.distributor_code || p.dealer_code || p.party_universal_code || '').toLowerCase();
      const firm = (p.firm_name || '').toLowerCase();
      const person = (p.owner_name || p.contact_person_name_1 || '').toLowerCase();
      const city = (p.district_name || '').toLowerCase();
      const state = (p.state_name || '').toLowerCase();
      const phones = extractAllPartyPhones(p).join(' ').toLowerCase();

      return code.includes(term) || firm.includes(term) || person.includes(term) || city.includes(term) || state.includes(term) || phones.includes(term);
    });
  }, [schedules, frequencyFilter, tierFilter, searchTerm]);

  // Reset page to 1 when filters or pageSize change
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, frequencyFilter, tierFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredSchedules.length / (pageSize === 100000 ? (filteredSchedules.length || 1) : pageSize)));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const paginatedSchedules = useMemo(() => {
    if (pageSize === 100000) return filteredSchedules;
    const start = (currentPage - 1) * pageSize;
    return filteredSchedules.slice(start, start + pageSize);
  }, [filteredSchedules, currentPage, pageSize]);

  return (
    <div className="w-full">
      {/* Compact Search & Filters Bar (Task Planner Density — Search FIRST, single Refresh lives in Bar 1) */}
      <div className="crm-saas-card px-2.5 py-1.5 mb-2 flex items-center justify-between flex-wrap gap-2 w-full">
        <div className="relative flex items-center flex-1 min-w-0 w-full sm:w-auto sm:min-w-[200px] sm:max-w-[360px]">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            placeholder="Search Partner Code, Firm Name, Location..."
            className="crm-saas-input w-full py-1 pr-6 pl-7 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent transition"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              title="Clear search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 bg-transparent border-0 cursor-pointer p-0.5 flex items-center text-muted hover:text-ink transition"
            >
              <X size={12} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <select
            value={frequencyFilter}
            onChange={e => setFrequencyFilter(e.target.value)}
            className="px-2 py-1 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent transition"
          >
            <option value="ALL">All Frequencies</option>
            {FREQUENCY_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </select>

          <select
            value={tierFilter}
            onChange={e => setTierFilter(e.target.value)}
            className="px-2 py-1 bg-canvas border border-solid border-line rounded-lg text-ink text-xs outline-none focus:border-accent transition"
          >
            <option value="ALL">All Partner Tiers</option>
            <option value="Distributor">Distributor</option>
            <option value="Dealer">Dealer</option>
            <option value="Sub-Dealer">Sub-Dealer</option>
          </select>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="px-2.5 py-1 bg-surface border border-solid border-line rounded-lg text-ink hover:border-accent/50 inline-flex items-center gap-1 text-xs font-semibold transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </button>

          <TableViewToggle view={frequencyView} onChange={setFrequencyView} style={{ marginLeft: 0 }} />
        </div>
      </div>

      {/* Frequency Master Table with Column Resizers and Sticky Header */}
      <div className="crm-saas-card overflow-hidden w-full flex flex-col">
        <WorkspaceDataTable id="order_frequency_table_widths" label="Order frequency" view={frequencyView}
          columns={[
            ['code_tier', 'Code & Tier', 170],
            ['firm_contact', 'Firm & Contact', 260],
            ['location', 'Location', 170],
            ['frequency', 'Calling Frequency Rule', 210],
            ['next_due', 'Next Due (IST)', 170],
            ['actions', 'Action', 140]
          ]}>
            <tbody>
              {filteredSchedules.length === 0 ? (
                <tr>
                  <td colSpan="6" className="p-12 text-center text-muted">
                    No channel partners found matching the filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedSchedules.map(item => {
                  const p = item.party;
                  const isDist = p.party_type === 'Distributor';
                  const isDealer = p.party_type === 'Dealer';
                  const contactEntries = buildPartyContactEntries(p);
                  const opStatus = resolvePartnerOperationalStatus(p);

                  const freqLabel = FREQUENCY_OPTIONS.find(f => f.id === item.frequency_type)?.label || item.frequency_type;

                  let freqDetails = '';
                  if (item.frequency_type === 'WEEKLY') {
                    const days = Array.isArray(item.weekly_days) ? item.weekly_days.join(', ') : item.weekly_days;
                    freqDetails = `Days: ${days}`;
                  } else if (item.frequency_type === 'MONTHLY') {
                    freqDetails = `Date: ${formatOrdinalDay(item.monthly_date)} of month`;
                  } else if (item.frequency_type === 'HALF_MONTHLY') {
                    freqDetails = '1st & 16th of month';
                  } else if (item.frequency_type === 'CUSTOM_DAYS') {
                    freqDetails = `Every ${item.custom_interval_days} days`;
                  }

                  return (
                    <tr key={item.party_id} className="border-0 border-b border-solid border-line hover:bg-raised/50 transition-colors">
                      <td className="px-3 py-2">
                        <div className={`font-extrabold text-[0.9rem] tabular-nums ${isDist ? 'text-sky-500' : isDealer ? 'text-emerald-500' : 'text-amber-500'}`}>
                          {p.distributor_code || p.dealer_code || p.party_universal_code}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                          <span className={`inline-block text-[0.68rem] font-bold px-1.5 py-0.5 rounded ${
                            isDist ? 'bg-sky-500/20 text-sky-500' : isDealer ? 'bg-emerald-500/20 text-emerald-500' : 'bg-amber-500/20 text-amber-500'
                          }`}>
                            {p.party_type || 'Partner'}
                          </span>
                          <span
                            className="inline-flex items-center gap-1 text-[0.68rem] font-extrabold px-2 py-0.5 rounded border border-solid"
                            style={{
                              background: opStatus.bg,
                              color: opStatus.color,
                              borderColor: opStatus.border
                            }}
                            title={`S08 Operational Status: ${opStatus.label}${opStatus.substage ? ' (' + opStatus.substage + ')' : ''}`}
                          >
                            {opStatus.label}
                          </span>
                        </div>
                      </td>

                      <td className="px-3 py-2">
                        <div className="font-bold text-ink mb-1">
                          {p.firm_name}
                        </div>
                        <div className="flex flex-col gap-1">
                          {contactEntries.length === 0 ? (
                            <span className="text-[0.74rem] text-muted">{p.owner_name || p.contact_person_name_1 || 'Principal'}</span>
                          ) : (
                            contactEntries.map(entry => (
                              <div key={entry.tag} className="text-[0.74rem] text-muted flex items-center gap-1 flex-wrap leading-snug tabular-nums">
                                <span
                                  style={{ background: `${entry.color}20`, color: entry.color, borderColor: `${entry.color}40` }}
                                  className="text-[0.62rem] font-extrabold px-1 py-0.5 rounded border border-solid shrink-0 leading-none"
                                >
                                  {entry.tag}
                                </span>
                                <span className="font-semibold text-ink">{entry.name}</span>
                                {entry.phones.map(num => (
                                  <MaskedPhoneDisplay key={`${entry.tag}-${num}`} phone={num} size="sm" />
                                ))}
                              </div>
                            ))
                          )}
                        </div>
                      </td>

                      <td className="px-3 py-2 text-[0.82rem]">
                        <div className="font-semibold text-ink">{p.district_name || 'District'}</div>
                        <div className="text-muted">{p.state_name || 'State'}</div>
                      </td>

                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[0.76rem] font-bold px-2.5 py-0.5 rounded-md bg-blue-500/15 text-blue-500">
                            {freqLabel.split('(')[0].trim()}
                          </span>
                        </div>
                        {freqDetails && (
                          <div className="text-[0.73rem] text-muted mt-1 tabular-nums">
                            {freqDetails}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5 font-bold text-ink tabular-nums">
                          <Calendar size={14} className="text-sky-500 shrink-0" />
                          <span>{item.next_due_date || 'Not Set'}</span>
                        </div>
                        {item.last_followup_at && (
                          <div className="text-[0.72rem] text-muted mt-0.5 tabular-nums">
                            Last Call: {item.last_followup_at.slice(0, 10)}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2 text-center">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="px-3 py-1.5 bg-blue-500/15 hover:bg-blue-500/25 border border-solid border-blue-500/30 text-blue-500 rounded-md text-[0.78rem] font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Edit3 size={13} />
                          Set Rule
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
        </WorkspaceDataTable>

        {/* Standard Table Pagination Footer */}
        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={filteredSchedules.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Frequency Configuration Modal */}
      {editingSchedule && (
        <div className="crm-saas-modal-backdrop z-[9999]">
          <div className="crm-saas-modal w-full max-w-[540px] overflow-hidden">
            <div className="px-6 py-5 border-0 border-b border-solid border-line flex justify-between items-center bg-blue-500/10">
              <div className="flex items-center gap-2">
                <Clock size={20} className="text-sky-500" />
                <h3 className="m-0 text-[1.15rem] font-extrabold text-ink">
                  Set Order Calling Frequency
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setEditingSchedule(null)}
                className="bg-transparent border-0 text-muted hover:text-ink cursor-pointer text-[1.2rem] p-1 rounded-lg hover:bg-raised transition-colors"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className="p-6">
              {/* Partner Quick Summary */}
              <div className="bg-raised px-4 py-3 rounded-lg border border-solid border-line mb-5">
                <div className="font-extrabold text-ink">
                  {editingSchedule.party?.firm_name}
                </div>
                <div className="text-[0.78rem] text-muted mt-0.5 tabular-nums">
                  {editingSchedule.party?.party_universal_code} • {editingSchedule.party?.district_name}, {editingSchedule.party?.state_name}
                </div>
              </div>

              {/* Frequency Selector */}
              <div className="mb-5">
                <label className="block text-[0.82rem] font-bold text-muted mb-1.5">
                  Recurrence Frequency *
                </label>
                <select
                  value={formState.frequency_type}
                  onChange={e => setFormState({ ...formState, frequency_type: e.target.value })}
                  className="crm-saas-input w-full px-3.5 py-2.5 border border-solid border-line-strong text-[0.88rem] font-semibold"
                >
                  {FREQUENCY_OPTIONS.map(opt => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              </div>

              {/* Weekly Day Selector */}
              {formState.frequency_type === 'WEEKLY' && (
                <div className="mb-5">
                  <label className="block text-[0.82rem] font-bold text-muted mb-1.5">
                    Select Calling Days of the Week:
                  </label>
                  <div className="flex gap-2 flex-wrap">
                    {WEEKDAY_OPTIONS.map(day => {
                      const isSelected = formState.weekly_days.includes(day.id);
                      return (
                        <button
                          key={day.id}
                          type="button"
                          onClick={() => toggleWeekday(day.id)}
                          className={`px-3.5 py-2 rounded-lg border border-solid font-bold text-[0.8rem] cursor-pointer transition-colors ${
                            isSelected
                              ? 'border-blue-500 bg-blue-600 text-white'
                              : 'border-line bg-raised text-muted hover:text-ink'
                          }`}
                        >
                          {day.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Monthly Date Selector */}
              {formState.frequency_type === 'MONTHLY' && (
                <div className="mb-5">
                  <label className="block text-[0.82rem] font-bold text-muted mb-1.5">
                    Monthly Calling Date (Day of Month: 1 to 31):
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="31"
                    value={formState.monthly_date}
                    onChange={e => setFormState({ ...formState, monthly_date: e.target.value })}
                    className="crm-saas-input w-full px-3.5 py-2.5 border border-solid border-line-strong text-[0.88rem] tabular-nums"
                  />
                  <div className="text-[0.74rem] text-muted mt-1 tabular-nums">
                    Every month on the {formState.monthly_date}th date, a follow-up will be scheduled.
                  </div>
                </div>
              )}

              {/* Half-Month Info */}
              {formState.frequency_type === 'HALF_MONTHLY' && (
                <div className="px-4 py-3 bg-blue-500/10 rounded-lg border border-solid border-blue-500/25 mb-5 text-[0.8rem] text-blue-500">
                  📅 Fortnightly schedule: Calls will automatically trigger on the <strong>1st</strong> and <strong>16th</strong> of every month.
                </div>
              )}

              {/* Custom Interval Days */}
              {formState.frequency_type === 'CUSTOM_DAYS' && (
                <div className="mb-5">
                  <label className="block text-[0.82rem] font-bold text-muted mb-1.5">
                    Call Interval in Days (e.g. 10, 20, 45):
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="365"
                    value={formState.custom_interval_days}
                    onChange={e => setFormState({ ...formState, custom_interval_days: e.target.value })}
                    className="crm-saas-input w-full px-3.5 py-2.5 border border-solid border-line-strong text-[0.88rem] tabular-nums"
                  />
                </div>
              )}

              {/* Live Preview Box */}
              <div className="bg-emerald-500/10 px-4 py-3.5 rounded-[10px] border border-solid border-emerald-500/30 mb-5 flex items-center justify-between">
                <div>
                  <div className="text-[0.72rem] text-emerald-500 font-bold uppercase tracking-wide">
                    Calculated Next Due Date (IST)
                  </div>
                  <div className="text-[1.15rem] font-extrabold text-emerald-500 mt-0.5 tabular-nums">
                    {calculatedNextDuePreview}
                  </div>
                </div>
                <div className="text-2xl">🔁</div>
              </div>

              {saveSuccessMsg && (
                <div className="px-4 py-2.5 bg-emerald-500/15 border border-solid border-emerald-500/50 text-emerald-500 rounded-lg mb-4 text-[0.84rem] font-medium">
                  ✓ {saveSuccessMsg}
                </div>
              )}

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingSchedule(null)}
                  className="crm-saas-btn-secondary border border-solid border-line-strong px-5 py-2.5 text-[0.84rem] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className={`crm-saas-btn-primary border-0 px-5 py-2.5 text-[0.84rem] ${saving ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
                >
                  {saving ? 'Saving Rule...' : 'Save Recurrence Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
