'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive, ArchiveRestore, BookUser, Building2, Eye, EyeOff, Filter, FolderInput, FolderMinus, FolderPlus, History,
  ListPlus, Pencil, Phone, Plus, Search, SlidersHorizontal, UsersRound, X,
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';
import MobileTableView from '@/components/common/MobileTableView';
import { normalizeIndianPhoneNumber } from '@/app/api/plivo/phone-number';
import { enqueueOfflineAction, syncPendingQueue } from '@/utils/offlineSync';
import { cacheContactsPage, getContactsPage, getFastContactsPage, sealContactsDraft } from '@/utils/callContactsLocalDb';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import { formatBranchStandard, formatBranchTooltip } from '@/utils/branchAccess';
import MultiColumnFilterModal from '@/components/TableControls/MultiColumnFilterModal';
import styles from './CallContacts.module.css';

const sources = [['private', 'My Contacts', BookUser], ['shared', 'Shared Groups', UsersRound], ['party', 'Assigned Parties', Building2]];
const contactColumns = [['name', 'Contact'], ['number', 'Number'], ['actions', 'Actions'],
  ['department', 'Dept. / Role'], ['group', 'Group'], ['branch', 'Branch']];
const contactFilterGroups = {
  name: [['name', 'Contact Name']],
  number: [['number', 'Number']],
  department: [['department', 'Department'], ['designation', 'Designation']],
  group: [['group', 'Group Name']],
  branch: [['branch', 'Branch']],
};
const widths = { name: 206, number: 180, actions: 90, department: 145, group: 120, branch: 184 };
const minWidths = { name: 128, number: 152, actions: 76, department: 114, group: 92, branch: 164 };
const partyBusinessColumns = [
  ['biz_contact_no_1', 'Business Mobile 1'], ['biz_contact_no_2', 'Business Mobile 2'],
  ['biz_alt_no_1', 'Business Alternate 1'], ['biz_alt_no_2', 'Business Alternate 2'],
];
const partyColumns = [
  ['code', 'Party Code'], ['firm', 'Firm Name & Mobile'], ['people', 'CP Name & Mobile'],
  ['hubBilling', 'Party Hub & Billing Route'],
  ['stateDistrict', 'State & District'], ['marketCoverageAreas', 'Market Coverage Areas'],
];
const partyWidths = { code: 126, firm: 210, people: 186, hubBilling: 194, stateDistrict: 130, marketCoverageAreas: 160 };
const partyMinWidths = { code: 98, firm: 158, people: 148, hubBilling: 138, stateDistrict: 110, marketCoverageAreas: 128 };
const partyFilterGroups = {
  code: [['code', 'Party Code']],
  firm: [['name', 'Firm Name'], ...partyBusinessColumns],
  people: [['cp1Name', 'CP1 Name'], ['cp1', 'CP1 Mobile'], ['cp2Name', 'CP2 Name'], ['cp2', 'CP2 Mobile']],
  hubBilling: [['partyHub', 'Party Hub'], ['billingRoute', 'Billing Route'], ['branch', 'Branch'], ['status', 'S08 Status']],
  stateDistrict: [['state', 'State'], ['district', 'District']],
  marketCoverageAreas: [['marketCoverageAreas', 'Market Coverage Areas']],
};
const contactFilterFields = Object.values(contactFilterGroups).flat();
const partyFilterFields = Object.values(partyFilterGroups).flat();
const phoneFilterFields = new Set(['number', 'cp1', 'cp2', ...partyBusinessColumns.map(([key]) => key)]);
const isAll = branch => ['', 'all', 'all branches', 'all companies'].includes(String(branch || '').toLowerCase());
const empty = { items: [], groups: [], branches: [], permissions: {}, total: 0 };
const blankContact = { name: '', mobile: '', alternate: '', personalEmail: '', officialEmail: '', department: '',
  designation: '', locations: [], branch: '', groupIds: [], note: '', customValues: {} };
const actionLabels = {
  save_contact: 'Saved contact', archive_contact: 'Archived contact', restore_contact: 'Restored contact',
  unlink_contact: 'Removed from group', link_contact: 'Added to a group', save_group: 'Saved group',
  archive_group: 'Archived group', restore_group: 'Restored group', set_access: 'Updated group access',
  revoke_access: 'Revoked group access', enable_contacts_view: 'Enabled Contact List View', create_field: 'Added custom field',
};

class ContactRequestError extends Error {
  constructor(message, status, existing) { super(message); this.status = status; this.existing = existing; }
}

async function request(scope, params, { body, signal } = {}) {
  const query = new URLSearchParams({ viewer: scope.userId, branch: scope.branch, ...params });
  if (scope.tenantId) query.set('tenant_id', scope.tenantId);
  const response = await fetch(`/api/plivo/call-contacts?${query}`, {
    cache: 'no-store', credentials: 'same-origin', signal,
    ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ContactRequestError(data.error || 'Contacts could not be loaded.', response.status, data.existing);
  return data;
}

function ContactNumber({ label, number, onDial, disabled, fullNumber, revealButton }) {
  return <small className={styles.contactNumber}>
    <span>{label && <span className={styles.phoneLabel}>{label} </span>}{fullNumber || number}</span>
    {onDial && <button type="button" className={styles.callButton} disabled={disabled} onClick={onDial} title="Call"
      aria-label={`Call ${label ? `${label} ` : ''}number ending in ${number.slice(-4)}`}><Phone size={13} aria-hidden="true" /></button>}
    {revealButton}
  </small>;
}

function PrivateContactNumber({ scope, contactId, groupId, slot, archived, online, ...numberProps }) {
  const [fullNumber, setFullNumber] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(null);
  useEffect(() => () => pending.current?.abort(), []);

  const toggleReveal = async () => {
    if (!online || pending.current) return;
    if (fullNumber) {
      setFullNumber('');
      return;
    }
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError('');
    try {
      const data = await request(scope, {
        mode: 'reveal-number', source: 'private', id: contactId, slot, archived: archived ? '1' : '0',
        ...(groupId && { group: groupId }),
      }, { signal: controller.signal });
      if (!controller.signal.aborted) setFullNumber(data.number);
    } catch (err) {
      if (!controller.signal.aborted) setError(err.message);
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setLoading(false);
    }
  };

  const Icon = fullNumber ? EyeOff : Eye;
  return <>
    <ContactNumber {...numberProps} fullNumber={fullNumber} revealButton={
      <button type="button" onClick={toggleReveal} disabled={!online || loading}
        aria-label={`${fullNumber ? 'Hide' : 'Show'} ${slot === 'alternate' ? 'alternate' : 'mobile'} number`}
        aria-pressed={Boolean(fullNumber)} aria-busy={loading}
        title={online ? (fullNumber ? 'Hide number' : 'Show full number') : 'Go online to show the number'}>
        <Icon size={13} aria-hidden="true" />
      </button>} />
    {error && <small role="alert">{error}</small>}
  </>;
}

function PartyPerson({ label, name, numbers, dialableSlots, onDial, disabled }) {
  if (!name && !numbers?.length) return null;
  return <div className={styles.partyPerson}>
    <span><strong>{name || label}</strong>{name && <small>{label}</small>}</span>
    {numbers?.map(number => <ContactNumber key={number.slot} label={number.slot} number={number.label} disabled={disabled}
      onDial={dialableSlots?.includes(number.key) ? () => onDial(number.key) : null} />)}
  </div>;
}

function BranchField({ label = 'Branch List', branches, value, onChange, disabled }) {
  if (!branches.length || disabled) {
    const branch = branches.find(item => item.branch_code === value);
    return <label>{label}
      <input readOnly value={branch ? formatBranchStandard(branch, branches) : (value || '')} title={branch ? (formatBranchTooltip(branch, branches) || undefined) : undefined} placeholder="No branch selected" />
    </label>;
  }
  return <div className={styles.branchField}>
    <UniversalBranchSelect label={label} branches={branches} value={value} onChange={onChange}
      placeholder="Select a branch" portalZIndex={110010} />
    {value && <button type="button" onClick={() => onChange('')} aria-label="Clear branch">Clear</button>}
  </div>;
}

function ContactForm({ panel, directory, group, source, saving, submit }) {
  const detail = panel.contact;
  const [values, setValues] = useState(() => ({
    ...blankContact, ...detail, branch: detail?.branchCode || (source === 'shared' ? group?.branchCode || '' : panel.defaultBranch || ''),
    groupIds: detail?.groups?.map(item => item.id) || (source === 'private' && group ? [group.id] : []),
    mobile: '', alternate: '', clearAlternate: false,
  }));
  const [draftLocation, setDraftLocation] = useState('');
  const set = (key, value) => setValues(current => ({ ...current, [key]: value }));
  const mobile = detail?.numbers?.find(item => item.slot === 'mobile')?.label;
  const alternate = detail?.numbers?.find(item => item.slot === 'alternate')?.label;
  const locations = () => {
    const next = draftLocation.trim();
    const current = values.locations || [];
    return next && current.length < 15 && !current.some(item => item.toLowerCase() === next.toLowerCase())
      ? [...current, next] : current;
  };
  const addLocation = () => { set('locations', locations()); setDraftLocation(''); };
  const activeGroups = directory.groups.filter(item => !item.archived);
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    const { name, mobile, alternate, personalEmail, officialEmail, department, designation, branch, groupIds, note, customValues, clearAlternate } = values;
    void submit('save_contact', { id: detail?.id, revision: detail?.revision, name, mobile, alternate,
      personalEmail, officialEmail, department, designation, branch, groupIds, note, customValues, clearAlternate,
      locations: locations() });
  }}>
    <label>Contact Name <span>*</span><input autoFocus required maxLength={120} value={values.name} onChange={event => set('name', event.target.value)} /></label>
    <label>Mobile Number <span>*</span><input type="tel" required={!detail} maxLength={24} value={values.mobile}
      placeholder={mobile ? `${mobile} · enter a new number to replace` : 'Enter mobile number'}
      onChange={event => set('mobile', event.target.value)} /></label>
    <label>Alternate Number<input type="tel" maxLength={24} value={values.alternate}
      placeholder={alternate || 'Optional'} disabled={values.clearAlternate} onChange={event => set('alternate', event.target.value)} />
      {alternate && <span className={styles.inline}><input type="checkbox" checked={values.clearAlternate}
        onChange={event => set('clearAlternate', event.target.checked)} /> Clear saved alternate</span>}
    </label>
    <label>Personal Mail ID<input type="email" maxLength={254} value={values.personalEmail} onChange={event => set('personalEmail', event.target.value)} /></label>
    <label>Official Mail ID<input type="email" maxLength={254} value={values.officialEmail} onChange={event => set('officialEmail', event.target.value)} /></label>
    <label>Department<input maxLength={80} value={values.department} onChange={event => set('department', event.target.value)} /></label>
    <label>Designation<input maxLength={80} value={values.designation} onChange={event => set('designation', event.target.value)} /></label>
    <label>Location Name
      <span className={styles.inline}>
        <input value={draftLocation} maxLength={60} placeholder="Type a name, then press Enter"
          onChange={event => setDraftLocation(event.target.value)} onKeyDown={event => {
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addLocation(); }
          }} />
        <button type="button" onClick={addLocation} disabled={!draftLocation.trim()}>Add</button>
      </span>
      <span className={styles.chips}>{(values.locations || []).map(location => <button key={location} type="button"
        aria-label={`Remove location ${location}`} onClick={() => set('locations', values.locations.filter(item => item !== location))}>
        {location} <X size={13} />
      </button>)}</span>
    </label>
    <BranchField branches={directory.branches} value={values.branch} disabled={source === 'shared'}
      onChange={value => { set('branch', value); set('groupIds', []); }} />
    {source === 'shared' ? <label>Group Name<input readOnly value={group?.name || detail?.groupName || ''} /></label>
      : <label>Group Name<select multiple size={Math.min(4, Math.max(2, activeGroups.length))} value={values.groupIds}
        onChange={event => set('groupIds', Array.from(event.target.selectedOptions, item => item.value))}>
        {activeGroups.filter(item => !item.branchCode || item.branchCode === values.branch)
          .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>{!activeGroups.length && <small>Create a group to organize contacts.</small>}</label>}
    <label className={styles.wide}>Short Note<textarea maxLength={600} rows={3} value={values.note}
      onChange={event => set('note', event.target.value)} /></label>
    {panel.fields.map(field => <label key={field.id}>{field.label}
      {field.field_type === 'dropdown'
        ? <select value={values.customValues?.[field.id] || ''} onChange={event =>
          set('customValues', { ...values.customValues, [field.id]: event.target.value })}>
          <option value="">Select</option>{field.choices.map(choice => <option key={choice}>{choice}</option>)}
        </select>
        : <input type={field.field_type === 'number' ? 'number' : field.field_type === 'date' ? 'date' : 'text'}
          step={field.field_type === 'number' ? 'any' : undefined} maxLength={220} value={values.customValues?.[field.id] || ''}
          onChange={event => set('customValues', { ...values.customValues, [field.id]: event.target.value })} />}
    </label>)}
    <div className={styles.wide}><button className={styles.primary} type="submit" disabled={saving}>Save Contact</button></div>
  </form>;
}

function GroupForm({ entry, directory, source, saving, submit, defaultBranch }) {
  const [name, setName] = useState(entry?.name || '');
  const [branch, setBranch] = useState(entry?.branchCode || defaultBranch);
  const [audience, setAudience] = useState(entry?.audience || 'members');
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    void submit('save_group', { groupId: entry?.id, revision: entry?.revision, name, branch, audience });
  }}>
    <label>Group Name <span>*</span><input autoFocus required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label>
    <BranchField branches={directory.branches} value={branch} onChange={setBranch} disabled={Boolean(entry)} />
    {source === 'shared' && directory.permissions.is_manager && <label>Who can see this group?
      <select value={audience} onChange={event => setAudience(event.target.value)}>
        <option value="members">Selected users</option>
        <option value="branch">Contacts users in this group’s branch</option>
      </select>
    </label>}
    <div className={styles.wide}><button className={styles.primary} type="submit" disabled={saving}>Save Group</button></div>
  </form>;
}

function CustomFieldForm({ saving, submit }) {
  const [label, setLabel] = useState('');
  const [fieldType, setFieldType] = useState('text');
  const [choices, setChoices] = useState('');
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    void submit('create_field', { label, fieldType, choices: choices.split('\n') });
  }}>
    <label>Field Name<input autoFocus required maxLength={60} value={label} onChange={event => setLabel(event.target.value)} /></label>
    <label>Field Type<select value={fieldType} onChange={event => setFieldType(event.target.value)}>
      <option value="text">Text</option><option value="number">Number</option>
      <option value="date">Date</option><option value="dropdown">Dropdown</option>
    </select></label>
    {fieldType === 'dropdown' && <label className={styles.wide}>Options (one per line)
      <textarea required rows={4} maxLength={1800} value={choices} onChange={event => setChoices(event.target.value)} />
    </label>}
    <div className={styles.wide}><button className={styles.primary} type="submit" disabled={saving}>Add Field</button></div>
  </form>;
}

function SharePanel({ group, scope, revision, saving, online, submit }) {
  const [query, setQuery] = useState('');
  const [members, setMembers] = useState(null);
  const [membersError, setMembersError] = useState('');
  const [lookup, setLookup] = useState(null);
  const [selection, setSelection] = useState(null);
  const [manage, setManage] = useState(false);
  const [confirmView, setConfirmView] = useState(false);
  const [feedback, setFeedback] = useState('');
  const { userId, tenantId, branch } = scope;
  const term = query.trim();
  const groupId = group.id;

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    request({ userId, tenantId, branch }, { mode: 'members', source: 'shared', group: groupId }, { signal: controller.signal })
      .then(data => {
        if (controller.signal.aborted) return;
        setMembers(data.members);
        setMembersError('');
      })
      .catch(error => { if (!controller.signal.aborted) setMembersError(error.message); });
    return () => controller.abort();
  }, [userId, tenantId, branch, groupId, revision, online]);

  useEffect(() => {
    if (!online) return;
    const controller = new AbortController();
    const timer = setTimeout(() => request({ userId, tenantId, branch },
      { mode: 'people', source: 'shared', group: groupId, q: term }, { signal: controller.signal })
      .then(data => { if (!controller.signal.aborted) setLookup({ term, people: data.people }); })
      .catch(error => { if (!controller.signal.aborted) setLookup({ term, error: error.message }); }), term ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [userId, tenantId, branch, groupId, term, revision, online]);

  const result = lookup?.term === term ? lookup : null;
  const memberById = new Map((members || []).map(member => [member.id, member]));
  const people = result?.people || [];
  const blocked = !online || saving;

  function selectEmployee(person) {
    setSelection(person);
    setManage(memberById.get(person.id)?.manage === true);
    setConfirmView(false);
    setFeedback('');
  }

  async function updateAccess(action) {
    setFeedback('');
    const result = await submit(action, {
      userId: selection.id,
      ...(action === 'set_access' && { manage }),
      ...(action === 'enable_contacts_view' && { confirmed: true }),
    }, false);
    if (!result) return;
    if (action === 'enable_contacts_view') {
      setSelection({ ...selection, blockedReason: '', canEnableView: false });
      setConfirmView(false);
      setFeedback(result.warning || 'Contact List View enabled. Save access to add this employee to the group.');
    } else {
      const member = { ...selection, manage };
      setMembers(current => [...(current || []).filter(item => item.id !== member.id), member]);
      setFeedback(`Access saved for ${selection.name} as ${manage ? 'Manager' : 'Can use'}.`);
    }
  }

  async function removeAccess(member) {
    const result = await submit('revoke_access', { userId: member.id }, false);
    if (!result) return;
    setMembers(current => current?.filter(item => item.id !== member.id));
    if (selection?.id === member.id) setSelection(null);
    setFeedback(`Access removed for ${member.name}.`);
  }

  return <div className={styles.sharePanel}>
    <section className={styles.employeeSearch} aria-label="Find employees">
      <label className={styles.employeeSearchLabel}>Find an employee
        <span className={styles.search}><Search size={17} aria-hidden="true" />
          <input autoFocus type="search" placeholder="Search by name or employee code" value={query} maxLength={80}
            aria-controls={people.length ? 'contact-group-employee-results' : undefined}
            onChange={event => {
              setQuery(event.target.value);
              if (event.target.value.trim() !== term) setLookup(null);
            }} />
        </span>
      </label>
      {!online && <p role="status">Reconnect to manage group access.</p>}
      {online && !result && <p role="status">Loading employees…</p>}
      {online && result?.error && <p role="alert">{result.error}</p>}
      {online && result?.people?.length === 0 && <p role="status">No matching employees. Try a different name or code.</p>}
      {online && people.length > 0 && <ul id="contact-group-employee-results" className={styles.employeeResults}>
        {people.map(person => {
          const member = memberById.get(person.id);
          return <li key={person.id}>
            <button type="button" className={styles.employeeOption} aria-pressed={selection?.id === person.id}
              disabled={saving} onClick={() => selectEmployee(person)}>
              <span><strong>{person.name}</strong>{person.code && <small>{person.code}</small>}</span>
              {member ? <span className={styles.employeeTag}>{member.manage ? 'Manager' : 'Can use'}</span>
                : person.canEnableView ? <span className={styles.employeeTag}>View required</span>
                : person.blockedReason && <span className={styles.employeeTag}>Restricted</span>}
            </button>
          </li>;
        })}
      </ul>}
    </section>

    <section className={styles.groupMembers} aria-label="Group members">
      <h3>Group members{members && ` (${members.length})`}</h3>
      {online && membersError && <p role="alert">{membersError}</p>}
      {online && members === null && !membersError && <p role="status">Loading group members…</p>}
      {members?.length === 0 && <p>No employees have individual access yet.</p>}
      {members?.map(member => <div className={styles.memberRow} key={member.id}>
        <div><strong>{member.name}</strong>{member.code && <small>{member.code}</small>}
          <small>{member.manage ? 'Manager' : 'Can use'}</small>
        </div>
        <div className={styles.inline}>
          <button type="button" disabled={blocked} onClick={() => selectEmployee(member)}>Edit access</button>
          <button type="button" disabled={blocked} onClick={() => removeAccess(member)}>Remove</button>
        </div>
      </div>)}
    </section>

    <section className={styles.accessFooter} aria-label="Save group access">
      {selection && <div className={styles.accessSelection}>
        <div><strong>{selection.name}</strong>{selection.code && <small>{selection.code}</small>}</div>
        <button type="button" disabled={saving} onClick={() => { setSelection(null); setFeedback(''); }}>Clear selection</button>
      </div>}
      {selection && <fieldset className={styles.accessRoles} disabled={blocked}>
        <legend>Access level</legend>
        <label><input type="radio" name="contact-group-role" checked={!manage} onChange={() => setManage(false)} /> Can use</label>
        <label><input type="radio" name="contact-group-role" checked={manage} onChange={() => setManage(true)} /> Manager</label>
      </fieldset>}
      {selection?.blockedReason && <p>{selection.blockedReason}</p>}
      {selection?.canEnableView && <div className={styles.permissionPrompt}>
        {confirmView ? <>
          <p>This enables the Contact List module for {selection.name}. Save access separately to assign the group role.</p>
          <div className={styles.inline}>
            <button type="button" disabled={blocked} onClick={() => updateAccess('enable_contacts_view')}>Confirm View permission</button>
            <button type="button" disabled={saving} onClick={() => setConfirmView(false)}>Cancel</button>
          </div>
        </> : <button type="button" disabled={blocked} onClick={() => setConfirmView(true)}>Enable Contact List View</button>}
      </div>}
      {feedback && <p role="status">{feedback}</p>}
      <button className={styles.primary} type="button" disabled={blocked || !selection || Boolean(selection.blockedReason) || members === null}
        onClick={() => updateAccess('set_access')}>Save access</button>
    </section>
  </div>;
}

function LinkForm({ groups, contact, saving, submit }) {
  const [destination, setDestination] = useState('');
  return <form className={styles.form} onSubmit={event => {
    event.preventDefault();
    void submit('link_contact', { id: contact.id, groupId: destination });
  }}>
    <label>Group Name<select required value={destination} onChange={event => setDestination(event.target.value)}>
      <option value="">Choose group</option>
      {groups.filter(item => !item.archived && !contact.groups.some(value => value.id === item.id))
        .map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    <div className={styles.wide}><button className={styles.primary} disabled={saving || !destination}>Add to Group</button></div>
  </form>;
}

export default function CallContactsModule({ userId, tenantId, adminCompanyFilter = 'All' }) {
  const branch = adminCompanyFilter || 'All';
  const [source, setSource] = useState('private');
  const [groupChoice, setGroupChoice] = useState(null);
  const groupId = groupChoice?.branch === branch && groupChoice.source === source ? groupChoice.id : '';
  const [search, setSearch] = useState('');
  const [archived, setArchived] = useState(false);
  const [pageChoice, setPageChoice] = useState(null);
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const [filterSelection, setFilterSelection] = useState(null);
  const [filterMenu, setFilterMenu] = useState(null);
  const [filterIssue, setFilterIssue] = useState(null);
  const [dialBusy, setDialBusy] = useState(false);
  const [dialIssue, setDialIssue] = useState(null);
  const dialRequest = useRef(null);
  const focusFilterMenu = useCallback(node => { if (node) node.focus({ preventScroll: true }); }, []);
  const filterScope = JSON.stringify([userId, tenantId, source, branch]);
  useEffect(() => () => dialRequest.current?.abort(), [filterScope]);
  const selectedFilters = online && filterSelection?.scope === filterScope ? filterSelection.filters : null;
  const shownFilterMenu = online && filterMenu?.scope === filterScope ? filterMenu : null;
  const queryKey = JSON.stringify([source, branch, groupId, search, archived, ...(selectedFilters ? [selectedFilters] : [])]);
  const page = pageChoice?.key === queryKey ? pageChoice.page : 1;
  const [size, setSize] = useState(25);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState(null);
  const [offlineKey, setOfflineKey] = useState(null);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState('');
  const [duplicate, setDuplicate] = useState(null);
  const [panel, setPanel] = useState(null);
  const [notice, setNotice] = useState('');
  const [saving, setSaving] = useState(false);
  const requestLock = useRef(false);
  const panelLock = useRef(0);
  const cookieScope = { userId, tenantId, branch };
  const pending = useRef(null);
  const readKey = JSON.stringify([userId, tenantId, queryKey, page, size]);
  const [quick, setQuick] = useState(() => tenantId ? getFastContactsPage(readKey) : null);
  const [quickKey, setQuickKey] = useState(readKey);
  const current = result?.key === readKey ? result.data : null;
  const currentError = error?.key === readKey ? error.message : '';
  const directory = current || (source === 'private' && quickKey === readKey && !currentError ? quick : null) || empty;
  const group = directory.groups.find(item => item.id === groupId && !item.archived);
  const admin = directory.permissions.is_manager === true;
  const canManageGroup = source === 'shared' ? group?.canManage === true : directory.permissions.edit === true;
  const defaultBranch = isAll(branch) ? '' : directory.selectedBranchCode || directory.branches.find(item =>
    item.branch_code.toLowerCase() === branch.toLowerCase() ||
    item.branch_name.toLowerCase() === branch.toLowerCase() ||
    String(item.custom_code || '').toLowerCase() === branch.toLowerCase())?.branch_code ||
    (directory.branches.length === 1 ? directory.branches[0].branch_code : '');
  const partyView = source === 'party';
  const fieldsFor = key => partyView ? partyFilterGroups[key] : contactFilterGroups[key];
  const menuFields = !shownFilterMenu ? [] : shownFilterMenu.key === 'advanced'
    ? (partyView ? partyFilterFields : contactFilterFields) : fieldsFor(shownFilterMenu.key);
  const filterCount = Object.keys(selectedFilters?.rules || {}).length;

  const signalContactsChange = useCallback(() => {
    setVersion(value => value + 1);
  }, []);

  useEffect(() => {
    const goOnline = () => {
      setOnline(true);
      void syncPendingQueue(createClient(), null, { entityType: 'call_contacts' }).then(signalContactsChange).catch(signalContactsChange);
    };
    const goOffline = () => { setOnline(false); setResult(previous => source === 'private' ? previous : null); };
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('crm-call-contacts') : null;
    if (channel) channel.onmessage = signalContactsChange;
    window.addEventListener('crm_call_contacts_changed', signalContactsChange);
    window.addEventListener('crm_trigger_delta_sync', signalContactsChange);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    // Flush previously queued edits when a Contacts page reopens online.
    if (navigator.onLine) goOnline();
    return () => {
      channel?.close();
      window.removeEventListener('crm_call_contacts_changed', signalContactsChange);
      window.removeEventListener('crm_trigger_delta_sync', signalContactsChange);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [signalContactsChange, source]);

  useEffect(() => {
    if (source !== 'private' || !tenantId) return;
    let cancelled = false;
    void getContactsPage(readKey).then(snapshot => {
      if (!cancelled) { setQuickKey(readKey); setQuick(snapshot || getFastContactsPage(readKey)); }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [readKey, source, tenantId]);

  useEffect(() => {
    if (!online || !userId) return;
    const controller = new AbortController();
    const context = { userId, tenantId, branch };
    const timer = setTimeout(async () => {
      try {
        const params = { source, q: search.trim(), limit: String(Math.min(size, 1000)), page: String(page), archived: archived ? '1' : '0' };
        if (groupId) params.group = groupId;
        if (selectedFilters) params.mode = 'filter';
        const requestOptions = { signal: controller.signal, body: selectedFilters };
        const data = await request(context, params, requestOptions);
        if (size === 100000 && data.total > data.items.length) {
          for (let next = 2; data.items.length < data.total; next++) {
            const chunk = await request(context, { ...params, page: String(next) }, requestOptions);
            if (!chunk.items.length) break;
            data.items.push(...chunk.items);
          }
        }
        if (controller.signal.aborted) return;
        const lastPage = size === 100000 ? 1 : Math.max(1, Math.ceil(data.total / size));
        if (page > lastPage) {
          setPageChoice({ key: queryKey, page: lastPage });
          return;
        }
        setError(null);
        setResult({ key: readKey, data });
        if (data.queueKey && data.tenantId) setOfflineKey({ userId, tenantId, key: data.queueKey, workspace: data.tenantId });
        if (source === 'private' && tenantId && !selectedFilters && !archived && !search.trim() && data.items.length <= 1000) {
          void cacheContactsPage(readKey, data).catch(() => {});
        }
      } catch (err) {
        if (!controller.signal.aborted) { setError({ key: readKey, message: err.message }); setResult(null); }
      }
    }, search ? 240 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [userId, tenantId, branch, source, groupId, search, archived, page, size, version, readKey, queryKey, online, selectedFilters]);

  useEffect(() => {
    if (!online || !current) return;
    const controller = new AbortController();
    const refresh = async () => {
      if (controller.signal.aborted || document.visibilityState === 'hidden') return;
      if (source === 'party') { setVersion(value => value + 1); return; }
      try {
        const data = await request({ userId, tenantId, branch }, { mode: 'delta', source, after: current.cursor || '0' }, { signal: controller.signal });
        if (!controller.signal.aborted && data.changed) {
          if (source === 'shared') setResult(null);
          setVersion(value => value + 1);
        }
      } catch (err) {
        if (!controller.signal.aborted && [401, 403].includes(err.status)) {
          setResult(null);
          setError({ key: readKey, message: err.message });
          setPanel(null);
        }
      }
    };
    const interval = setInterval(refresh, 20000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(interval); window.removeEventListener('focus', refresh); controller.abort(); };
  }, [online, current, userId, tenantId, branch, source, readKey]);

  const close = () => { panelLock.current++; pending.current?.abort(); setPanel(null); setActionError(''); setDuplicate(null); };
  const openContact = async entry => {
    const id = ++panelLock.current;
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setActionError('');
    setDuplicate(null);
    setPanel({ type: 'contact-loading', branch, source });
    const params = { mode: entry ? 'detail' : 'fields', source };
    if (entry) params.id = entry.id;
    if (source === 'shared') params.group = entry?.groupId || groupId;
    try {
      const data = await request(cookieScope, params, { signal: controller.signal });
      if (id === panelLock.current) setPanel({ type: 'contact', branch, source, contact: data.contact,
        groupId: params.group, fields: data.fields || [], defaultBranch });
    } catch (err) {
      if (id !== panelLock.current) return;
      if (!entry && !navigator.onLine && source === 'private') {
        setPanel({ type: 'contact', branch, source, fields: [], defaultBranch });
      } else {
        setPanel(null);
        setNotice(!navigator.onLine ? 'Open saved contact details while online to edit them.' : err.message);
      }
    }
  };

  const openPanel = (type, data = {}) => {
    pending.current?.abort();
    panelLock.current++;
    setActionError('');
    setPanel({ type, branch, source, ...data });
  };
  const pickGroup = id => { setGroupChoice({ id, branch, source }); setPageChoice(null); };
  const dialContact = async (row, slot) => {
    if (!online || archived || dialRequest.current) return;
    setDialIssue(null);
    if (typeof window.__crm_direct_call !== 'function') {
      setDialIssue({ scope: filterScope, message: 'Softphone is unavailable. Check your calling access.' });
      return;
    }
    const controller = new AbortController();
    dialRequest.current = controller;
    setDialBusy(true);
    try {
      const selection = await request(cookieScope, { mode: 'outbound-contact', source }, {
        body: { id: row.id, group: row.groupId || null, code: row.code || null, slot }, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (typeof window.__crm_direct_call !== 'function') throw new Error('Softphone is unavailable. Check your calling access.');
      window.dispatchEvent(new CustomEvent('crm:make-call', {
        detail: { ...selection, viewer: userId, tenantId, branch, startImmediately: true },
      }));
    } catch (err) {
      if (!controller.signal.aborted) setDialIssue({ scope: filterScope, message: err.message });
    } finally {
      if (dialRequest.current === controller) {
        dialRequest.current = null;
        setDialBusy(false);
      }
    }
  };
  const openFilters = (event, key) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setFilterIssue(null);
    setFilterMenu({ scope: filterScope, key, left: rect.left, top: rect.bottom + 6, trigger: event.currentTarget });
  };
  const clearFilters = () => {
    setFilterSelection(null);
    setFilterIssue(null);
    setPageChoice(null);
  };
  const applyFilters = (draft, match) => {
    const rules = { ...selectedFilters?.rules };
    for (const [key] of menuFields) delete rules[key];
    Object.assign(rules, draft);
    if (Object.entries(rules).some(([key, rule]) => phoneFilterFields.has(key) && !/^\d{4}$/.test(rule.value))) {
      setFilterIssue({ scope: filterScope, message: 'Enter the last 4 digits for a number filter.' });
      return;
    }
    setFilterIssue(null);
    setFilterSelection(Object.keys(rules).length ? { scope: filterScope, filters: { rules, match } } : null);
    setPageChoice(null);
  };
  const shownPanel = panel?.branch === branch && panel?.source === source ? panel : null;

  const submit = async (action, data, dismiss = true) => {
    if (requestLock.current) return;
    const addingSharedContact = source === 'shared' && action === 'save_contact' && !data.id;
    const managingAccess = ['set_access', 'revoke_access', 'enable_contacts_view'].includes(action);
    if (addingSharedContact && (!normalizeIndianPhoneNumber(data.mobile) ||
      (data.alternate?.trim() && !normalizeIndianPhoneNumber(data.alternate)))) {
      setActionError('Enter a valid Indian mobile number and, if provided, a valid alternate number.');
      setDuplicate(null);
      return;
    }
    requestLock.current = true;
    setSaving(true);
    setActionError('');
    setDuplicate(null);
    const change = { requestId: crypto.randomUUID(), action,
      data: { scope: source, groupId: shownPanel?.groupId || shownPanel?.group?.id || group?.id, ...data } };
    const availableKey = offlineKey?.userId === userId && offlineKey.tenantId === tenantId ? offlineKey : null;
    const scope = { ...cookieScope, tenantId: directory.tenantId || availableKey?.workspace || tenantId };
    const saveOffline = async () => {
      const sealed = await sealContactsDraft(scope, directory.queueKey || availableKey?.key, change);
      const queued = await enqueueOfflineAction(action, 'call_contacts', { scope, sealed });
      if (!queued) throw new Error('Could not save this change offline. Keep the form open and try again.');
      setNotice('Saved on this device. It will sync when you reconnect.');
    };
    let result = null;
    try {
      if (!navigator.onLine) {
        if (managingAccess) throw new Error('Reconnect to manage group access.');
        await saveOffline();
      } else {
        try {
          const saveOnline = () => request(scope, {}, { body: change, signal: AbortSignal.timeout(15000) });
          result = await saveOnline().catch(async error => {
            if ((!addingSharedContact && !managingAccess) || !(error instanceof ContactRequestError) || error.status !== 401) throw error;
            const verification = await createClient().auth.getUser().catch(() => null);
            const verifiedUser = verification?.data?.user;
            if (verification?.error || !verifiedUser || verifiedUser.id !== scope.userId) throw error;
            return saveOnline();
          });
          setNotice(result.warning || 'Saved.');
          signalContactsChange();
          if (typeof BroadcastChannel === 'function') {
            const channel = new BroadcastChannel('crm-call-contacts');
            channel.postMessage('changed');
            channel.close();
          }
        } catch (err) {
          if (err instanceof ContactRequestError || managingAccess) throw err;
          await saveOffline();
        }
      }
      if (dismiss) close();
      return result;
    } catch (err) {
      setActionError(err.message);
      setDuplicate(err.existing || null);
      if (!shownPanel) setNotice(err.message);
    } finally {
      requestLock.current = false;
      setSaving(false);
    }
  };

  const [history, setHistory] = useState(null);
  const loadHistory = async (nextPage = 1) => {
    const id = ++panelLock.current;
    setHistory(null);
    setActionError('');
    setPanel({ type: 'history', branch, source });
    try {
      const data = await request(cookieScope, { mode: 'history', source: 'shared', page: String(nextPage), limit: '20' });
      if (id === panelLock.current) setHistory({ ...data, page: nextPage });
    } catch (err) { if (id === panelLock.current) setActionError(err.message); }
  };

  const canAddContact = source === 'private' ? directory.permissions.add : source === 'shared' && canManageGroup;
  const rows = !online && source !== 'private' ? [] : directory.items;
  const actionsFor = item => {
    const canEdit = source === 'private' ? directory.permissions.edit : source === 'shared' && item.canManage;
    const canArchive = source === 'private' ? directory.permissions.delete : source === 'shared' && admin;
    return {
      edit: canEdit && !item.archived,
      link: source === 'shared' && admin && !item.archived && directory.groups.length > 1,
      unlink: canEdit && !item.archived && (item.groupId || (source === 'private' && groupId)),
      archive: canArchive && (source === 'private' || item.groups.length <= 1),
    };
  };
  const actionCount = partyView ? 0 : rows.reduce((count, item) =>
    Math.max(count, Object.values(actionsFor(item)).filter(Boolean).length), 0);
  const columns = partyView ? partyColumns : contactColumns.filter(([key]) => key !== 'actions' || actionCount > 0);
  const contactMinimums = { ...minWidths, actions: Math.max(minWidths.actions, 32 * actionCount + 18) };
  const contactResize = useTableColumnResize('crm-call-contacts-widths', widths, contactMinimums);
  const partyResize = useTableColumnResize('crm-call-party-directory-widths', partyWidths, partyMinWidths);
  const resize = partyView ? partyResize : contactResize;
  const minimums = partyView ? partyMinWidths : contactMinimums;
  // Count only visible columns. The final data column absorbs spare space after a resize.
  const columnWidth = key => Math.max(minimums[key], Number(resize.colWidths[key]) || 0);
  const totalTableMinWidth = columns.reduce((sum, [key]) => sum + columnWidth(key), 0);
  const loading = !current && !rows.length && !currentError && online;
  const historyButton = source === 'shared' && admin && <button type="button" className="max-md:flex-none! max-md:shrink-0! max-md:whitespace-nowrap max-md:px-2.5!" onClick={() => loadHistory()}>
    <History size={15} aria-hidden="true" />Change History
  </button>;
  return <section className={styles.module} aria-label="Contact List">
    <header className={styles.header}>
      <div className={`${styles.sourceButtons} max-md:flex-nowrap! max-md:overflow-x-auto max-md:whitespace-nowrap no-scrollbar max-md:w-full`} role="group" aria-label="Contact source">
        {sources.map(([key, label, Icon]) => <button key={key} type="button" aria-pressed={source === key}
          className="max-md:flex-none! max-md:shrink-0! max-md:whitespace-nowrap max-md:px-2.5!"
          onClick={() => {
            close(); clearFilters(); setFilterMenu(null); setSource(key); setArchived(false); setSearch(''); setGroupChoice(null);
          }}><Icon size={15} aria-hidden="true" />{label}</button>)}
      </div>
      <div className={`${styles.createActions} max-md:flex-nowrap! max-md:overflow-x-auto max-md:whitespace-nowrap no-scrollbar max-md:w-full`}>
        {!group && historyButton}
        {((source === 'private' && directory.permissions.add) || (source === 'shared' && admin)) &&
          <button type="button" className="max-md:flex-none! max-md:shrink-0! max-md:whitespace-nowrap max-md:px-2.5!" onClick={() => openPanel('group')}><FolderPlus size={15} aria-hidden="true" />New Group</button>}
        {((source === 'private' && directory.permissions.add) || (source === 'shared' && admin && group)) &&
          <button type="button" className="max-md:flex-none! max-md:shrink-0! max-md:whitespace-nowrap max-md:px-2.5!" onClick={() => openPanel('field')}><ListPlus size={15} aria-hidden="true" />Add Custom Field</button>}
        {source !== 'party' && canAddContact && !archived && <button className={`${styles.primary} max-md:flex-none! max-md:shrink-0! max-md:whitespace-nowrap max-md:px-2.5!`} type="button" onClick={() => openContact()}>
          <Plus size={15} aria-hidden="true" />Add Contact
        </button>}
      </div>
    </header>
    <div className={styles.toolbar}>
      <label className={styles.listSearch}><Search size={16} aria-hidden="true" /><input aria-label={partyView ? 'Search assigned parties' : 'Search contacts'} type="search"
        placeholder={partyView ? 'Search by party code or firm name' : 'Search by name, department or group'}
        value={search} maxLength={80} onChange={event => { setSearch(event.target.value); setPageChoice(null); }} /></label>
      {source !== 'party' && <select className={`${styles.groupSelect} max-sm:w-full! max-sm:flex-none! min-w-0`} aria-label="Filter by group" value={groupId}
        onChange={event => { close(); pickGroup(event.target.value); }}>
        <option value="">All groups</option>
        {directory.groups.filter(item => !item.archived).map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
      </select>}
      <button type="button" className="max-md:shrink-0 whitespace-nowrap" disabled={!online} aria-expanded={shownFilterMenu?.key === 'advanced'}
        data-active={filterCount > 0} onClick={event => openFilters(event, 'advanced')}>
        <SlidersHorizontal size={15} aria-hidden="true" />Filters{filterCount ? ` (${filterCount})` : ''}</button>
      {filterCount > 0 && <button type="button" className="max-md:shrink-0" onClick={clearFilters} title="Clear filters" aria-label="Clear filters"><X size={15} /></button>}
      {source !== 'party' && (source === 'private' || admin) && <button type="button" className="max-md:shrink-0 whitespace-nowrap" aria-pressed={archived}
        onClick={() => { close(); setArchived(value => !value); setPageChoice(null); }}><Archive size={15} aria-hidden="true" />{archived ? 'Show Active' : 'View Archive'}</button>}
    </div>
    {shownFilterMenu && <div className={styles.filterMenu} ref={focusFilterMenu} tabIndex={-1}
      style={{ '--filter-left': `${shownFilterMenu.left}px`, '--filter-top': `${shownFilterMenu.top}px` }}
      onKeyDown={event => {
        if (event.key === 'Escape') { setFilterMenu(null); shownFilterMenu.trigger.focus(); }
      }}>
      <MultiColumnFilterModal key={shownFilterMenu.key} isOpen
        onClose={() => setFilterMenu(null)}
        columns={menuFields.map(([key, label]) => ({ key, label: phoneFilterFields.has(key) ? `${label} (last 4 digits)` : label }))}
        filterRules={Object.fromEntries(menuFields.filter(([key]) => selectedFilters?.rules[key])
          .map(([key]) => [key, selectedFilters.rules[key]]))}
        conditionType={selectedFilters?.match || 'AND'}
        onApply={applyFilters} onResetAll={() => applyFilters({}, selectedFilters?.match || 'AND')} />
    </div>}
    {filterIssue?.scope === filterScope && <p className={styles.message} role="alert">{filterIssue.message}</p>}
    {dialIssue?.scope === filterScope && <p className={styles.message} role="alert">{dialIssue.message}</p>}
    <div className={`${styles.groupActions} max-md:flex-nowrap! max-md:overflow-x-auto max-md:whitespace-nowrap no-scrollbar`}>
      {group && canManageGroup && <button type="button" className="max-md:shrink-0 whitespace-nowrap" onClick={() => openPanel('group', { group })}>Edit Group</button>}
      {group && source === 'shared' && admin && <button type="button" className="max-md:shrink-0 whitespace-nowrap" onClick={() => openPanel('share', { group })}>Manage Access</button>}
      {group && ((source === 'shared' && admin) || (source === 'private' && directory.permissions.delete)) &&
        <button type="button" className="max-md:shrink-0 whitespace-nowrap" onClick={() => openPanel('confirm', { label: group.name, action: 'archive_group', values: { groupId: group.id, revision: group.revision } })}>Archive Group</button>}
      {group && historyButton}
    </div>
    {archived && directory.groups.filter(item => item.archived).map(item => <div className={styles.message} key={item.id}>
      <span>{item.name} · Archived group</span>
      {(admin || directory.permissions.delete) && <button type="button" disabled={saving} onClick={() => submit('restore_group', { groupId: item.id, revision: item.revision })}>Restore Group</button>}
    </div>)}
    {notice && <p role="status" className={styles.message}>{notice} <button aria-label="Dismiss message" type="button" onClick={() => setNotice('')}><X size={14} /></button></p>}
    {currentError && <p role="alert" className={styles.message}>{currentError}
      <button type="button" onClick={signalContactsChange}>Retry</button></p>}
    {!online && <p className={styles.message} role="status">Offline. {source === 'private' ? 'Showing locally saved contact summaries.' : 'Group and party access will refresh when you reconnect.'}</p>}
    <div className={styles.tableScroll}>
      <MobileTableView id="CallCenter/CallContacts-1" hideToggle={false}>
      <table className={styles.table} data-column-resize-managed="true" aria-busy={loading}
        style={{ tableLayout: 'fixed', width: '100%', minWidth: totalTableMinWidth, borderCollapse: 'collapse' }}>
        <thead><tr>{columns.map(([key, label], index) => {
          const last = index === columns.length - 1;
          return <th key={key} scope="col" style={{ minWidth: minimums[key], width: last ? undefined : columnWidth(key) }}>
            <div className={styles.columnHeading}>{label}{key !== 'actions' && <button type="button"
              aria-label={`Filter ${label}`} aria-expanded={shownFilterMenu?.key === key}
              title={key === 'department' ? 'Filter department or designation' : `Filter ${label}`}
              data-active={fieldsFor(key).some(([field]) => selectedFilters?.rules[field])}
              disabled={!online} onClick={event => openFilters(event, key)}><Filter size={14} aria-hidden="true" /></button>}</div>
            {!last && <ColumnResizer colKey={key} isResizing={resize.resizingCol === key}
              onResizeStart={resize.handleResizeStart} onReset={resize.resetColWidth} />}
          </th>;
        })}</tr></thead>
        <tbody>
          {partyView ? rows.map(item => <tr key={item.id}>
            <td>{item.code || '—'}</td>
            <td><strong>{item.name}</strong>
              {partyBusinessColumns.map(([key, label]) => item.businessNumbers?.[key] &&
                <ContactNumber key={key} label={label} number={item.businessNumbers[key]} disabled={!online || dialBusy}
                  onDial={item.dialableSlots?.includes(key) ? () => dialContact(item, key) : null} />)}</td>
            <td><PartyPerson label="CP1" name={item.cp1Name} numbers={item.cp1Numbers} dialableSlots={item.dialableSlots}
              disabled={!online || dialBusy} onDial={slot => dialContact(item, slot)} />
              <PartyPerson label="CP2" name={item.cp2Name} numbers={item.cp2Numbers} dialableSlots={item.dialableSlots}
                disabled={!online || dialBusy} onDial={slot => dialContact(item, slot)} />
              {!item.cp1Name && !item.cp2Name && !item.cp1Numbers?.length && !item.cp2Numbers?.length && '—'}</td>
            <td><strong>{item.partyHub || '—'}</strong>{item.billingRoute && <small>{item.billingRoute}</small>}
              <small>{item.branchLabel}</small><small>{item.status}</small></td>
            <td><strong>{item.state || '—'}</strong>{item.district && <small>{item.district}</small>}</td>
            <td>{item.marketCoverageAreas?.length ? <div className={styles.chips}>
              {item.marketCoverageAreas.map(area => <span className={styles.coverageChip} key={area}>{area}</span>)}
            </div> : '—'}</td>
          </tr>) : rows.map(item => {
            const actions = actionsFor(item);
            const groupNames = item.groupName || item.groups.map(itemGroup => itemGroup.name).join(', ');
            const archiveLabel = item.archived ? 'Restore' : 'Archive';
            return <tr key={`${item.id}:${item.groupId || ''}`}>
              <td><div className={styles.person}>
                <span aria-hidden="true" className={styles.initials}>{item.name?.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}</span>
                <div><strong>{item.name}</strong>{item.code && <small>{item.code}</small>}</div>
              </div></td>
              <td>{item.numbers.map(number => {
                const props = {
                  number: number.label, label: number.slot === 'alternate' ? 'Alternate' : '',
                  disabled: !online || dialBusy, onDial: item.archived ? null : () => dialContact(item, number.slot),
                };
                return source === 'private' ? <PrivateContactNumber
                  key={JSON.stringify([readKey, version, online, item.revision, number.slot, number.label])}
                  {...props} scope={cookieScope} contactId={item.id} groupId={groupId} slot={number.slot}
                  archived={item.archived} online={online} /> : <ContactNumber key={number.slot} {...props} />;
              })}</td>
              {actionCount > 0 && <td><div className={styles.rowActions}>
                {actions.edit && <button type="button" title="Edit contact" aria-label={`Edit ${item.name}`}
                  onClick={() => openContact(item)}><Pencil size={14} aria-hidden="true" /></button>}
                {actions.link && <button type="button" title="Add to group" aria-label={`Add ${item.name} to group`}
                  onClick={() => openPanel('link', { contact: item })}><FolderInput size={15} aria-hidden="true" /></button>}
                {actions.unlink && <button type="button" title="Remove from group" aria-label={`Remove ${item.name} from group`}
                  onClick={() => openPanel('confirm', { label: item.name, action: 'unlink_contact',
                    values: { id: item.id, revision: item.revision, groupId: item.groupId || groupId } })}>
                  <FolderMinus size={15} aria-hidden="true" /></button>}
                {actions.archive && <button type="button" title={`${archiveLabel} contact`} aria-label={`${archiveLabel} ${item.name}`}
                  onClick={() => openPanel('confirm', { label: item.name,
                    action: item.archived ? 'restore_contact' : 'archive_contact',
                    values: { id: item.id, revision: item.revision, groupId: item.groupId } })}>
                  {item.archived ? <ArchiveRestore size={15} aria-hidden="true" /> : <Archive size={15} aria-hidden="true" />}</button>}
              </div></td>}
              <td>{item.department || (!item.designation && '—')}{item.designation && <small>{item.designation}</small>}</td>
              <td>{groupNames || '—'}</td>
              <td>{item.branchLabel || '—'}</td>
            </tr>;
          })}
          {!rows.length && !currentError && (online || source === 'private') && <tr><td className={styles.empty} colSpan={columns.length}>
            <span role="status">{loading ? 'Loading contacts…' : filterCount ? 'No matches for these filters.' : partyView ? (search.trim() ? 'No matching assigned parties.' : admin
              ? 'No confirmed active parties for this branch filter.' : 'No confirmed active parties assigned to you.')
              : archived ? 'No archived contacts found.' : 'No contacts found.'}</span>
          </td></tr>}
        </tbody>
      </table>
      </MobileTableView>
    </div>
    <StandardTablePagination className={styles.pagination} currentPage={page} pageSize={size} totalRecords={directory.total}
      onPageChange={next => setPageChoice({ key: queryKey, page: next })}
      onPageSizeChange={next => { setSize(next); setPageChoice(null); }} />
    {shownPanel && <div className={styles.backdrop} onKeyDown={event => {
      if (event.key === 'Escape' && !saving) close();
    }}>
      <section role="dialog" aria-modal="true" aria-label="Contact settings" className={styles.dialog}>
        <header className={styles.split}><h2>{({ contact: shownPanel.contact ? 'Edit Contact' : 'Add Contact',
          'contact-loading': 'Contact Details', group: shownPanel.group ? 'Edit Group' : 'New Group',
          field: 'Add Custom Field', share: 'Manage Group Access', link: 'Add to Group',
          history: 'Shared Change History', confirm: actionLabels[shownPanel.action] })[shownPanel.type]}</h2>
          <button type="button" aria-label="Close contact dialog" disabled={saving} onClick={close}><X size={17} /></button>
        </header>
        {actionError && <p className={styles.message} role="alert">{actionError}</p>}
        {duplicate && <div className={styles.split}>
          <span>{duplicate.name} · {duplicate.numbers[0]?.label}</span>
          <button type="button" onClick={() => openContact(duplicate)}>Open existing contact</button>
        </div>}
        {shownPanel.type === 'contact-loading' && <p role="status">Loading contact details…</p>}
        {shownPanel.type === 'contact' && <ContactForm panel={shownPanel} directory={directory}
          group={directory.groups.find(item => item.id === shownPanel.groupId) || group} source={source} saving={saving} submit={submit} />}
        {shownPanel.type === 'group' && <GroupForm entry={shownPanel.group} directory={directory}
          source={source} saving={saving} submit={submit} defaultBranch={defaultBranch} />}
        {shownPanel.type === 'field' && <CustomFieldForm saving={saving} submit={submit} />}
        {shownPanel.type === 'share' && <SharePanel key={JSON.stringify([userId, tenantId, branch, shownPanel.group.id])}
          group={shownPanel.group} scope={cookieScope} revision={version} saving={saving} online={online} submit={submit} />}
        {shownPanel.type === 'link' && <LinkForm groups={directory.groups} contact={shownPanel.contact} saving={saving} submit={submit} />}
        {shownPanel.type === 'confirm' && <div className={styles.stack}><p>{shownPanel.label}</p>
          <button type="button" className={styles.primary} disabled={saving}
            onClick={() => submit(shownPanel.action, shownPanel.values)}>Confirm</button>
        </div>}
        {shownPanel.type === 'history' && <div className={styles.stack}>
          {history?.items.map(item => <div className={styles.split} key={item.event_id}>
            <span><strong>{actionLabels[item.action] || 'Updated'}</strong> · {item.entity_label} · {item.actor_label}</span>
            <time>{new Date(item.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</time>
          </div>)}
          {history && !history.items.length && <span>No shared changes yet.</span>}
          {history && <div className={styles.inline}>
            <button type="button" disabled={history.page <= 1} onClick={() => loadHistory(history.page - 1)}>Previous</button>
            <button type="button" disabled={history.total <= history.page * 20} onClick={() => loadHistory(history.page + 1)}>Next</button>
          </div>}
        </div>}
      </section>
    </div>}
  </section>;
}
