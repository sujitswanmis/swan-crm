'use client';

import MobileTableView from '@/components/common/MobileTableView';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { usePathname } from 'next/navigation';
import RegistrationHistoryTable from '@/components/Registration/RegistrationHistoryTable';
import useTableColumnResize, { ColumnResizer } from '@/utils/tableColumnResize';
import { getSubItemPermissions, checkIsAdminRole, checkIsMasterAdmin } from '@/utils/permissionUtils';
import { REGISTRATION_TABS, registrationView, registrationStatus, getRegistrationSnapshot, readRegistrationCache, saveRegistrationCache, mergeRegistrationRows, notifyRegistrationChanged } from '@/utils/clientRegistrationLifecycle';
import { createClient } from '@/utils/supabase/client';
import { ChevronDown, ChevronUp, Save, Briefcase, MapPin, User, FileText, CheckCircle2, Upload, Download, X, AlertTriangle, AlertCircle, Search, ChevronLeft, ChevronRight, Filter, UserPlus, Edit3, Trash2, Clock, History } from 'lucide-react';
import Papa from 'papaparse';
import { getTeamMembers } from '@/app/actions/team';
import { notifyAssignedLead } from '@/app/actions/userAlerts';
import { logAuditAction } from '@/app/actions/audit';
import { recordImportBatch, getImportBatches } from '@/app/actions/dataImport';
import BulkUploadHistoryView, { getBulkUploadSnapshot, mergeAndSaveBulkUploadCache } from '@/components/Registration/BulkUploadHistoryView';
import { getStatesCentral, getDistrictsCentral, getLocationMasterHierarchyCentral } from '@/app/actions/centralLocationMaster';
import { INDIAN_STATES, INDIAN_DISTRICTS_MAP, getDistrictsForState } from '@/constants/indianLocations';
import { normalizeLeadRecord, normalizeEmployeeName, normalizePhoneTo10, resolveTeamMemberId, calculateLeadSimilarityScore, cleanCorporateName } from '@/utils/dataSanitizer';
import { enqueueOfflineAction, canPerformOfflineAction, sanitizeLeadPayloadForDb, upsertLeadsLocally, deleteLeadLocally, showSyncToast } from '@/utils/offlineSync';
import { 
  saveClientRegistrationDraft, 
  getClientRegistrationDrafts, 
  deleteClientRegistrationDraft, 
  submitClientRegistrationAndSync 
} from '@/app/actions/clientRegistrationSync';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getUserBranchAccess, matchesCompanyToken } from '@/utils/branchAccess';
import UniversalBranchSelect from '@/components/common/UniversalBranchSelect';
import LocationNameSelect from '@/components/SalesTargets/LocationNameSelect';
import { getSalesTargetLocations } from '@/app/actions/salesTargetLocations';

const IMPORT_FIELDS = [
  { key: 'lead_date', label: 'Lead Date', standardHeaders: ['Lead Date', 'leaddate', 'date'] },
  { key: 'our_company', label: 'Our Company Name', standardHeaders: ['Our Company Name', 'Our Company', 'companyname'] },
  { key: 'source', label: 'Lead Source', standardHeaders: ['Lead Source', 'source'] },
  { key: 'source_name', label: 'Source Name', standardHeaders: ['Source Name', 'sourcename'] },
  { key: 'entry_by', label: 'Entry By', standardHeaders: ['Entry By', 'entryby', 'Lead Entry By'] },
  { key: 'assigned_to', label: 'Assigned To', standardHeaders: ['Assigned To', 'assignedto', 'assign_to', 'assigned_to', 'agent', 'assigned agent', 'assignee'] },
  { key: 'client_status', label: 'Client Status', standardHeaders: ['Client Status', 'clientstatus', 'client_status'] },
  { key: 'priority', label: 'Lead Priority Type', standardHeaders: ['Lead Priority Type', 'priority'] },
  { key: 'status', label: 'Lead Status', standardHeaders: ['Lead Status', 'leadstatus', 'lead_status', 'stage', 'lead stage', 'stage_name', 'status'] },
  { key: 'company', label: 'Business Name', standardHeaders: ['Business Name', 'BusinessName', 'company'] },
  { key: 'business_type', label: 'Business Type', standardHeaders: ['Business Type', 'businesstype'] },
  { key: 'business_gst', label: 'Business GST', standardHeaders: ['Business GST', 'gst', 'gstin', 'gst_no', 'gstno'] },
  { key: 'business_contact_1', label: 'Business Contact 1', standardHeaders: ['Business Contact 1', 'contact1', 'business_contact_1', 'company contact', 'business contact'] },
  { key: 'business_contact_2', label: 'Business Contact 2', standardHeaders: ['Business Contact 2', 'contact2'] },
  { key: 'business_alt_1', label: 'Business Alt 1', standardHeaders: ['Business Alt 1', 'alt1'] },
  { key: 'business_alt_2', label: 'Business Alt 2', standardHeaders: ['Business Alt 2', 'alt2'] },
  { key: 'business_email_1', label: 'Business Email 1', standardHeaders: ['Business Email 1', 'email1'] },
  { key: 'business_email_2', label: 'Business Email 2', standardHeaders: ['Business Email 2', 'email2'] },
  { key: 'business_alt_email_1', label: 'Business Alt Email 1', standardHeaders: ['Business Alt Email 1', 'altemail1'] },
  { key: 'business_alt_email_2', label: 'Business Alt Email 2', standardHeaders: ['Business Alt Email 2', 'altemail2'] },
  { key: 'name', label: 'CP1 Name', standardHeaders: ['CP1 Name', 'Name', 'cpname', 'cp1name', 'contact person'] },
  { key: 'phone', label: 'CP1 Mobile 1', standardHeaders: ['CP1 Mobile 1', 'Phone', 'Mobile', 'Mobile No', 'Mobile Number', 'Phone Number', 'Phone No', 'Contact', 'Contact No', 'Contact Number', 'cp1mobile1', 'cp1_mobile_1', 'cp1 mobile'] },
  { key: 'cp1_mobile_2', label: 'CP1 Mobile 2', standardHeaders: ['CP1 Mobile 2', 'cpmobile2'] },
  { key: 'cp1_alt_1', label: 'CP1 Alt 1', standardHeaders: ['CP1 Alt 1'] },
  { key: 'cp1_alt_2', label: 'CP1 Alt 2', standardHeaders: ['CP1 Alt 2'] },
  { key: 'email', label: 'CP1 Email 1', standardHeaders: ['CP1 Email 1', 'Email', 'cp1email1'] },
  { key: 'cp1_email_2', label: 'CP1 Email 2', standardHeaders: ['CP1 Email 2'] },
  { key: 'cp2_name', label: 'CP2 Name', standardHeaders: ['CP2 Name'] },
  { key: 'cp2_mobile_1', label: 'CP2 Mobile 1', standardHeaders: ['CP2 Mobile 1'] },
  { key: 'cp2_mobile_2', label: 'CP2 Mobile 2', standardHeaders: ['CP2 Mobile 2'] },
  { key: 'cp2_alt_1', label: 'CP2 Alt 1', standardHeaders: ['CP2 Alt 1'] },
  { key: 'cp2_alt_2', label: 'CP2 Alt 2', standardHeaders: ['CP2 Alt 2'] },
  { key: 'cp2_email_1', label: 'CP2 Email 1', standardHeaders: ['CP2 Email 1'] },
  { key: 'cp2_email_2', label: 'CP2 Email 2', standardHeaders: ['CP2 Email 2'] },
  { key: 'cp3_name', label: 'CP3 Name', standardHeaders: ['CP3 Name'] },
  { key: 'cp3_mobile_1', label: 'CP3 Mobile 1', standardHeaders: ['CP3 Mobile 1'] },
  { key: 'cp3_mobile_2', label: 'CP3 Mobile 2', standardHeaders: ['CP3 Mobile 2'] },
  { key: 'cp3_alt_1', label: 'CP3 Alt 1', standardHeaders: ['CP3 Alt 1'] },
  { key: 'cp3_alt_2', label: 'CP3 Alt 2', standardHeaders: ['CP3 Alt 2'] },
  { key: 'cp3_email_1', label: 'CP3 Email 1', standardHeaders: ['CP3 Email 1'] },
  { key: 'cp3_email_2', label: 'CP3 Email 2', standardHeaders: ['CP3 Email 2'] },
  { key: 'state_name', label: 'State', standardHeaders: ['State', 'statename'] },
  { key: 'district_name', label: 'District', standardHeaders: ['District', 'districtname'] },
  { key: 'pin_code', label: 'PIN Code', standardHeaders: ['PIN Code', 'pincode', 'zip', 'zipcode'] },
  { key: 'city_name', label: 'Location Name', standardHeaders: ['Location Name', 'Location', 'location_name', 'City Name', 'City', 'cityname', 'city_name'] },
  { key: 'tehsil_name', label: 'Tehsil', standardHeaders: ['Tehsil', 'tehsilname'] },
  { key: 'block_name', label: 'Block', standardHeaders: ['Block', 'blockname'] },
  { key: 'address', label: 'Full Address', standardHeaders: ['Full Address', 'Address', 'fulladdress'] },
  { key: 'requirement', label: 'Requirement', standardHeaders: ['Requirement'] },
  { key: 'investment', label: 'Investment', standardHeaders: ['Investment'] },
  { key: 'buying_timeline', label: 'Buying Timeline', standardHeaders: ['Buying Timeline', 'buying_timeline', 'timeline', 'buying timeline'] },
  { key: 'data_status', label: 'Data Status', standardHeaders: ['Data Status', 'datastatus', 'data_status', 'record status', 'record_status', 'type', 'data type', 'Data Status (Saved Drafts / Partial Confirmed / Verified Data)'] },
];

const ALL_CONTACT_FIELDS = [
  { key: 'phone', label: 'CP1 Mobile 1' },
  { key: 'cp1_mobile_2', label: 'CP1 Mobile 2' },
  { key: 'cp1_alt_1', label: 'CP1 Alternate 1' },
  { key: 'cp1_alt_2', label: 'CP1 Alternate 2' },
  { key: 'business_contact_1', label: 'Business Contact 1' },
  { key: 'business_contact_2', label: 'Business Contact 2' },
  { key: 'business_alt_1', label: 'Business Alternate 1' },
  { key: 'business_alt_2', label: 'Business Alternate 2' },
  { key: 'cp2_mobile_1', label: 'CP2 Mobile 1' },
  { key: 'cp2_mobile_2', label: 'CP2 Mobile 2' },
  { key: 'cp2_alt_1', label: 'CP2 Alternate 1' },
  { key: 'cp2_alt_2', label: 'CP2 Alternate 2' },
  { key: 'cp3_mobile_1', label: 'CP3 Mobile 1' },
  { key: 'cp3_mobile_2', label: 'CP3 Mobile 2' },
  { key: 'cp3_alt_1', label: 'CP3 Alternate 1' },
  { key: 'cp3_alt_2', label: 'CP3 Alternate 2' }
];
const ALL_CONTACT_KEYS = ALL_CONTACT_FIELDS.map(f => f.key);

const DEFAULT_CRM_STAGES = [
  { name: '01 - New Stage', enabled: true, is_closing: false, substages: ['New Lead', 'Assigned', 'Contact Pending'] },
  { name: '02 - Contact Stage', enabled: true, is_closing: false, substages: ['Contacted', 'Wrong Number', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '03 - Qualification Stage', enabled: true, is_closing: false, substages: ['Interested', 'Qualified', 'Unqualified', 'Need Identified', 'Budget Confirmed', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '04 - Follow Up Stage', enabled: true, is_closing: false, substages: ['Catalog Shared', 'Follow Up Required', 'Next Follow Up Set', 'Follow Up Done', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '05 - Sales Process Stage', enabled: true, is_closing: false, substages: ['Visit Require Sales Person', 'Before Visit Conference Call Pending', 'Before Visit Conference Call Done', 'Visit Confirmation Date', 'Task Assigned in TrackWick', 'Meeting Pending', 'Meeting Done', 'Negotiation Pending', 'Negotiation Done', 'Client Documentation Pending', 'Client Documentation Done', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '06 - Conversion Stage', enabled: true, is_closing: false, substages: ['Token Amount Pending', 'Token Amount Deposited', 'Client Details Pending', 'Client Details Received', 'Billing 1st Quotation Pending', 'Billing 1st Quotation Sent', 'Quotation Revision Required', 'Quotation Approved by Client', 'Billing 1st Advance Payment Pending', 'Billing 1st Advance Paid', 'Payment Verification Pending', 'Payment Verified', 'Order Confirmed', 'Stock Availability Check', 'Stock Not Available', 'Production Planning Required', 'Delivery Date Confirmed', 'Final Billing 1st Pending', 'Final Billing 1st Done', 'Ready for Dispatch', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '07 - Final Stage', enabled: true, is_closing: true, substages: ['Converted - Out for Delivery', 'Converted - Order Received', 'Converted - Final Feedback From Client', 'Won', 'Lost After Quotation', 'Lost Due to Price Issue', 'Lost Due to Payment Issue', 'Lost Due to Stock Issue', 'Hold - Client Side', 'Hold - Company Side', 'Duplicate Lead', 'Call not connected', 'No Response', 'ReSchedule'] },
  { name: '08 - Transfer to Party', enabled: true, is_closing: false, substages: ['Pending Confirmation', 'Transferred to Party Master', 'Won - Transferred'] }
];

const SAMPLE_DATA = [
  [
    '2026-06-27', 'SuPuja Creations', 'Google Ads', 'Search Campaign', 'admin', 'Nitya Verma', 'Hot', 'LP02: High Priority', '1;01>New Stage>New Lead',
    'Apex Retailers Ltd', 'Retailer', '07AAAAA1111A1Z1', '9876543210', '9876543211',
    '', '', 'info@apexretail.com', '', '', '',
    'Rahul Sharma', '9876543210', '', '', '', 'rahul@apexretail.com', '',
    'Amit Sharma', '9876543212', '', '', '', '', '',
    '', '', '', '', '', '', '',
    'Delhi', 'New Delhi', '110001', 'New Delhi', 'Chanakyapuri', 'Delhi', '12, Connaught Place, New Delhi',
    'Wants to source wholesale goods', '1 Lakh - 5 Lakh', 'Immediate', 'Saved Drafts'
  ],
  [
    '2026-06-26', 'SuPuja Creations', 'Organic', 'Google Search', 'admin', 'Sujit Kumar', 'Warm', 'LP03: Medium Priority', '3;01>Qualification Stage>Interested',
    'Global Distributors', 'Distributor', '09BBBBB2222B2Z2', '8765432109', '',
    '', '', 'purchase@globaldist.com', '', '', '',
    'Sanjay Verma', '8765432109', '', '', '', 'sanjay@globaldist.com', '',
    '', '', '', '', '', '', '',
    '', '', '', '', '', '', '',
    'Uttar Pradesh', 'Noida', '201301', 'Noida', 'Dadri', 'Noida', 'Sector 62, Noida, UP',
    'Requires bulk materials supply', '10 Lakh - 25 Lakh', 'Within 15 Days', 'Partial Confirmed'
  ],
  [
    '2026-06-25', 'SuPuja Creations', 'WhatsApp', 'Inbound Chat', 'user1', '', 'Active', 'LP04: Low Priority', '2;01>Contact Stage>Contacted',
    'Tech Solutions', 'Service Provider', '', '7654321098', '',
    '', '', 'contact@techsol.com', '', '', '',
    'Preeti Sen', '7654321098', '', '', '', 'preeti@techsol.com', '',
    '', '', '', '', '', '', '',
    '', '', '', '', '', '', '',
    'Haryana', 'Gurugram', '122018', 'Gurugram', 'Gurgaon', 'Gurugram', 'Sohna Road, Gurugram, HR',
    'Wants IT solutions', 'Below 1 Lakh', 'Immediate', 'Verified Data'
  ]
];

// Searchable Dropdown for Lead Entry By (Allows Top Manual Entry + Filtered Selection)
function SearchableEntryByDropdown({ value, onChange, teamMembers }) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState(value || '');
  const dropdownRef = useRef(null);

  useEffect(() => {
    setSearch(value || '');
  }, [value]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const activeTeamMembers = useMemo(() => {
    return (teamMembers || []).filter(m => {
      if (!m.emp_name) return false;
      const status = String(m.emp_status || m.status || 'Active').toLowerCase().trim();
      if (['inactive', 'terminated', 'resigned', 'trash', 'draft'].includes(status)) return false;
      if (m.is_approved === false) return false;
      if (m.role === 'customer') return false;
      return true;
    });
  }, [teamMembers]);

  const filteredMembers = useMemo(() => {
    let list = activeTeamMembers;
    if (search.trim()) {
      const term = search.toLowerCase();
      list = activeTeamMembers.filter(m => 
        (m.emp_name && m.emp_name.toLowerCase().includes(term)) ||
        (m.email && m.email.toLowerCase().includes(term)) ||
        (m.emp_department && m.emp_department.toLowerCase().includes(term))
      );
    }
    return [...list].sort((a, b) => {
      const nameA = (a.emp_name || a.email || '').toLowerCase();
      const nameB = (b.emp_name || b.email || '').toLowerCase();
      return nameA.localeCompare(nameB);
    });
  }, [search, activeTeamMembers]);

  return (
    <div ref={dropdownRef} style={{ position: 'relative', width: '100%' }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          type="text"
          autoComplete="off"
          value={search}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setSearch(e.target.value);
            onChange(e.target.value);
            setIsOpen(true);
          }}
          placeholder="Search or type entry by name..."
          style={{
            width: '100%',
            padding: '0.6rem 2.2rem 0.6rem 0.8rem',
            borderRadius: '6px',
            border: '1px solid var(--border-light)',
            fontSize: '0.9rem',
            outline: 'none',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)'
          }}
        />
        <ChevronDown 
          size={16} 
          onClick={() => setIsOpen(!isOpen)}
          style={{ 
            position: 'absolute', 
            right: '0.75rem', 
            color: 'var(--text-secondary)', 
            pointerEvents: 'auto',
            cursor: 'pointer' 
          }} 
        />
      </div>
      {isOpen && (
        <div style={{
          position: 'absolute',
          top: '105%',
          left: 0,
          minWidth: 'max(100%, 280px)',
          maxWidth: '360px',
          maxHeight: '230px',
          overflowY: 'auto',
          overflowX: 'hidden',
          background: 'var(--bg-surface, #ffffff)',
          border: '1px solid var(--border-light, #e2e8f0)',
          borderRadius: '8px',
          boxShadow: '0 10px 25px rgba(0,0,0,0.18)',
          zIndex: 9999
        }}>
          {search.trim() && (
            <div
              onClick={() => {
                onChange(search.trim());
                setIsOpen(false);
              }}
              style={{
                padding: '0.65rem 0.8rem',
                cursor: 'pointer',
                fontWeight: 600,
                color: '#2563eb',
                borderBottom: '1px solid var(--border-light, #e2e8f0)',
                background: '#eff6ff',
                fontSize: '0.88rem',
                wordBreak: 'break-word'
              }}
            >
              ➕ Manual Entry: "{search.trim()}"
            </div>
          )}

          {filteredMembers.length > 0 ? (
            filteredMembers.map((m) => (
              <div
                key={m.user_id || m.id || m.email}
                onClick={() => {
                  const val = m.emp_name || m.email;
                  setSearch(val);
                  onChange(val);
                  setIsOpen(false);
                }}
                style={{
                  padding: '0.6rem 0.88rem',
                  cursor: 'pointer',
                  fontSize: '0.88rem',
                  borderBottom: '1px solid rgba(0,0,0,0.04)',
                  color: 'var(--text-primary)',
                  wordBreak: 'break-word',
                  whiteSpace: 'normal'
                }}
                onMouseEnter={(e) => e.currentTarget.style.background = 'var(--bg-primary, #f8fafc)'}
                onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
              >
                <div style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--text-primary)' }}>{m.emp_name || m.email}</div>
                {m.emp_department && (
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>{m.emp_department}</div>
                )}
              </div>
            ))
          ) : (
            !search.trim() && (
              <div style={{ padding: '0.65rem 0.8rem', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                No team members found
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

// Searchable Dropdown for Assign To (Strict Registered Active Team Selection ONLY)
function SearchableAssignToDropdown({ value, onChange, teamMembers }) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  const activeMembers = useMemo(() => {
    const list = (teamMembers || []).filter(m => {
      if (!m.emp_name) return false;
      if (value && (m.user_id === value || m.id === value)) return true;
      const status = String(m.emp_status || m.status || 'Active').toLowerCase().trim();
      if (['inactive', 'terminated', 'resigned', 'trash', 'draft'].includes(status)) return false;
      if (m.is_approved === false) return false;
      if (m.role === 'customer') return false;
      return true;
    });
    return [...list].sort((a, b) => {
      const nameA = (a.emp_name || a.email || '').toLowerCase();
      const nameB = (b.emp_name || b.email || '').toLowerCase();
      return nameA.localeCompare(nameB);
    });
  }, [teamMembers, value]);

  const selectedMemberName = useMemo(() => {
    if (!value) return '';
    const found = activeMembers.find(m => (m.user_id === value || m.id === value));
    return found ? (found.emp_name + (found.emp_department ? ` (${found.emp_department})` : '')) : value;
  }, [value, activeMembers]);

  const [search, setSearch] = useState(selectedMemberName);

  useEffect(() => {
    setSearch(selectedMemberName);
  }, [selectedMemberName]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
        setSearch(selectedMemberName);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [selectedMemberName]);

  const filteredMembers = useMemo(() => {
    if (!search || search === selectedMemberName) return activeMembers;
    const term = search.toLowerCase();
    return activeMembers.filter(m =>
      (m.emp_name && m.emp_name.toLowerCase().includes(term)) ||
      (m.email && m.email.toLowerCase().includes(term)) ||
      (m.emp_department && m.emp_department.toLowerCase().includes(term))
    );
  }, [search, selectedMemberName, activeMembers]);

  return (
    <div ref={dropdownRef} style={{ position: 'relative', width: '100%' }}>
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
        <input
          type="text"
          autoComplete="off"
          value={search}
          onFocus={() => {
            setIsOpen(true);
            setSearch('');
          }}
          onChange={(e) => {
            setSearch(e.target.value);
            setIsOpen(true);
          }}
          placeholder="Search agent to assign..."
          style={{
            width: '100%',
            padding: '0.6rem 2.2rem 0.6rem 0.8rem',
            borderRadius: '6px',
            border: '1px solid var(--border-light)',
            fontSize: '0.9rem',
            outline: 'none',
            background: 'var(--bg-surface)',
            color: 'var(--text-primary)'
          }}
        />
        <ChevronDown 
          size={16} 
          onClick={() => setIsOpen(!isOpen)}
          style={{ 
            position: 'absolute', 
            right: '0.75rem', 
            color: 'var(--text-secondary)', 
            pointerEvents: 'auto',
            cursor: 'pointer' 
          }} 
        />
      </div>
      {isOpen && (
        <div style={{
          position: 'absolute',
          top: '105%',
          left: 0,
          minWidth: 'max(100%, 280px)',
          maxWidth: '360px',
          maxHeight: '230px',
          overflowY: 'auto',
          overflowX: 'hidden',
          background: 'var(--bg-surface, #ffffff)',
          border: '1px solid var(--border-light, #e2e8f0)',
          borderRadius: '8px',
          boxShadow: '0 10px 25px rgba(0,0,0,0.18)',
          zIndex: 9999
        }}>
          {/* Unassigned Option */}
          <div
            onClick={() => {
              onChange('');
              setSearch('');
              setIsOpen(false);
            }}
            style={{
              padding: '0.65rem 0.8rem',
              cursor: 'pointer',
              fontWeight: 500,
              color: '#64748b',
              borderBottom: '1px solid var(--border-light, #e2e8f0)',
              background: !value ? '#f1f5f9' : 'transparent',
              fontSize: '0.88rem'
            }}
          >
            ⚪ Open Lead (Unassigned)
          </div>

          {filteredMembers.length > 0 ? (
            filteredMembers.map((m) => {
              const memberId = m.user_id || m.id;
              const isSelected = value === memberId;
              return (
                <div
                  key={memberId}
                  onClick={() => {
                    onChange(memberId);
                    setIsOpen(false);
                  }}
                  style={{
                    padding: '0.6rem 0.88rem',
                    cursor: 'pointer',
                    fontSize: '0.88rem',
                    background: isSelected ? '#eef2ff' : 'transparent',
                    color: isSelected ? '#4338ca' : 'var(--text-primary)',
                    borderBottom: '1px solid rgba(0,0,0,0.04)',
                    wordBreak: 'break-word',
                    whiteSpace: 'normal'
                  }}
                  onMouseEnter={(e) => {
                    if (!isSelected) e.currentTarget.style.background = 'var(--bg-primary, #f8fafc)';
                  }}
                  onMouseLeave={(e) => {
                    if (!isSelected) e.currentTarget.style.background = 'transparent';
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: '0.88rem', color: isSelected ? '#4338ca' : 'var(--text-primary)' }}>
                    {m.emp_name} {m.emp_department ? `(${m.emp_department})` : ''}
                  </div>
                  {m.email && <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>{m.email}</div>}
                </div>
              );
            })
          ) : (
            <div style={{ padding: '0.65rem 0.8rem', fontSize: '0.85rem', color: '#ef4444' }}>
              No registered active team member found
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function ClientRegistration({ 
  onRegistrationSuccess, 
  initialData = null, 
  isEditMode = false, 
  onClose = null, 
  teamMembers: propTeamMembers = null, 
  userCompany = '',
  moduleAccess = null,
  userRole = '',
  userName = '',
  adminCompanyFilter = 'All',
  branchAccess = null,
  userId = ''
}) {
  const supabase = createClient();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [uploadModal, setUploadModal] = useState(null);
  const [availableBranches, setAvailableBranches] = useState([]);

  useEffect(() => {
    let isMounted = true;
    async function fetchBranches() {
      try {
        const res = await getTenantBranches(userCompany || 'New Swan Group');
        if (isMounted && res && res.success && Array.isArray(res.branches)) {
          setAvailableBranches(res.branches);
        }
      } catch (e) {
        console.warn('Error fetching tenant branches:', e);
      }
    }
    fetchBranches();
    return () => { isMounted = false; };
  }, [userCompany]);

  const canViewAllDrafts = useMemo(() => {
    if (userRole === 'admin' || userRole === 'master_admin') return true;
    if (moduleAccess?.can_view_all_drafts === true) return true;
    return false;
  }, [userRole, moduleAccess]);

  const [currentActor, setCurrentActor] = useState(userName || '');

  const SWAN_COMPANIES = ['nsmlr', 'nstlp', 'nstl', 'new swan group', 'swan agro', 'nse-1', 'nse-2', 'nse-6', 'nscpl', 'nsacpl'];
  const isSwanWorkspace = !userCompany || SWAN_COMPANIES.includes(String(userCompany).toLowerCase().trim());
  const effectiveBranchAccess = useMemo(() => (
    branchAccess || getUserBranchAccess({
      moduleAccess,
      userCompany,
      userBranchName: moduleAccess?.branch_name || '',
      userRole,
      isSwanWorkspace
    })
  ), [branchAccess, moduleAccess, userCompany, userRole, isSwanWorkspace]);
  const defaultWorkspaceCompany = (() => {
    if (isSwanWorkspace) {
      if (userCompany && userCompany.toUpperCase() === 'NSTLP') return 'NSTLP';
      return 'NSMLR';
    }
    return userCompany || 'SuPuja Creations';
  })();

  const [tenantStages, setTenantStages] = useState(DEFAULT_CRM_STAGES);

  const tenantLeadStatuses = useMemo(() => {
    const stages = Array.isArray(tenantStages) && tenantStages.length > 0 ? tenantStages : DEFAULT_CRM_STAGES;
    const list = [];
    stages.forEach((stageObj, i) => {
      if (stageObj && stageObj.enabled !== false && Array.isArray(stageObj.substages)) {
        const match = String(stageObj.name || '').match(/^(\d+)/);
        const stageNum = match ? parseInt(match[1], 10) : (i + 1);
        const cleanStageName = String(stageObj.name || '').replace(/^\d+\s*-\s*/, '').trim();
        stageObj.substages.forEach((sub, j) => {
          const subNum = String(j + 1).padStart(2, '0');
          const cleanSub = sub.includes('>') ? sub.split('>').pop().trim() : String(sub).trim();
          const prefix = `${stageNum};${subNum}>${cleanStageName}>`;
          const val = sub.startsWith(prefix) ? sub : `${prefix}${cleanSub}`;
          list.push(val);
        });
      }
    });
    return list.length > 0 ? list : [
      '1;01>New Stage>New Lead',
      '1;02>New Stage>Assigned',
      '2;01>Contact Stage>Contacted',
      '3;01>Qualification Stage>Interested'
    ];
  }, [tenantStages]);

  const getDynamicSampleData = () => {
    let comp1, comp2, comp3;
    if (isSwanWorkspace) {
      comp1 = (userCompany && userCompany.toUpperCase() === 'NSTLP') ? 'NSTLP' : 'NSMLR';
      comp2 = (userCompany && userCompany.toUpperCase() === 'NSMLR') ? 'NSMLR' : 'NSTLP';
      comp3 = comp1;
    } else {
      const activeTenantComp = userCompany || 'SuPuja Creations';
      comp1 = activeTenantComp;
      comp2 = activeTenantComp;
      comp3 = activeTenantComp;
    }

    const st1 = tenantLeadStatuses[0] || '1;01>New Stage>New Lead';
    const st2 = tenantLeadStatuses.find(s => s.toLowerCase().includes('interested')) || tenantLeadStatuses[1] || '3;01>Qualification Stage>Interested';
    const st3 = tenantLeadStatuses.find(s => s.toLowerCase().includes('contacted')) || tenantLeadStatuses[2] || '2;01>Contact Stage>Contacted';

    return [
      [
        '2026-06-27', comp1, 'Google Ads', 'Search Campaign', 'admin', 'Nitya Verma', 'Hot', 'LP02: High Priority', st1,
        'Apex Retailers Ltd', 'Retailer', '07AAAAA1111A1Z1', '9876543210', '9876543211',
        '', '', 'info@apexretail.com', '', '', '',
        'Rahul Sharma', '9876543210', '', '', '', 'rahul@apexretail.com', '',
        'Amit Sharma', '9876543212', '', '', '', '', '',
        '', '', '', '', '', '', '',
        'Delhi', 'New Delhi', '110001', 'New Delhi', 'Chanakyapuri', 'Delhi', '12, Connaught Place, New Delhi',
        'Wants to source wholesale goods', '1 Lakh - 5 Lakh', 'Immediate', 'Saved Drafts'
      ],
      [
        '2026-06-26', comp2, 'Organic', 'Google Search', 'admin', 'Sujit Kumar', 'Warm', 'LP03: Medium Priority', st2,
        'Global Distributors', 'Distributor', '09BBBBB2222B2Z2', '8765432109', '',
        '', '', 'purchase@globaldist.com', '', '', '',
        'Sanjay Verma', '8765432109', '', '', '', 'sanjay@globaldist.com', '',
        '', '', '', '', '', '', '',
        '', '', '', '', '', '', '',
        'Uttar Pradesh', 'Noida', '201301', 'Noida', 'Dadri', 'Noida', 'Sector 62, Noida, UP',
        'Requires bulk materials supply', '10 Lakh - 25 Lakh', 'Within 15 Days', 'Partial Confirmed'
      ],
      [
        '2026-06-25', comp3, 'WhatsApp', 'Inbound Chat', 'user1', '', 'Active', 'LP04: Low Priority', st3,
        'Tech Solutions', 'Service Provider', '', '7654321098', '',
        '', '', 'contact@techsol.com', '', '', '',
        'Preeti Sen', '7654321098', '', '', '', 'preeti@techsol.com', '',
        '', '', '', '', '', '', '',
        '', '', '', '', '', '', '',
        'Haryana', 'Gurugram', '122018', 'Gurugram', 'Gurgaon', 'Gurugram', 'Sohna Road, Gurugram, HR',
        'Wants IT solutions', 'Below 1 Lakh', 'Immediate', 'Verified Data'
      ]
    ];
  };

  // Bulk Importer States
  const [importFile, setImportFile] = useState(null);
  const [csvHeaders, setCsvHeaders] = useState([]);
  const [csvRows, setCsvRows] = useState([]);
  const [mapping, setMapping] = useState({});
  const [showImporter, setShowImporter] = useState(false);
  const [importerStep, setImporterStep] = useState('mapping'); // 'mapping' | 'preview'
  const [previewRows, setPreviewRows] = useState([]);
  const [duplicatesCount, setDuplicatesCount] = useState(0);
  const [filteredImportData, setFilteredImportData] = useState([]);
  const [duplicateImportData, setDuplicateImportData] = useState([]);
  const [alreadyInReportImportData, setAlreadyInReportImportData] = useState([]);
  const [potentialMatchesImportData, setPotentialMatchesImportData] = useState([]);
  const [defaultDataStatus, setDefaultDataStatus] = useState('Verified Data');
  const [allMappedData, setAllMappedData] = useState([]);
  const [previewFilterTab, setPreviewFilterTab] = useState('all'); // 'all' | 'clean' | 'potentialMatches' | 'blocked'
  const [previewPage, setPreviewPage] = useState(1);
  const [previewPageSize, setPreviewPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 25;
      } catch (e) {}
    }
    return 25;
  });
  const [previewSearch, setPreviewSearch] = useState('');

  // 100% Clean leads (0% similarity match score, completely fresh)
  const cleanImportData = useMemo(() => {
    return (filteredImportData || []).filter(r => !r._matchScore || r._matchScore < 50);
  }, [filteredImportData]);

  // Combined Blocked Duplicates (100% in Report + Other Duplicates)
  const blockedDuplicatesImportData = useMemo(() => {
    return [...(alreadyInReportImportData || []), ...(duplicateImportData || [])];
  }, [alreadyInReportImportData, duplicateImportData]);

  // Dynamically extract all mapped columns to display in preview table
  const mappedDisplayFields = useMemo(() => {
    const activeKeys = Object.keys(mapping).filter(k => !!mapping[k]);
    if (activeKeys.length > 0) {
      return IMPORT_FIELDS.filter(f => activeKeys.includes(f.key));
    }
    return IMPORT_FIELDS.filter(f => ['name', 'phone', 'company', 'lead_date', 'state_name', 'district_name'].includes(f.key));
  }, [mapping]);

  // Active list based on selected filter tab
  const currentPreviewSourceList = useMemo(() => {
    if (previewFilterTab === 'clean') return cleanImportData;
    if (previewFilterTab === 'potentialMatches') return potentialMatchesImportData;
    if (previewFilterTab === 'blocked') return blockedDuplicatesImportData;
    return allMappedData; // default 'all'
  }, [previewFilterTab, cleanImportData, potentialMatchesImportData, blockedDuplicatesImportData, allMappedData]);

  // Real-time search across all columns in preview
  const searchedPreviewList = useMemo(() => {
    if (!previewSearch || !previewSearch.trim()) return currentPreviewSourceList;
    const term = previewSearch.toLowerCase().trim();
    return currentPreviewSourceList.filter(row => {
      return Object.values(row).some(val => val && String(val).toLowerCase().includes(term));
    });
  }, [currentPreviewSourceList, previewSearch]);

  const totalPreviewPages = useMemo(() => {
    if (previewPageSize === 0) return 1;
    return Math.max(1, Math.ceil(searchedPreviewList.length / previewPageSize));
  }, [searchedPreviewList.length, previewPageSize]);

  const paginatedPreviewRows = useMemo(() => {
    if (previewPageSize === 0) return searchedPreviewList;
    const start = (previewPage - 1) * previewPageSize;
    return searchedPreviewList.slice(start, start + previewPageSize);
  }, [searchedPreviewList, previewPage, previewPageSize]);
  const [expandedSections, setExpandedSections] = useState({
    leadInfo: true,
    businessInfo: true,
    cp1: true,
    cp2: false,
    cp3: false,
    location: true,
    requirements: true
  });
  
  const [teamMembers, setTeamMembers] = useState(propTeamMembers || []);
  const [dbExtraStates, setDbExtraStates] = useState([]);

  useEffect(() => {
    if (propTeamMembers && Array.isArray(propTeamMembers) && propTeamMembers.length > 0) {
      setTeamMembers(propTeamMembers);
    }
  }, [propTeamMembers]);

  useEffect(() => {
    async function loadStates() {
      try {
        const res = await getStatesCentral();
        if (res && Array.isArray(res) && res.length > 0) {
          const existing = new Set(INDIAN_STATES.map(s => s.toLowerCase()));
          const extra = res.filter(s => s.state_name && !existing.has(s.state_name.toLowerCase()));
          setDbExtraStates(extra);
        }
      } catch (err) {
        console.error("Failed to load states from DB:", err);
      }
    }
    loadStates();
  }, []);

  useEffect(() => {
    async function loadTeam() {
      try {
        const response = await getTeamMembers(userCompany);
        if (response && Array.isArray(response) && response.length > 0) {
          setTeamMembers(response);
          return;
        } else if (response?.data && Array.isArray(response.data) && response.data.length > 0) {
          setTeamMembers(response.data);
          return;
        }
      } catch (error) {
        console.warn("Server action getTeamMembers failed, using Supabase client fallback:", error);
      }

      // Fallback query directly via Supabase client to prevent page crash on Server Action desync
      try {
        const { data: dbMembers } = await supabase
          .from('user_roles')
          .select('*')
          .order('created_at', { ascending: true });
        if (dbMembers && Array.isArray(dbMembers)) {
          setTeamMembers(dbMembers.map(u => ({
            ...u,
            emp_status: u.emp_status || (u.module_access && u.module_access.emp_status) || 'Active'
          })));
        }
      } catch (fallbackErr) {
        console.error("Direct fallback load team failed:", fallbackErr);
      }
    }
    loadTeam();
  }, [supabase]);

  const DEFAULT_BUSINESS_TYPES = [
    'Dealer', 'Distributor', 'Retailer', 'Farmer', 'Trader', 
    'Manufacturer', 'Service Provider', 'Wholesaler', 'Broker', 'Other'
  ];

  const [sources, setSources] = useState(['Website', 'Facebook', 'Google Ads', 'IndiaMART', 'TradeIndia', 'WhatsApp', 'Phone Call', 'Field Visit', 'Dealer Reference', 'Customer Reference', 'Exhibition', 'Other']);
  const [clientStatuses, setClientStatuses] = useState(['None', 'Hot', 'Warm', 'Cold', 'Active', 'InActive', 'Hold', 'In-Progress']);
  const [priorities, setPriorities] = useState([
    'LP00: None', 'LP01: Immediate', 'LP02: High', 'LP03: Medium', 
    'LP04: Low', 'LP05: Cold', 'LP06: Disqualified', 'LP07: Irrelevant', 
    'LP08: Invalid', 'LP09: Spam', 'LP10: Archive', 'LP11: Competitor Dealer', 'LP12: Competitor Distributor'
  ]);
  const [businessTypes, setBusinessTypes] = useState(DEFAULT_BUSINESS_TYPES);

  const [draftPage, setDraftPage] = useState(1);
  const pathname = usePathname();
  const [activeView, setActiveViewState] = useState(() => registrationView(pathname));
  const allowedTabs = REGISTRATION_TABS.filter(tab => getSubItemPermissions(moduleAccess, userRole, 'registration', tab.id).view);
  const canViewTab = useCallback(id => getSubItemPermissions(moduleAccess, userRole, 'registration', id).view, [moduleAccess, userRole]);
  const setActiveView = useCallback(view => {
    if (!canViewTab(view)) return;
    setActiveViewState(view);
    setDraftPage(1);
    if (!isEditMode) window.history.pushState(null, '', REGISTRATION_TABS.find(tab => tab.id === view)?.path || '/registration');
  }, [canViewTab, isEditMode]);
  useEffect(() => {
    const syncRoute = () => {
      const requested = registrationView(window.location.pathname);
      setActiveViewState(canViewTab(requested) ? requested : REGISTRATION_TABS.find(tab => canViewTab(tab.id))?.id || 'denied');
    };
    syncRoute();
    window.addEventListener('popstate', syncRoute);
    return () => window.removeEventListener('popstate', syncRoute);
  }, [pathname, canViewTab]);
  const registrationScope = JSON.stringify([userId, userName, userRole, userCompany, adminCompanyFilter, moduleAccess, effectiveBranchAccess.allowedCompanies]);
  const registrationScopeRef = useRef(registrationScope);
  registrationScopeRef.current = registrationScope;
  const [registrationData, setRegistrationData] = useState({ scope: registrationScope, lists: {} });
  const viewRows = view => registrationData.scope === registrationScope && registrationData.lists[view]
    ? registrationData.lists[view] : getRegistrationSnapshot(`${registrationScope}:${view}`).rows;
  const draftsList = useMemo(() => {
    if (!canViewTab('drafts')) return [];
    return registrationData.scope === registrationScope && registrationData.lists.drafts
      ? registrationData.lists.drafts : getRegistrationSnapshot(`${registrationScope}:drafts`).rows;
  }, [canViewTab, registrationData, registrationScope]);
  const setDraftsList = updater => setRegistrationData(previous => ({ scope: registrationScope, lists: {
    ...(previous.scope === registrationScope ? previous.lists : {}),
    drafts: typeof updater === 'function' ? updater(previous.scope === registrationScope ? previous.lists.drafts || draftsList : draftsList) : updater,
  } }));
  const registrationRequests = useRef(new Set());
  const loadedRegistrationScope = useRef(registrationScope);
  const [registrationErrors, setRegistrationErrors] = useState({});
  const [deleteDraft, setDeleteDraft] = useState(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [isDeletingDraft, setIsDeletingDraft] = useState(false);
  const draftWidths = useTableColumnResize('crm_registration_drafts_widths', { company: 290, contact: 280, location: 160, missing: 180, saved: 180, actor: 180, actions: 240 });
  const [isLoadingDrafts, setIsLoadingDrafts] = useState(false);
  const [currentDraftId, setCurrentDraftId] = useState(null);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [clientFormFields, setClientFormFields] = useState({});
  const [showUploadHistory, setShowUploadHistory] = useState(false);
  const [selectedUploadBatchId, setSelectedUploadBatchId] = useState(null);
  const uploadScopeKey = useMemo(
    () => `${userCompany || 'default'}:${adminCompanyFilter || 'All'}:${canViewAllDrafts ? 'all' : (userId || currentActor || 'self')}`,
    [userCompany, adminCompanyFilter, canViewAllDrafts, userId, currentActor]
  );
  const [uploadHistoryCount, setUploadHistoryCount] = useState(() => {
    const snap = typeof getBulkUploadSnapshot === 'function' ? getBulkUploadSnapshot('default:All:self') : null;
    return snap && typeof snap === 'object' && !Array.isArray(snap) && Array.isArray(snap.rows) ? snap.rows.length : 0;
  });

  useEffect(() => {
    if (isEditMode || !canViewTab('form')) return;
    let active = true;
    const snap = typeof getBulkUploadSnapshot === 'function' ? getBulkUploadSnapshot(uploadScopeKey) : null;
    if (snap && typeof snap === 'object' && !Array.isArray(snap) && Array.isArray(snap.rows)) {
      setUploadHistoryCount(snap.rows.length);
    }

    async function syncUploadHistoryCount() {
      try {
        const res = await getImportBatches({
          importModule: 'lead_registration',
          sinceCursor: snap?.cursor || null,
          userCompany
        });
        if (!active || !res || typeof res !== 'object' || Array.isArray(res) || !res.success) return;
        const incoming = Array.isArray(res.batches) ? res.batches : [];
        if (incoming.length > 0 && typeof mergeAndSaveBulkUploadCache === 'function') {
          const merged = await mergeAndSaveBulkUploadCache(uploadScopeKey, incoming);
          if (active && merged && Array.isArray(merged.rows)) {
            setUploadHistoryCount(merged.rows.length);
          }
        }
      } catch {
        // Non-blocking upload history count sync
      }
    }
    syncUploadHistoryCount();

    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return () => { active = false; };
    }
    const onRecorded = () => {
      const latest = typeof getBulkUploadSnapshot === 'function' ? getBulkUploadSnapshot(uploadScopeKey) : null;
      if (active && latest && typeof latest === 'object' && !Array.isArray(latest) && Array.isArray(latest.rows)) {
        setUploadHistoryCount(latest.rows.length);
      }
    };
    window.addEventListener('crm_bulk_upload_recorded', onRecorded);
    return () => {
      active = false;
      window.removeEventListener('crm_bulk_upload_recorded', onRecorded);
    };
  }, [isEditMode, canViewTab, uploadScopeKey, userCompany]);

  // Drafts View Filter & Pagination States
  const [draftSearch, setDraftSearch] = useState('');
  const [draftViewFilter, setDraftViewFilter] = useState('all'); // 'all' | 'my'
  const [draftUserFilter, setDraftUserFilter] = useState('all');
  const [draftPageSize, setDraftPageSize] = useState(() => {
    if (typeof window !== 'undefined') {
      try {
        const s = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}');
        if (s.defaultPageSize) return s.defaultPageSize === 'All' ? 100000 : parseInt(s.defaultPageSize, 10) || 25;
      } catch (e) {}
    }
    return 25;
  });

  useEffect(() => {
    async function resolveActor() {
      let resolved = userName || '';
      if (!resolved) {
        try {
          const { data: { user } } = await supabase.auth.getUser();
          if (user?.email) {
            resolved = normalizeEmployeeName(user.email.split('@')[0], teamMembers);
          }
        } catch {}
      }
      if (resolved) {
        setCurrentActor(resolved);
        setFormData(prev => ({
          ...prev,
          entry_by: prev.entry_by || resolved,
          assigned_to: prev.assigned_to || (resolveTeamMemberId(resolved, teamMembers) || resolved),
          our_company: prev.our_company || defaultWorkspaceCompany
        }));
      }
    }
    resolveActor();
  }, [userName, teamMembers, supabase, defaultWorkspaceCompany]);

  const loadRegistrationRecords = useCallback(async (view = 'drafts') => {
    if (isEditMode || !canViewTab(view)) return;
    const scope = registrationScope;
    const key = `${scope}:${view}`;
    if (registrationRequests.current.has(key)) return;
    registrationRequests.current.add(key);
    setIsLoadingDrafts(true);
    try {
      const cached = await readRegistrationCache(key);
      if (registrationScopeRef.current !== scope) return;
      if (loadedRegistrationScope.current !== scope) {
        loadedRegistrationScope.current = scope;
        setDraftPage(1);
      }
      setRegistrationData(previous => ({ scope, lists: { ...(previous.scope === scope ? previous.lists : {}), [view]: cached.rows } }));
      let res;
      const options = { view, since: cached.cursor };
      if (adminCompanyFilter && adminCompanyFilter.toLowerCase() !== 'all') {
        res = await getClientRegistrationDrafts(adminCompanyFilter, currentActor, canViewAllDrafts, null, options);
      } else if (effectiveBranchAccess.isAllBranches) {
        const allTarget = isSwanWorkspace ? 'New Swan Group' : (userCompany || 'All');
        res = await getClientRegistrationDrafts(allTarget, currentActor, canViewAllDrafts, null, options);
      } else if (effectiveBranchAccess.isMultiBranch && effectiveBranchAccess.allowedCompanies.length > 0) {
        res = await getClientRegistrationDrafts('All', currentActor, canViewAllDrafts, effectiveBranchAccess.allowedCompanies, options);
      } else {
        res = await getClientRegistrationDrafts(userCompany || 'New Swan Group', currentActor, canViewAllDrafts, null, options);
      }
      if (!res?.success) throw new Error(res?.error || 'Could not load registration records.');
      const snapshot = { rows: mergeRegistrationRows(cached.rows, res.drafts, view), cursor: res.cursor };
      await saveRegistrationCache(key, snapshot);
      if (registrationScopeRef.current !== scope) return;
      setRegistrationData(previous => ({ scope, lists: { ...(previous.scope === scope ? previous.lists : {}), [view]: snapshot.rows } }));
      setRegistrationErrors(previous => ({ ...previous, [view]: '' }));
    } catch (err) {
      if (registrationScopeRef.current === scope) setRegistrationErrors(previous => ({ ...previous, [view]: err.message || 'Could not update records.' }));
    } finally {
      registrationRequests.current.delete(key);
      setIsLoadingDrafts(false);
    }
  }, [registrationScope, isEditMode, canViewTab, adminCompanyFilter, currentActor, canViewAllDrafts, effectiveBranchAccess, isSwanWorkspace, userCompany]);
  const loadDrafts = () => loadRegistrationRecords('drafts');
  const cacheRegistrationChange = async lead => {
    const companyMatches = adminCompanyFilter && adminCompanyFilter.toLowerCase() !== 'all'
      ? matchesCompanyToken(lead.our_company, [adminCompanyFilter])
      : matchesCompanyToken(lead.our_company, effectiveBranchAccess.allowedCompanies);
    const ownerMatches = canViewAllDrafts || [lead.entry_by, lead.created_by].some(value =>
      currentActor && String(value || '').toLowerCase().includes(currentActor.toLowerCase()));
    const change = companyMatches && ownerMatches ? lead : { id: lead.id, _removed: true };
    const lists = {};
    await Promise.allSettled(['drafts', 'submitted', 'deleted'].filter(canViewTab).map(async view => {
      const key = `${registrationScope}:${view}`;
      const cached = getRegistrationSnapshot(key);
      const snapshot = { ...cached, rows: mergeRegistrationRows(cached.rows, [change], view) };
      lists[view] = snapshot.rows;
      await saveRegistrationCache(key, snapshot);
    }));
    if (registrationScopeRef.current === registrationScope) setRegistrationData(previous => ({
      scope: registrationScope, lists: { ...(previous.scope === registrationScope ? previous.lists : {}), ...lists },
    }));
  };

  useEffect(() => {
    if (isEditMode) return;
    const refresh = () => {
      if (activeView === 'form' || activeView === 'drafts') loadRegistrationRecords('drafts');
      else if (['submitted', 'deleted'].includes(activeView)) loadRegistrationRecords(activeView);
    };
    refresh();
    const onStorage = event => { if (event.key === 'crm_registration_changed') refresh(); };
    window.addEventListener('crm_registration_changed', refresh);
    window.addEventListener('crm_trigger_delta_sync', refresh);
    window.addEventListener('supuja_offline_sync_completed', refresh);
    window.addEventListener('online', refresh);
    window.addEventListener('storage', onStorage);
    const interval = setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
    return () => {
      clearInterval(interval);
      window.removeEventListener('crm_registration_changed', refresh);
      window.removeEventListener('crm_trigger_delta_sync', refresh);
      window.removeEventListener('supuja_offline_sync_completed', refresh);
      window.removeEventListener('online', refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, [loadRegistrationRecords, activeView, isEditMode]);

  // Filtered drafts based on search and user filter
  const filteredDraftsList = useMemo(() => {
    let list = draftsList || [];
    if (draftViewFilter === 'my' && currentActor) {
      const cleanActor = currentActor.toLowerCase().trim();
      list = list.filter(d => {
        const entry = String(d.entry_by || '').toLowerCase();
        const created = String(d.created_by || '').toLowerCase();
        return entry.includes(cleanActor) || created.includes(cleanActor);
      });
    }
    if (draftUserFilter !== 'all') {
      const cleanUser = draftUserFilter.toLowerCase().trim();
      list = list.filter(d => {
        const entry = String(d.entry_by || '').toLowerCase();
        const created = String(d.created_by || '').toLowerCase();
        return entry.includes(cleanUser) || created.includes(cleanUser);
      });
    }
    if (draftSearch && draftSearch.trim() !== '') {
      const term = draftSearch.toLowerCase().trim();
      list = list.filter(d => {
        return [
          d.company, d.name, d.phone, d.email, d.city_name, d.state_name, d.business_gst, d.entry_by
        ].some(v => v && String(v).toLowerCase().includes(term));
      });
    }
    return list;
  }, [draftsList, draftViewFilter, draftUserFilter, draftSearch, currentActor]);

  const totalDraftPages = useMemo(() => {
    if (draftPageSize === 0) return 1;
    return Math.max(1, Math.ceil(filteredDraftsList.length / draftPageSize));
  }, [filteredDraftsList.length, draftPageSize]);

  const paginatedDrafts = useMemo(() => {
    if (draftPageSize === 0) return filteredDraftsList;
    const start = (draftPage - 1) * draftPageSize;
    return filteredDraftsList.slice(start, start + draftPageSize);
  }, [filteredDraftsList, draftPage, draftPageSize]);

  useEffect(() => {
    const loadConfig = () => {
      const saved = localStorage.getItem('crm_config');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed.sources && Array.isArray(parsed.sources)) setSources(parsed.sources);
          if (parsed.clientStatuses && Array.isArray(parsed.clientStatuses)) setClientStatuses(parsed.clientStatuses);
          if (parsed.stages && Array.isArray(parsed.stages) && parsed.stages.length > 0) setTenantStages(parsed.stages);
          if (parsed.priorities && Array.isArray(parsed.priorities)) setPriorities(parsed.priorities);
          if (parsed.businessTypes && Array.isArray(parsed.businessTypes) && parsed.businessTypes.length > 0) {
            setBusinessTypes(parsed.businessTypes);
          }
          if (parsed.client_form_fields) setClientFormFields(parsed.client_form_fields);
        } catch (e) { console.error(e); }
      }
    };
    
    loadConfig();
    window.addEventListener('crm_config_updated', loadConfig);

    // Also fetch latest tenant-configured CRM config from API in background
    const url = `/api/settings/crm-config${userCompany ? `?company=${encodeURIComponent(userCompany)}` : ''}`;
    fetch(url)
      .then(res => res.json())
      .then(data => {
        if (!data?.config) return;
        const cfg = data.config;
        if (cfg.sources && Array.isArray(cfg.sources)) setSources(cfg.sources);
        if (cfg.clientStatuses && Array.isArray(cfg.clientStatuses)) setClientStatuses(cfg.clientStatuses);
        if (cfg.stages && Array.isArray(cfg.stages) && cfg.stages.length > 0) setTenantStages(cfg.stages);
        if (cfg.priorities && Array.isArray(cfg.priorities)) setPriorities(cfg.priorities);
        if (cfg.businessTypes && Array.isArray(cfg.businessTypes) && cfg.businessTypes.length > 0) {
          setBusinessTypes(cfg.businessTypes);
        }
        if (cfg.client_form_fields) setClientFormFields(cfg.client_form_fields);
      })
      .catch(err => {
        console.warn('Notice: Background CRM config fetch in ClientRegistration:', err);
      });

    return () => window.removeEventListener('crm_config_updated', loadConfig);
  }, [userCompany]);

  const handleSaveDraft = async () => {
    if (!formData.company && !formData.name && !formData.phone) {
      setUploadModal({
        type: 'error',
        title: 'Draft Information Required',
        message: 'Kripya kam se kam Business Name, Contact Name ya Mobile Number bharein taaki draft save kiya ja sake.',
        primaryBtnText: 'OK',
        onPrimaryClick: () => setUploadModal(null)
      });
      return;
    }
    setIsSavingDraft(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const actor = normalizeEmployeeName(user?.email?.split('@')[0] || 'User', teamMembers);
      const draftPayload = {
        ...formData,
        id: currentDraftId || initialData?.id || undefined
      };
      if (!navigator.onLine) {
        const check = canPerformOfflineAction('clientRegistration');
        if (!check.allowed) throw new Error(check.reason);
        const localId = currentDraftId || crypto.randomUUID();
        const queued = await enqueueOfflineAction('save', 'registration_lifecycle', { ...draftPayload, id: localId, offlineCreate: !currentDraftId, userCompany });
        if (!queued) throw new Error('Draft could not be saved to device storage. Please keep this form open and retry.');
        setCurrentDraftId(localId);
        setFormData(previous => ({ ...previous, id: localId }));
        showSyncToast('Draft safely queued on this device. It will sync when connected.', 'info', 5000);
        return;
      }
      const res = await saveClientRegistrationDraft(draftPayload, userCompany, actor);
      if (res && res.success) {
        if (res.draft) {
          await cacheRegistrationChange(res.draft);
          notifyRegistrationChanged(res.draft);
        }
        if (res.draft?.id) setCurrentDraftId(res.draft.id);
        setUploadModal({
          type: 'success',
          title: 'Draft Safely Saved!',
          message: 'Draft update ho gaya hai. Aap is adhoore form ko kabhi bhi "Saved Drafts" tab se resume karke complete ya register kar sakte hain.',
          primaryBtnText: 'View Saved Drafts',
          onPrimaryClick: () => {
            setUploadModal(null);
            setCurrentDraftId(null);
            setActiveView('drafts');
            loadDrafts();
          }
        });
        loadDrafts();
      } else {
        setUploadModal({
          type: 'error',
          title: 'Failed to Save Draft',
          message: res?.error || 'Unknown error occurred while saving draft.',
          primaryBtnText: 'Close',
          onPrimaryClick: () => setUploadModal(null)
        });
      }
    } catch (e) {
      setUploadModal({
        type: 'error',
        title: 'Error Saving Draft',
        message: e.message || 'An error occurred while saving draft.',
        primaryBtnText: 'Close',
        onPrimaryClick: () => setUploadModal(null)
      });
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleResumeDraft = (draft) => {
    setCurrentDraftId(draft.id);
    const resolvedComp = (draft.our_company && draft.our_company !== 'All') 
      ? draft.our_company 
      : (isSwanWorkspace ? 'NSMLR' : (userCompany || ''));
    setFormData(prev => ({
      ...prev,
      ...draft,
      our_company: resolvedComp,
      id: draft.id,
      status: registrationStatus(draft.status, tenantLeadStatuses[0])
    }));
    setActiveView('form');
  };

  const handleDeleteDraft = async () => {
    if (!deleteDraft || isDeletingDraft) return;
    const reason = deleteReason.trim();
    if (reason.length < 3) return;
    setIsDeletingDraft(true);
    try {
      const draftId = deleteDraft.id;
      if (!navigator.onLine) {
        const check = canPerformOfflineAction('clientRegistration');
        if (!check.allowed) throw new Error(check.reason);
        const queued = await enqueueOfflineAction('archive', 'registration_lifecycle', { id: draftId, reason, company: deleteDraft.company });
        if (!queued) throw new Error('Could not save the deletion request on this device.');
        showSyncToast('Deletion reason saved on this device. Archive will complete after sync.', 'info', 5000);
      } else {
        const result = await deleteClientRegistrationDraft(draftId, reason);
        if (!result?.success) throw new Error(result?.error || 'Draft could not be archived.');
        await cacheRegistrationChange(result.draft);
        notifyRegistrationChanged(result.draft);
      }
      setDraftsList(prev => prev.filter(d => d.id !== draftId));
      setDraftPage(1);
      if (currentDraftId === draftId) setCurrentDraftId(null);
      setDeleteDraft(null);
      setDeleteReason('');
    } catch (e) {
      alert('Error deleting draft: ' + e.message);
    } finally {
      setIsDeletingDraft(false);
    }
  };

  const [formData, setFormData] = useState({
    // Lead Info
    assigned_to: userName || '',
    our_company: defaultWorkspaceCompany,
    lead_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()),
    source: '',
    source_name: '',
    entry_by: userName || '',
    status: 'None',
    priority: '',
    
    // Business Info
    business_type: '',
    business_gst: '',
    company: '', // Using existing column for Business_Name
    business_contact_1: '',
    business_contact_2: '',
    business_alt_1: '',
    business_alt_2: '',
    business_email_1: '',
    business_email_2: '',
    business_alt_email_1: '',
    business_alt_email_2: '',
    
    // Contact Person 1 (Map primary name, phone, email to existing columns)
    name: '', // CP1 Name
    phone: '', // CP1 Mobile 1
    cp1_mobile_2: '',
    cp1_alt_1: '',
    cp1_alt_2: '',
    email: '', // CP1 Mail 1
    cp1_email_2: '',
    
    // Contact Person 2
    cp2_name: '',
    cp2_mobile_1: '',
    cp2_mobile_2: '',
    cp2_alt_1: '',
    cp2_alt_2: '',
    cp2_email_1: '',
    cp2_email_2: '',
    
    // Contact Person 3
    cp3_name: '',
    cp3_mobile_1: '',
    cp3_mobile_2: '',
    cp3_alt_1: '',
    cp3_alt_2: '',
    cp3_email_1: '',
    cp3_email_2: '',
    
    // Location
    state_name: '',
    district_name: '',
    pin_code: '',
    city_name: '',
    sales_target_location_id: '',
    tehsil_name: '',
    block_name: '',
    address: '',
    
    // Requirements & Deal
    requirement: '',
    investment: '',
    buying_timeline: ''
  });

  // 100% synchronous, instant, infallible state list (never empty, never cleared)
  const statesList = useMemo(() => {
    return [
      ...INDIAN_STATES.map(name => ({ state_name: name })),
      ...dbExtraStates
    ].sort((a, b) => a.state_name.localeCompare(b.state_name));
  }, [dbExtraStates]);

  // 100% synchronous, instant district list matching selected state
  const districtsList = useMemo(() => {
    if (!formData.state_name) return [];
    const dists = getDistrictsForState(formData.state_name) || [];
    return dists.map(name => ({ district_name: name }));
  }, [formData.state_name]);


  useEffect(() => {
    if (isEditMode && initialData) {
      // Convert any null values from database to empty strings to prevent React warnings
      const safeData = { ...initialData };
      for (let key in safeData) {
        if (safeData[key] === null) {
          safeData[key] = '';
        }
      }
      
      setFormData(prev => ({
        ...prev,
        ...safeData
      }));
    }
  }, [initialData, isEditMode]);

  const [duplicateInfo, setDuplicateInfo] = useState(null);
  const [companyDuplicateInfo, setCompanyDuplicateInfo] = useState(null);
  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);

  const isRegistrationAdmin = useMemo(() => {
    const r = String(userRole || '').toLowerCase().trim();
    return ['admin', 'super_admin', 'superadmin', 'master_admin', 'masteradmin', 'tenant_admin'].includes(r);
  }, [userRole]);

  const safeNormPhone10 = useCallback((val) => {
    if (typeof normalizePhoneTo10 === 'function') return normalizePhoneTo10(val);
    const d = String(val || '').replace(/\D/g, '');
    return d.length >= 10 ? d.slice(-10) : d;
  }, []);

  const runLiveDuplicateCheck = useCallback(async (overrideForm = null) => {
    if (isEditMode || typeof supabase?.from !== 'function') return null;
    const activeForm = overrideForm || formData;

    const enteredNumbers = [];
    ALL_CONTACT_FIELDS.forEach(f => {
      const val = String(activeForm[f.key] || '').trim();
      if (!val) return;
      val.split(/[,;/|]+/).forEach(part => {
        const normVal = safeNormPhone10(part);
        if (normVal && normVal.length >= 10 && !enteredNumbers.some(e => e.normVal === normVal && e.key === f.key)) {
          enteredNumbers.push({ key: f.key, label: f.label, val: part.trim(), normVal });
        }
      });
    });

    const gst = String(activeForm.business_gst || '').trim().toUpperCase();

    if (enteredNumbers.length === 0 && (!gst || gst.length < 8)) {
      setDuplicateInfo(null);
      return null;
    }

    try {
      setIsCheckingDuplicate(true);
      const filters = [];
      const uniqueNorms = Array.from(new Set(enteredNumbers.map(e => e.normVal)));

      // Match across all 16 database phone/contact columns with .ilike so spaced/prefixed numbers (" 8873037370", "+91...") match instantly
      uniqueNorms.forEach((normVal) => {
        ALL_CONTACT_KEYS.forEach(col => {
          filters.push(`${col}.ilike.%${normVal}%`);
        });
      });

      if (gst && gst.length >= 8) {
        filters.push(`business_gst.ilike.${gst}`);
      }

      if (filters.length === 0) {
        setDuplicateInfo(null);
        return null;
      }

      const selectQuery = [
        'id', 'lead_ref_id', 'name', 'company', 'business_gst', 'status', 'created_at', 'created_by', 'entry_by', 'assigned_to',
        ...ALL_CONTACT_KEYS
      ].join(', ');

      const selfId = currentDraftId || activeForm.id;
      let dupQuery = supabase
        .from('leads')
        .select(selectQuery)
        .is('registration_deleted_at', null)
        .or(filters.join(','));

      if (selfId) {
        dupQuery = dupQuery.neq('id', selfId);
      }

      const { data, error } = await dupQuery.limit(15);
      if (error || !data || data.length === 0) {
        setDuplicateInfo(null);
        return null;
      }

      const normSet = new Set(uniqueNorms);
      const validMatches = data.filter(m => {
        if (!m || (selfId && m.id === selfId)) return false;
        if (gst && m.business_gst && String(m.business_gst).trim().toUpperCase() === gst) return true;
        return ALL_CONTACT_KEYS.some(col => {
          if (!m[col]) return false;
          return String(m[col]).split(/[,;/|]+/).some(part => normSet.has(safeNormPhone10(part)));
        });
      });

      if (validMatches.length === 0) {
        setDuplicateInfo(null);
        return null;
      }

      // Prioritize registered leads over drafts for prominent warning
      const registeredMatch = validMatches.find(m => m.status !== 'DRAFT');
      const match = registeredMatch || validMatches[0];

      let matchedOn = 'Contact Number';
      let matchVal = enteredNumbers[0]?.val || '';
      const matchedFields = {};

      if (gst && match.business_gst && String(match.business_gst).trim().toUpperCase() === gst) {
        matchedOn = 'Business GSTIN';
        matchVal = gst;
        matchedFields.business_gst = true;
      }

      let foundMatch = null;
      for (const e of enteredNumbers) {
        for (const col of ALL_CONTACT_KEYS) {
          if (!match[col]) continue;
          const hasExact10 = String(match[col]).split(/[,;/|]+/).some(part => safeNormPhone10(part) === e.normVal);
          if (hasExact10) {
            matchedFields[e.key] = true;
            if (!foundMatch) {
              const dbFieldLabel = ALL_CONTACT_FIELDS.find(f => f.key === col)?.label || col;
              foundMatch = {
                label: `${e.label} (matches ${dbFieldLabel} in DB)`,
                val: e.val
              };
            }
          }
        }
      }

      if (foundMatch && matchedOn === 'Contact Number') {
        matchedOn = foundMatch.label;
        matchVal = foundMatch.val;
      }

      let assignedName = match.assigned_to || 'Unassigned';
      if (match.assigned_to && teamMembers && teamMembers.length > 0) {
        const member = teamMembers.find(m => m.user_id === match.assigned_to || m.id === match.assigned_to);
        if (member) {
          assignedName = member.emp_name ? `${member.emp_name}${member.emp_department ? ` (${member.emp_department})` : ''}` : (member.email || match.assigned_to);
        }
      }

      let matchedPhoneDisplay = matchVal;
      for (const col of ALL_CONTACT_KEYS) {
        if (match[col]) {
          matchedPhoneDisplay = String(match[col]).trim();
          break;
        }
      }

      const info = {
        matchedOn,
        matchVal,
        matchedFields,
        id: match.id,
        lead_ref_id: match.lead_ref_id,
        name: match.name,
        company: match.company,
        phone: matchedPhoneDisplay,
        status: match.status,
        isRegisteredReport: match.status !== 'DRAFT',
        created_by: match.created_by || 'System',
        entry_by: match.entry_by || 'N/A',
        assigned_to: assignedName
      };
      setDuplicateInfo(info);
      return info;
    } catch (err) {
      console.error('Duplicate check error:', err);
      return null;
    } finally {
      setIsCheckingDuplicate(false);
    }
  }, [isEditMode, supabase, formData, currentDraftId, teamMembers, safeNormPhone10]);

  // Comprehensive Real-time duplicate check across ALL 16 contact/mobile numbers & GST (180ms fast entry-time feedback)
  useEffect(() => {
    if (isEditMode) return;
    const hasAnyInput = ALL_CONTACT_FIELDS.some(f => safeNormPhone10(formData[f.key]).length >= 10) || String(formData.business_gst || '').trim().length >= 8;
    if (!hasAnyInput) {
      setDuplicateInfo(null);
      return;
    }
    const timer = setTimeout(() => {
      runLiveDuplicateCheck();
    }, 180);
    return () => clearTimeout(timer);
  }, [
    formData.phone, formData.cp1_mobile_2, formData.cp1_alt_1, formData.cp1_alt_2,
    formData.business_contact_1, formData.business_contact_2, formData.business_alt_1, formData.business_alt_2,
    formData.cp2_mobile_1, formData.cp2_mobile_2, formData.cp2_alt_1, formData.cp2_alt_2,
    formData.cp3_mobile_1, formData.cp3_mobile_2, formData.cp3_alt_1, formData.cp3_alt_2,
    formData.business_gst, isEditMode, runLiveDuplicateCheck, safeNormPhone10
  ]);

  // Entry-time Business Name (company) duplicate check so employees know on the very first Business field
  useEffect(() => {
    if (isEditMode || typeof supabase?.from !== 'function') return;
    const rawComp = String(formData.company || '').trim();
    if (rawComp.length < 4) {
      setCompanyDuplicateInfo(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const sanitizedSearch = rawComp.replace(/[%_,()]/g, ' ').replace(/\s+/g, ' ').trim();
        if (sanitizedSearch.length < 4) {
          if (!cancelled) setCompanyDuplicateInfo(null);
          return;
        }
        const selfId = currentDraftId || formData.id;
        let q = supabase
          .from('leads')
          .select('id, lead_ref_id, company, name, phone, business_contact_1, city_name, district_name, status, created_by, entry_by, assigned_to')
          .is('registration_deleted_at', null)
          .neq('status', 'DRAFT')
          .ilike('company', `%${sanitizedSearch}%`)
          .limit(5);
        if (selfId) q = q.neq('id', selfId);
        const { data } = await q;
        if (cancelled) return;
        const normTarget = rawComp.toLowerCase().replace(/[^a-z0-9]/g, '');
        const match = (data || []).find(r => {
          const cand = String(r.company || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          return cand && (cand === normTarget || (normTarget.length >= 6 && (cand.includes(normTarget) || normTarget.includes(cand))));
        });
        if (match) {
          let assignedName = match.assigned_to || 'Unassigned';
          if (match.assigned_to && teamMembers?.length > 0) {
            const m = teamMembers.find(tm => tm.user_id === match.assigned_to || tm.id === match.assigned_to);
            if (m) assignedName = m.emp_name || m.email || match.assigned_to;
          }
          setCompanyDuplicateInfo({
            id: match.id,
            lead_ref_id: match.lead_ref_id || match.id,
            company: match.company,
            name: match.name,
            contact: String(match.business_contact_1 || match.phone || '').trim(),
            location: [match.city_name, match.district_name].filter(Boolean).join(', '),
            status: match.status || 'Active',
            assigned_to: assignedName,
            created_by: match.created_by || match.entry_by || 'Staff'
          });
        } else {
          setCompanyDuplicateInfo(null);
        }
      } catch (_) {
        if (!cancelled) setCompanyDuplicateInfo(null);
      }
    }, 220);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [formData.company, isEditMode, supabase, currentDraftId, formData.id, teamMembers]);

  const toggleSection = (section) => {
    setExpandedSections(prev => ({ ...prev, [section]: !prev[section] }));
  };

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submittingRef.current) return;

    // Awaited fresh duplicate check right on submit so rapid paste+submit never slips past debounce
    let activeDup = duplicateInfo;
    if (!isEditMode && !activeDup) {
      activeDup = await runLiveDuplicateCheck();
    }

    let adminDuplicateOverride = false;
    // Block non-admins on confirmed registered duplicate; allow explicit Admin override
    if (!isEditMode && activeDup) {
      const alertSummary =
        `⚠️ Duplicate Lead Alert!\n\nA lead with matching ${activeDup.matchedOn} (${activeDup.matchVal}) is already registered:\n\n` +
        `• Company: ${activeDup.company || 'N/A'}\n` +
        `• Name: ${activeDup.name || 'N/A'}\n` +
        `• Lead ID: #${activeDup.lead_ref_id || activeDup.id}\n` +
        `• Status: ${activeDup.status || 'New'}\n` +
        `• Created By: ${activeDup.created_by}\n` +
        `• Entry By: ${activeDup.entry_by}\n` +
        `• Assigned To: ${activeDup.assigned_to}`;
      if (activeDup.isRegisteredReport && !isRegistrationAdmin) {
        alert(`${alertSummary}\n\n🚫 Duplicate registration is blocked. Please open/update existing Lead #${activeDup.lead_ref_id || activeDup.id} instead.`);
        return;
      }
      const proceed = window.confirm(`${alertSummary}\n\n${isRegistrationAdmin ? '[Admin Override] ' : ''}Do you still want to register this duplicate lead?`);
      if (!proceed) {
        return;
      }
      adminDuplicateOverride = isRegistrationAdmin;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const actor = normalizeEmployeeName(user?.email?.split('@')[0] || 'Unknown', teamMembers);
      
      const rawNormalized = normalizeLeadRecord({
        ...formData
      }, teamMembers);

      if (isEditMode && initialData) {
        // UPDATE MODE: Strictly sanitize against valid database columns
        const cleanPayload = sanitizeLeadPayloadForDb(rawNormalized, true);

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const check = canPerformOfflineAction('clientRegistration');
          if (!check.allowed) {
            alert(check.reason);
            setIsSubmitting(false);
            return;
          }
          const updatedLeadObj = { ...initialData, ...cleanPayload };
          await enqueueOfflineAction('update', 'lead', { ...cleanPayload, id: initialData.id });
          alert('⚡ Offline Mode: Device is offline. Client updates saved to device storage! They will sync to cloud when connected.');
          if (onRegistrationSuccess) onRegistrationSuccess(updatedLeadObj);
          if (onClose) onClose();
        } else {
          try {
            // Dynamic column healing loop (strips non-existent columns if schema cache differs)
            let updateError = null;
            for (let attempt = 0; attempt < 4; attempt++) {
              if (Object.keys(cleanPayload).length === 0) break;
              const { error } = await supabase.from('leads').update(cleanPayload).eq('id', initialData.id);
              if (!error) {
                updateError = null;
                break;
              }
              const match = error.message && error.message.match(/Could not find the '([^']+)' column/i);
              if (match && match[1] && cleanPayload[match[1]] !== undefined) {
                console.warn(`Removing invalid column '${match[1]}' and retrying update...`);
                delete cleanPayload[match[1]];
                updateError = error;
              } else {
                updateError = error;
                break;
              }
            }
            if (updateError) throw updateError;

            const updatedLeadObj = { ...initialData, ...cleanPayload };
            const statusChanged = cleanPayload.status && cleanPayload.status !== initialData.status;
            const cleanOldStatus = (!initialData.status || initialData.status === 'None' || initialData.status.toLowerCase() === 'new' || initialData.status.toLowerCase() === 'pending') 
              ? '01 - New Stage' 
              : initialData.status;
            const noteText = statusChanged 
              ? `Status changed from ${cleanOldStatus} to ${cleanPayload.status}`
              : 'Client Profile was updated.';

            await supabase.from('lead_notes').insert([{
              lead_id: initialData.id,
              note_text: noteText,
              created_by: actor
            }]);
            
            try {
              await logAuditAction('Update Lead', `Updated Lead ID: ${initialData.id} (${cleanPayload.company || cleanPayload.name || 'Unknown'})`);
            } catch(e) { console.error('Audit Log failed', e); }
            
            showSyncToast('✅ Saved to Supabase: Client updated successfully!', 'success', 3500);
            alert('Client Updated Successfully!');
            if (onRegistrationSuccess) onRegistrationSuccess(updatedLeadObj);
            if (onClose) onClose();
          } catch (netErr) {
            console.error('Lead update error:', netErr);
            const isRealOffline = (typeof navigator !== 'undefined' && !navigator.onLine) ||
              (netErr && (
                netErr.name === 'TypeError' ||
                /failed to fetch|network\s*error|load\s*failed/i.test(netErr.message || '')
              ));

            if (isRealOffline) {
              const check = canPerformOfflineAction('clientRegistration');
              if (!check.allowed) {
                showSyncToast(check.reason, 'error', 6000);
                alert(check.reason);
                setIsSubmitting(false);
                return;
              }
              const updatedLeadObj = { ...initialData, ...cleanPayload };
              await enqueueOfflineAction('update', 'lead', { ...cleanPayload, id: initialData.id });
              showSyncToast('⚡ Offline: Client update saved in Sync Center & auto-syncing!', 'info', 5000);
              alert('⚡ Offline Mode: Device is offline. Client updates saved to device storage! They will sync to cloud when connected.');
              if (onRegistrationSuccess) onRegistrationSuccess(updatedLeadObj);
              if (onClose) onClose();
            } else {
              showSyncToast(`❌ Failed to update client: ${netErr.message || 'Database error'}`, 'error', 6000);
              alert(`Failed to update client: ${netErr.message || 'Database error occurred'}`);
              setIsSubmitting(false);
              return;
            }
          }
        }
      } else if (currentDraftId) {
        const draftPayload = { ...rawNormalized, id: currentDraftId, fromSavedDraft: true,
          ...(adminDuplicateOverride ? { allowDuplicateOverride: true } : {}),
          status: registrationStatus(rawNormalized.status, tenantLeadStatuses[0]) };
        const queueSubmission = async () => {
          const check = canPerformOfflineAction('clientRegistration');
          if (!check.allowed) throw new Error(check.reason);
          const queued = await enqueueOfflineAction('submit', 'registration_lifecycle', { ...draftPayload, userCompany, actor });
          if (!queued) throw new Error('Could not save submission on this device. Your draft has been preserved.');
          showSyncToast('Submission queued safely on this device. Lead Registered Report and Lead Data will update after cloud sync.', 'info', 6000);
        };
        if (!navigator.onLine) {
          await queueSubmission();
          return;
        }
        let result;
        try {
          result = await submitClientRegistrationAndSync(draftPayload, draftPayload.our_company || userCompany, actor);
        } catch (error) {
          if (!navigator.onLine || /failed to fetch|network\s*error|load\s*failed/i.test(error.message || '')) {
            await queueSubmission();
            return;
          }
          throw error;
        }
        if (!result?.success || !result.lead || result.lead.status === 'DRAFT') {
          throw new Error(result?.error || 'Submission was not confirmed. Your draft has been preserved.');
        }
        const committed = result.lead;
        await upsertLeadsLocally([committed]);
        await cacheRegistrationChange(committed);
        setDraftsList(previous => previous.filter(draft => draft.id !== currentDraftId));
        setCurrentDraftId(null);
        setFormData(previous => Object.fromEntries(Object.keys(previous).map(key => [key,
          key === 'our_company' ? defaultWorkspaceCompany : key === 'status' ? registrationStatus('', tenantLeadStatuses[0])
            : key === 'entry_by' ? currentActor || userName : key === 'lead_date' ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date()) : ''
        ])));
        notifyRegistrationChanged(committed);
        window.dispatchEvent(new CustomEvent('crm_leads_imported', { detail: [committed] }));
        if (onRegistrationSuccess) onRegistrationSuccess(committed);
        showSyncToast('Lead submitted successfully. Lead Registered Report and Lead Data updated.', 'success', 5000);
      } else {
        // INSERT MODE
        rawNormalized.status = registrationStatus(rawNormalized.status, tenantLeadStatuses[0]);
        rawNormalized.created_by = actor;
        const cleanPayload = sanitizeLeadPayloadForDb(rawNormalized, false);
        delete cleanPayload.id; // Guarantee fresh UUID and zero leads_pkey collision

        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const check = canPerformOfflineAction('clientRegistration');
          if (!check.allowed) {
            alert(check.reason);
            setIsSubmitting(false);
            return;
          }
          // Device is offline - queue directly to IndexedDB
          await enqueueOfflineAction('create', 'lead', cleanPayload);
          alert('⚡ Offline Mode: Client saved safely to device disk! It will automatically sync to cloud once internet is connected.');
          if (onRegistrationSuccess) onRegistrationSuccess();
        } else {
          try {
            let insertedData = null;
            let insertError = null;
            for (let attempt = 0; attempt < 4; attempt++) {
              const { data, error } = await supabase.from('leads').insert([cleanPayload]).select();
              if (!error) {
                insertedData = data;
                insertError = null;
                break;
              }
              // If duplicate pkey (23505), strip id and retry with Postgres auto-generated UUID
              if (error.code === '23505' && cleanPayload.id) {
                console.warn('Duplicate lead id detected, stripping id and retrying insert with fresh UUID...');
                delete cleanPayload.id;
                insertError = error;
                continue;
              }
              const match = error.message && error.message.match(/Could not find the '([^']+)' column/i);
              if (match && match[1] && cleanPayload[match[1]] !== undefined) {
                console.warn(`Removing invalid column '${match[1]}' and retrying insert...`);
                delete cleanPayload[match[1]];
                insertError = error;
              } else {
                insertError = error;
                break;
              }
            }
            if (insertError) throw insertError;
            
            let finalNewLeadObj = null;
            if (insertedData && insertedData.length > 0) {
              const newLead = insertedData[0];
              // Get the total count of leads to calculate the stable 15-digit Lead ID
              const { count } = await supabase.from('leads').select('*', { count: 'exact', head: true });
              const d = new Date(newLead.created_at || new Date());
              const dateStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d).replace(/-/g, '');
              const seq = String(count).padStart(7, '0');
              const newFormattedId = dateStr + seq;
              
              // Save the persistent ID back to the database
              await supabase.from('leads').update({ lead_ref_id: newFormattedId }).eq('id', newLead.id);
              
              const regNote = {
                lead_id: newLead.id,
                note_text: 'Client Registration Form Submitted',
                created_by: actor,
                created_at: new Date().toISOString()
              };
              await supabase.from('lead_notes').insert([regNote]);
              
              try {
                await logAuditAction('Create Lead', `Created New Lead: ${cleanPayload.company || cleanPayload.name || 'Unknown'}`);
              } catch(e) { console.error('Audit Log failed', e); }

              if (newLead?.assigned_to) {
                notifyAssignedLead({
                  leadId: newLead.id,
                  leadRefId: newFormattedId,
                  company: newLead.company || cleanPayload.company,
                  name: newLead.name || cleanPayload.name,
                  phone: newLead.phone || cleanPayload.phone,
                  assignedTo: newLead.assigned_to,
                  assignedBy: actor
                }).catch(() => {});
              }

              finalNewLeadObj = {
                ...newLead,
                lead_ref_id: newFormattedId,
                lead_notes: [regNote]
              };
              await upsertLeadsLocally([finalNewLeadObj]);
            }
            
            if (finalNewLeadObj) {
              try {
                const syncResult = await submitClientRegistrationAndSync(
                  { ...finalNewLeadObj, _clientNoteLogged: true, _skipServerDuplicateGuard: true },
                  finalNewLeadObj.our_company || cleanPayload.our_company || '',
                  actor
                );
                if (syncResult?.success && syncResult.lead) {
                  finalNewLeadObj = { ...finalNewLeadObj, ...syncResult.lead };
                  await upsertLeadsLocally([finalNewLeadObj]);
                } else console.warn('Secondary registration sync notice:', syncResult?.error);
              } catch (syncErr) {
                console.warn('Secondary registration sync notice:', syncErr);
              }
            }
            
            showSyncToast('✅ Saved to Supabase: Lead registered successfully!', 'success', 3500);
            alert('Lead Registered Successfully! (Saved to Lead Registered Report & Lead Data)');
            if (onRegistrationSuccess) onRegistrationSuccess(finalNewLeadObj);
            if (finalNewLeadObj) {
              window.dispatchEvent(new CustomEvent('crm_leads_imported', { detail: [finalNewLeadObj] }));
            }
          } catch (netErr) {
            console.error('Lead insert error:', netErr);
            const isRealOffline = (typeof navigator !== 'undefined' && !navigator.onLine) ||
              (netErr && (
                netErr.name === 'TypeError' ||
                /failed to fetch|network\s*error|load\s*failed/i.test(netErr.message || '')
              ));

            if (isRealOffline) {
              const check = canPerformOfflineAction('clientRegistration');
              if (!check.allowed) {
                showSyncToast(check.reason, 'error', 6000);
                alert(check.reason);
                setIsSubmitting(false);
                return;
              }
              await enqueueOfflineAction('create', 'lead', cleanPayload);
              showSyncToast('⚡ Offline: Client saved safely in Sync Center & auto-syncing!', 'info', 5000);
              alert('⚡ Offline Mode: Device is offline. Client saved safely to device storage! It will sync to cloud when connected.');
              if (onRegistrationSuccess) onRegistrationSuccess();
            } else {
              showSyncToast(`❌ Failed to register client: ${netErr.message || 'Database error'}`, 'error', 6000);
              alert(`Failed to register client: ${netErr.message || 'Database error occurred'}`);
              setIsSubmitting(false);
              return;
            }
          }
        }
        
        // Reset form (keeping defaults)
        setFormData(prev => ({
          ...prev,
          source_name: '', entry_by: currentActor || userName || '', assigned_to: currentActor || userName || '', business_type: '', business_gst: '', company: '', priority: '', our_company: defaultWorkspaceCompany,
          business_contact_1: '', business_contact_2: '', business_alt_1: '', business_alt_2: '',
          business_email_1: '', business_email_2: '', business_alt_email_1: '', business_alt_email_2: '',
          name: '', phone: '', cp1_mobile_2: '', cp1_alt_1: '', cp1_alt_2: '', email: '', cp1_email_2: '',
          cp2_name: '', cp2_mobile_1: '', cp2_mobile_2: '', cp2_alt_1: '', cp2_alt_2: '', cp2_email_1: '', cp2_email_2: '',
          cp3_name: '', cp3_mobile_1: '', cp3_mobile_2: '', cp3_alt_1: '', cp3_alt_2: '', cp3_email_1: '', cp3_email_2: '',
          state_name: '', district_name: '', pin_code: '', city_name: '', sales_target_location_id: '', tehsil_name: '', block_name: '', address: '',
          requirement: '', investment: '', buying_timeline: ''
        }));
        window.scrollTo(0, 0);
      }

    } catch (err) {
      console.error(err);
      alert('Error saving client: ' + err.message);
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDownloadTemplate = async () => {
    try {
      const ExcelJS = (await import('exceljs')).default;
      const { saveAs } = await import('file-saver');

      // Ensure teamMembers is loaded even if clicked immediately on page load
      let currentMembers = teamMembers;
      if (!currentMembers || currentMembers.length === 0) {
        if (propTeamMembers && propTeamMembers.length > 0) {
          currentMembers = propTeamMembers;
        } else {
          try {
            const fetched = await getTeamMembers();
            if (fetched && Array.isArray(fetched) && fetched.length > 0) {
              currentMembers = fetched;
              setTeamMembers(fetched);
            }
          } catch (e) {
            console.warn("Could not pre-fetch team members for template:", e);
          }
        }
      }

      const activeMemberNames = (currentMembers || [])
        .filter(m => m.emp_name && (m.emp_status === 'Active' || (!m.emp_status && m.role !== 'customer')))
        .map(m => String(m.emp_name).replace(/,/g, '').trim())
        .filter(Boolean);

      const currentBusinessTypes = (businessTypes && businessTypes.length > 0) ? businessTypes : DEFAULT_BUSINESS_TYPES;
      const investmentRanges = ['Below 1 Lakh', '1 Lakh - 5 Lakh', '5 Lakh - 10 Lakh', '10 Lakh - 25 Lakh', '25 Lakh - 50 Lakh', 'Above 50 Lakh'];
      const timelines = ['Immediate', 'Within 7 Days', 'Within 15 Days', 'Within 30 Days', 'Within 60 Days', 'After 60 Days', 'Not Decided'];

      // Fetch fresh Location Master States & Districts from DB
      let locStates = INDIAN_STATES;
      let locDistMap = INDIAN_DISTRICTS_MAP;
      try {
        const locRes = await getLocationMasterHierarchyCentral();
        if (locRes && locRes.states && locRes.states.length > 0) {
          locStates = locRes.states;
          locDistMap = locRes.stateDistrictMap;
        }
      } catch (locErr) {
        console.warn("Location master fetch notice, falling back to static locations:", locErr);
      }

      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Client Registration');

      // Create a hidden lookup sheet to store full lists.
      // This eliminates Excel's 255-character inline formula limit so all 190+ employees appear in dropdowns without errors.
      const listSheet = workbook.addWorksheet('Lists');
      listSheet.state = 'hidden';

      // Column A: Assigned To (Employees)
      listSheet.getCell('A1').value = 'Assigned To';
      activeMemberNames.forEach((name, idx) => {
        listSheet.getCell(`A${idx + 2}`).value = name;
      });

      // Column B: Client Statuses
      listSheet.getCell('B1').value = 'Client Status';
      clientStatuses.forEach((st, idx) => {
        listSheet.getCell(`B${idx + 2}`).value = st;
      });

      // Column C: Lead Sources
      listSheet.getCell('C1').value = 'Lead Source';
      sources.forEach((src, idx) => {
        listSheet.getCell(`C${idx + 2}`).value = src;
      });

      // Column D: Priorities
      listSheet.getCell('D1').value = 'Lead Priority';
      priorities.forEach((p, idx) => {
        listSheet.getCell(`D${idx + 2}`).value = p;
      });

      // Column E: Business Types
      listSheet.getCell('E1').value = 'Business Type';
      currentBusinessTypes.forEach((b, idx) => {
        listSheet.getCell(`E${idx + 2}`).value = b;
      });

      // Column F: Investments
      listSheet.getCell('F1').value = 'Investment';
      investmentRanges.forEach((inv, idx) => {
        listSheet.getCell(`F${idx + 2}`).value = inv;
      });

      // Column G: Timelines
      listSheet.getCell('G1').value = 'Timeline';
      timelines.forEach((t, idx) => {
        listSheet.getCell(`G${idx + 2}`).value = t;
      });

      // Column H: Data Statuses
      const dataStatuses = ['Saved Drafts', 'Partial Confirmed', 'Verified Data'];
      listSheet.getCell('H1').value = 'Data Status';
      dataStatuses.forEach((ds, idx) => {
        listSheet.getCell(`H${idx + 2}`).value = ds;
      });

      // Column I: Lead Statuses (Dynamic Tenant Pipeline Stages)
      listSheet.getCell('I1').value = 'Lead Status';
      tenantLeadStatuses.forEach((ls, idx) => {
        listSheet.getCell(`I${idx + 2}`).value = ls;
      });

      // Column J: States (Location Master)
      listSheet.getCell('J1').value = 'State';
      locStates.forEach((st, idx) => {
        listSheet.getCell(`J${idx + 2}`).value = st;
      });

      // Column K: Master Location Names (Sales Target Locations)
      let masterLocNames = [];
      try {
        const locRes = await getSalesTargetLocations({
          tenantId: userCompany || undefined,
          branchCode: adminCompanyFilter || 'All'
        });
        if (locRes?.locations?.length > 0) {
          masterLocNames = Array.from(new Set(locRes.locations.map(l => l.location_name).filter(Boolean))).sort();
        }
      } catch (_) {}
      listSheet.getCell('K1').value = 'Location Name';
      masterLocNames.forEach((ln, idx) => {
        listSheet.getCell(`K${idx + 2}`).value = ln;
      });

      const headers = IMPORT_FIELDS.map(f => f.label);
      sheet.addRow(headers);
      
      // Style headers
      sheet.getRow(1).font = { bold: true };
      sheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE0E0E0' } };
      
      // Set column widths
      sheet.columns.forEach(column => { column.width = 22; });

      // Add Sample Data Rows
      const dynamicSampleRows = getDynamicSampleData();
      dynamicSampleRows.forEach(row => {
        sheet.addRow(row);
      });

      // Create Defined Names for workbook to ensure 100% universal dropdown compatibility in Excel, Google Sheets, & LibreOffice
      if (activeMemberNames.length > 0) {
        workbook.definedNames.add(`Lists!$A$2:$A$${activeMemberNames.length + 1}`, 'AssignedToEmployees');
      }
      if (clientStatuses.length > 0) {
        workbook.definedNames.add(`Lists!$B$2:$B$${clientStatuses.length + 1}`, 'ClientStatuses');
      }
      if (sources.length > 0) {
        workbook.definedNames.add(`Lists!$C$2:$C$${sources.length + 1}`, 'LeadSources');
      }
      if (priorities.length > 0) {
        workbook.definedNames.add(`Lists!$D$2:$D$${priorities.length + 1}`, 'LeadPriorities');
      }
      if (businessTypes.length > 0) {
        workbook.definedNames.add(`Lists!$E$2:$E$${businessTypes.length + 1}`, 'BusinessTypes');
      }
      if (investmentRanges.length > 0) {
        workbook.definedNames.add(`Lists!$F$2:$F$${investmentRanges.length + 1}`, 'InvestmentRanges');
      }
      if (timelines.length > 0) {
        workbook.definedNames.add(`Lists!$G$2:$G$${timelines.length + 1}`, 'TimelineRanges');
      }
      workbook.definedNames.add(`Lists!$H$2:$H$${dataStatuses.length + 1}`, 'DataStatuses');
      if (tenantLeadStatuses.length > 0) {
        workbook.definedNames.add(`Lists!$I$2:$I$${tenantLeadStatuses.length + 1}`, 'LeadStatuses');
      }
      if (locStates.length > 0) {
        workbook.definedNames.add(`Lists!$J$2:$J$${locStates.length + 1}`, 'IndianStates');
      }
      if (masterLocNames.length > 0) {
        workbook.definedNames.add(`Lists!$K$2:$K$${masterLocNames.length + 1}`, 'MasterLocationNames');
      }

      // Hidden Worksheet: DistrictLists for Dependent District Dropdowns based on Selected State
      const distSheet = workbook.addWorksheet('DistrictLists');
      distSheet.state = 'hidden';

      const getExcelColLetter = (col) => {
        let letter = '';
        while (col > 0) {
          const mod = (col - 1) % 26;
          letter = String.fromCharCode(65 + mod) + letter;
          col = Math.floor((col - mod) / 26);
        }
        return letter;
      };

      let distColIdx = 1;
      locStates.forEach(state => {
        const safeName = String(state).trim().replace(/\s+/g, '_');
        const districts = locDistMap[state] || [];
        const colLetter = getExcelColLetter(distColIdx);
        distSheet.getCell(`${colLetter}1`).value = safeName;
        districts.forEach((d, dIdx) => {
          distSheet.getCell(`${colLetter}${dIdx + 2}`).value = d;
        });
        if (districts.length > 0) {
          workbook.definedNames.add(`DistrictLists!$${colLetter}$2:$${colLetter}$${districts.length + 1}`, safeName);
        }
        distColIdx++;
      });

      // Add Data Validation Dropdowns for rows 2 to 500 across all dropdown columns
      // Our Company Name (Column 2 -> B)
      const allowedCompanies = availableBranches.length > 0
        ? Array.from(new Set(availableBranches.map(br => (br.legacy_code && ['NSMLR', 'NSTLP'].includes(br.legacy_code)) ? br.legacy_code : (br.branch_name || br.company))))
        : (isSwanWorkspace ? ['NSMLR', 'NSTLP'] : [userCompany || 'SuPuja Creations']);
      sheet.dataValidations.add('B2:B500', {
        type: 'list',
        allowBlank: true,
        formulae: [`"${allowedCompanies.join(',')}"`]
      });

      // Lead Source (Column 3 -> C)
      if (sources.length > 0) {
        sheet.dataValidations.add('C2:C500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=LeadSources']
        });
      }

      // Entry By (Column 5 -> E)
      if (activeMemberNames.length > 0) {
        sheet.dataValidations.add('E2:E500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=AssignedToEmployees']
        });
      }

      // Assigned To (Column 6 -> F)
      if (activeMemberNames.length > 0) {
        sheet.dataValidations.add('F2:F500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=AssignedToEmployees']
        });
      }

      // Client Status (Column 7 -> G)
      if (clientStatuses.length > 0) {
        sheet.dataValidations.add('G2:G500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=ClientStatuses']
        });
      }

      // Lead Priority Type (Column 8 -> H)
      if (priorities.length > 0) {
        sheet.dataValidations.add('H2:H500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=LeadPriorities']
        });
      }

      // Lead Status (Column 9 -> I)
      if (tenantLeadStatuses.length > 0) {
        sheet.dataValidations.add('I2:I500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=LeadStatuses']
        });
      }

      // Business Type (Column 11 -> K)
      if (businessTypes.length > 0) {
        sheet.dataValidations.add('K2:K500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=BusinessTypes']
        });
      }

      // State (Column 42 -> AP)
      if (locStates.length > 0) {
        sheet.dataValidations.add('AP2:AP500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=IndianStates']
        });
      }

      // District (Column 43 -> AQ, Dependent Dropdown dynamically resolved by State in AP)
      sheet.dataValidations.add('AQ2:AQ500', {
        type: 'list',
        allowBlank: true,
        formulae: ['=INDIRECT(SUBSTITUTE(AP2," ","_"))']
      });

      // Location Name (Sales Target Location Master, non-blocking)
      if (masterLocNames.length > 0) {
        const locColIdx = IMPORT_FIELDS.findIndex(f => f.key === 'city_name') + 1;
        if (locColIdx > 0) {
          const locColLetter = getExcelColLetter(locColIdx);
          sheet.dataValidations.add(`${locColLetter}2:${locColLetter}500`, {
            type: 'list',
            allowBlank: true,
            formulae: ['=MasterLocationNames'],
            errorStyle: 'information'
          });
        }
      }

      // Investment (Column 50 -> AX)
      if (investmentRanges.length > 0) {
        sheet.dataValidations.add('AX2:AX500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=InvestmentRanges']
        });
      }

      // Buying Timeline (Column 51 -> AY)
      if (timelines.length > 0) {
        sheet.dataValidations.add('AY2:AY500', {
          type: 'list',
          allowBlank: true,
          formulae: ['=TimelineRanges']
        });
      }

      // Data Status (Column 52 -> AZ)
      sheet.dataValidations.add('AZ2:AZ500', {
        type: 'list',
        allowBlank: true,
        formulae: ['=DataStatuses']
      });

      const buffer = await workbook.xlsx.writeBuffer();
      saveAs(new Blob([buffer]), 'Lead_Registration_Template.xlsx');
    } catch (err) {
      console.error("Error generating Excel template:", err);
      alert("Could not generate Excel template: " + err.message);
    }
  };

  const handleDownloadCsvTemplate = async () => {
    try {
      const { saveAs } = await import('file-saver');
      const headers = IMPORT_FIELDS.map(f => f.label);
      const dynamicSampleRows = getDynamicSampleData();
      
      const csvRowsList = [
        headers.join(','),
        ...dynamicSampleRows.map(row => row.map(val => `"${String(val).replace(/"/g, '""')}"`).join(','))
      ];
      const csvContent = csvRowsList.join('\n') + '\n';
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      saveAs(blob, 'Lead_Registration_Template.csv');
    } catch (err) {
      console.error("Error generating CSV template:", err);
      alert("Could not generate CSV template.");
    }
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      let headers = [];
      let rows = [];

      if (file.name.endsWith('.xlsx') || file.name.endsWith('.xls')) {
        const ExcelJS = (await import('exceljs')).default;
        const workbook = new ExcelJS.Workbook();
        const arrayBuffer = await file.arrayBuffer();
        await workbook.xlsx.load(arrayBuffer);
        const worksheet = workbook.worksheets[0];
        
        const worksheetHeaders = [];
        worksheet.getRow(1).eachCell((cell, colNumber) => {
          worksheetHeaders[colNumber] = cell.value ? String(cell.value).trim() : '';
        });
        headers = worksheetHeaders.filter(Boolean);

        worksheet.eachRow((row, rowNumber) => {
          if (rowNumber === 1) return; // skip header
          const rowData = {};
          row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const header = worksheetHeaders[colNumber];
            if (header) {
              let val = cell.value;
              if (val instanceof Date) {
                val = val.toISOString().split('T')[0];
              } else if (val && typeof val === 'object' && val.text) {
                val = val.text;
              }
              rowData[header] = val ? String(val).trim() : '';
            }
          });
          if (Object.values(rowData).some(v => v !== '')) {
            rows.push(rowData);
          }
        });
      } else {
        const csvText = await file.text();
        const Papa = (await import('papaparse')).default;
        const result = Papa.parse(csvText, { header: true, skipEmptyLines: true });
        headers = result.meta.fields || Object.keys(result.data[0] || {});
        rows = result.data;
      }

      if (rows.length === 0) {
        alert("The selected file is empty!");
        return;
      }

      setImportFile(file);
      setCsvHeaders(headers);
      setCsvRows(rows);
      
      // Auto detect mapping
      const newMapping = {};
      IMPORT_FIELDS.forEach(field => {
        const match = headers.find(h => {
          const cleanHeader = String(h).trim().toLowerCase().replace(/[\s_-]/g, '');
          const cleanLabel = field.label.toLowerCase().replace(/[\s_-]/g, '');
          const cleanKey = field.key.toLowerCase().replace(/[\s_-]/g, '');
          const cleanStandards = field.standardHeaders.map(s => s.toLowerCase().replace(/[\s_-]/g, ''));
          
          return cleanHeader === cleanLabel || cleanHeader === cleanKey || cleanStandards.includes(cleanHeader);
        });
        newMapping[field.key] = match || '';
      });
      setMapping(newMapping);
      
      setImporterStep('mapping');
      setShowImporter(true);
    } catch (err) {
      console.error(err);
      alert('Error parsing file: ' + err.message);
    } finally {
      e.target.value = null; // Clear file input
    }
  };

  const handleProceedToPreview = async () => {
    // Check if at least one contact field or GST is mapped
    const hasContactMapped = ALL_CONTACT_KEYS.some(k => mapping[k]) || mapping['business_gst'];
    if (!hasContactMapped) {
      if (!confirm("Warning: You have not mapped any Contact/Mobile Number or Business GST. Duplicate checking will be skipped and all rows will be marked ready. Do you want to proceed?")) {
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      const actor = user?.email?.split('@')[0] || 'Unknown';

      const formatCsvDate = (dateStr) => {
        if (!dateStr) return new Date().toISOString().split('T')[0];
        const cleanStr = String(dateStr).trim();
        const parts = cleanStr.split('-');
        if (parts.length === 3 && parts[0].length <= 2 && parts[2].length === 4) {
          return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
        }
        const slashParts = cleanStr.split('/');
        if (slashParts.length === 3 && slashParts[0].length <= 2 && slashParts[2].length === 4) {
          return `${slashParts[2]}-${slashParts[1].padStart(2, '0')}-${slashParts[0].padStart(2, '0')}`;
        }
        return cleanStr;
      };

      // Map rows based on current mapping configuration
      const mapped = csvRows.map((row, idx) => {
        const leadObj = { _rowNum: idx + 1 };
        IMPORT_FIELDS.forEach(field => {
          const csvHeader = mapping[field.key];
          leadObj[field.key] = csvHeader ? (row[csvHeader] || '') : '';
        });
        
        // Special formatting
        leadObj.lead_date = formatCsvDate(leadObj.lead_date);
        if (!leadObj.status) leadObj.status = 'None';
        leadObj.created_by = actor;
        
        // Resolve assigned_to to team member ID (UUID)
        if (leadObj.assigned_to) {
          leadObj.assigned_to = resolveTeamMemberId(leadObj.assigned_to, teamMembers);
        } else {
          leadObj.assigned_to = null;
        }
        
        return leadObj;
      });

      let ready = [];
      let duplicatesList = [];
      let alreadyInReportList = [];
      let potentialMatchesList = [];

      if (hasContactMapped) {
        // Query database for duplicates across all 16 contact columns & business_gst
        const selectFields = [
          'id',
          'lead_ref_id',
          'name',
          'company',
          'business_gst',
          'status',
          'entry_by',
          'created_by',
          'created_at',
          'state_name',
          'district_name',
          'city_name',
          ...ALL_CONTACT_KEYS
        ].join(', ');

        let existingLeads = [];
        let fetchPage = 0;
        while (true) {
          const { data: pageData, error: fetchErr } = await supabase
            .from('leads')
            .select(selectFields)
            .is('registration_deleted_at', null)
            .range(fetchPage * 1000, (fetchPage + 1) * 1000 - 1);
          
          if (fetchErr) throw fetchErr;
          if (pageData && pageData.length > 0) {
            existingLeads = [...existingLeads, ...pageData];
          }
          if (!pageData || pageData.length < 1000) break;
          fetchPage++;
        }
        
        // Build normalized lookup maps from database
        const existingPhonesMap = new Map(); // normalized 10-digit -> { lead_ref_id, company, status, entry_by, isRegisteredReport, field }
        const existingGSTMap = new Map();    // uppercase GSTIN -> { lead_ref_id, company, status, entry_by, isRegisteredReport }
        const locationCandidatesMap = new Map(); // "state_district" -> array of lead objects
        const companyPrefixMap = new Map();     // "first3Letters" -> array of lead objects

        existingLeads.forEach(l => {
          const isRegistered = l.status !== 'DRAFT';
          ALL_CONTACT_KEYS.forEach(col => {
            const p10 = normalizePhoneTo10(l[col]);
            if (p10 && p10.length >= 7 && !existingPhonesMap.has(p10)) {
              existingPhonesMap.set(p10, {
                lead_ref_id: l.lead_ref_id || l.id,
                company: l.company || l.name || 'Existing Lead',
                status: l.status || 'Active',
                entry_by: l.entry_by || l.created_by || 'Staff',
                isRegisteredReport: isRegistered,
                field: col
              });
            }
          });
          if (l.business_gst && String(l.business_gst).trim().length >= 8) {
            const cleanGST = String(l.business_gst).trim().toUpperCase();
            if (!existingGSTMap.has(cleanGST)) {
              existingGSTMap.set(cleanGST, {
                lead_ref_id: l.lead_ref_id || l.id,
                company: l.company || l.name || 'Existing Lead',
                status: l.status || 'Active',
                entry_by: l.entry_by || l.created_by || 'Staff',
                isRegisteredReport: isRegistered
              });
            }
          }

          const s = String(l.state_name || '').toLowerCase().trim();
          const d = String(l.district_name || '').toLowerCase().trim();
          if (s || d) {
            const locKey = `${s}_${d}`;
            if (!locationCandidatesMap.has(locKey)) locationCandidatesMap.set(locKey, []);
            locationCandidatesMap.get(locKey).push(l);
          }

          const cleanComp = cleanCorporateName(l.company);
          if (cleanComp && cleanComp.length >= 2) {
            const pfx = cleanComp.substring(0, Math.min(3, cleanComp.length));
            if (!companyPrefixMap.has(pfx)) companyPrefixMap.set(pfx, []);
            companyPrefixMap.get(pfx).push(l);
          }
        });

        // Intra-file tracking maps to detect duplicate rows within the uploaded file itself
        const seenInFilePhones = new Map(); // normalized 10-digit -> rowNum
        const seenInFileGSTs = new Map();   // uppercase GSTIN -> rowNum

        mapped.forEach(row => {
          // Resolve data_status for each row
          const rawDataStatus = (row.data_status || defaultDataStatus || 'Verified Data').trim();
          if (/draft/i.test(rawDataStatus)) {
            row.data_status = 'Saved Drafts';
          } else if (/partial/i.test(rawDataStatus)) {
            row.data_status = 'Partial Confirmed';
          } else {
            row.data_status = 'Verified Data';
          }

          // PRESERVE user's real Lead Status from Excel if provided; only default if empty/None/DRAFT
          if (!row.status || row.status === 'None' || row.status === 'DRAFT' || row.status === 'Partial Confirmed' || row.status === 'Verified Data') {
            row.status = tenantLeadStatuses[0] || '1;01>New Stage>New Lead';
          }

          const rowNumbers = [];
          ALL_CONTACT_KEYS.forEach(col => {
            const val = normalizePhoneTo10(row[col]);
            if (val && val.length >= 7) {
              const fieldLabel = ALL_CONTACT_FIELDS.find(f => f.key === col)?.label || col;
              rowNumbers.push({ col, val, fieldLabel, raw: row[col] });
            }
          });

          const rowGST = row.business_gst ? String(row.business_gst).trim().toUpperCase() : '';

          let dbMatch = null;
          let fileMatch = null;

          for (const item of rowNumbers) {
            if (existingPhonesMap.has(item.val)) {
              dbMatch = {
                type: item.fieldLabel,
                val: item.val,
                details: existingPhonesMap.get(item.val)
              };
              break;
            }
            if (seenInFilePhones.has(item.val)) {
              fileMatch = {
                type: item.fieldLabel,
                val: item.val,
                rowNum: seenInFilePhones.get(item.val)
              };
              break;
            }
          }

          if (!dbMatch && rowGST && rowGST.length >= 8) {
            if (existingGSTMap.has(rowGST)) {
              dbMatch = { type: 'Business GSTIN', val: rowGST, details: existingGSTMap.get(rowGST) };
            } else if (seenInFileGSTs.has(rowGST)) {
              fileMatch = { type: 'Business GSTIN', val: rowGST, rowNum: seenInFileGSTs.get(rowGST) };
            }
          }

          if (dbMatch) {
            row._isDuplicate = true;
            row._matchScore = 100;
            if (dbMatch.details.isRegisteredReport) {
              row._isAlreadyInReport = true;
              row._dupReason = `⚠️ Already in Lead Registered Report! Matches #${dbMatch.details.lead_ref_id} (${dbMatch.details.company}) - Registered by ${dbMatch.details.entry_by}`;
              alreadyInReportList.push(row);
            } else {
              row._dupReason = `Duplicate with existing Draft #${dbMatch.details.lead_ref_id} (${dbMatch.details.company})`;
              duplicatesList.push(row);
            }
          } else if (fileMatch) {
            row._isDuplicate = true;
            row._matchScore = 100;
            row._dupReason = `Duplicate ${fileMatch.type} (${fileMatch.val}) matches Row #${fileMatch.rowNum} in this file`;
            duplicatesList.push(row);
          } else {
            row._isDuplicate = false;

            // Fuzzy Similarity Search against candidate leads
            let bestSim = { score: 0, reason: '' };
            let bestCandidate = null;

            const rowState = String(row.state_name || row.state || '').toLowerCase().trim();
            const rowDist = String(row.district_name || row.district || '').toLowerCase().trim();
            const locKey = `${rowState}_${rowDist}`;
            const cleanRowComp = cleanCorporateName(row.company);
            const pfx = cleanRowComp && cleanRowComp.length >= 2 ? cleanRowComp.substring(0, Math.min(3, cleanRowComp.length)) : '';

            const candidateSet = new Set();
            if (locationCandidatesMap.has(locKey)) {
              locationCandidatesMap.get(locKey).forEach(c => candidateSet.add(c));
            }
            if (pfx && companyPrefixMap.has(pfx)) {
              companyPrefixMap.get(pfx).forEach(c => candidateSet.add(c));
            }

            for (const cand of candidateSet) {
              const sim = calculateLeadSimilarityScore(row, cand);
              if (sim.score > bestSim.score) {
                bestSim = sim;
                bestCandidate = cand;
                if (sim.score >= 95) break;
              }
            }

            row._matchScore = bestSim.score;
            if (bestSim.score >= 50 && bestCandidate) {
              row._isPotentialMatch = true;
              row._matchedRecord = bestCandidate;
              row._matchReason = `${bestSim.score}% Similarity: ${bestSim.reason} with #${bestCandidate.lead_ref_id || bestCandidate.id} (${bestCandidate.company || bestCandidate.name})`;
              row._simDetails = {
                score: bestSim.score,
                reason: bestSim.reason,
                primaryReason: bestSim.primaryReason || bestSim.reason,
                locationReason: bestSim.locationReason || '',
                candRef: bestCandidate.lead_ref_id || bestCandidate.id,
                candName: bestCandidate.company || bestCandidate.name
              };
              potentialMatchesList.push(row);
            } else {
              row._isPotentialMatch = false;
              row._matchScore = 0;
            }

            ready.push(row);
            rowNumbers.forEach(item => seenInFilePhones.set(item.val, row._rowNum));
            if (rowGST && rowGST.length >= 8) seenInFileGSTs.set(rowGST, row._rowNum);
          }
        });
      } else {
        ready = mapped.map(r => {
          const rawDataStatus = (r.data_status || defaultDataStatus || 'Verified Data').trim();
          if (/draft/i.test(rawDataStatus)) {
            r.data_status = 'Saved Drafts';
          } else if (/partial/i.test(rawDataStatus)) {
            r.data_status = 'Partial Confirmed';
          } else {
            r.data_status = 'Verified Data';
          }
          if (!r.status || r.status === 'None' || r.status === 'DRAFT' || r.status === 'Partial Confirmed' || r.status === 'Verified Data') {
            r.status = tenantLeadStatuses[0] || '1;01>New Stage>New Lead';
          }
          r._matchScore = 0;
          return { ...r, _isDuplicate: false };
        });
      }

      setDuplicatesCount(duplicatesList.length);
      setAlreadyInReportImportData(alreadyInReportList);
      setPotentialMatchesImportData(potentialMatchesList);
      setFilteredImportData(ready);
      setDuplicateImportData(duplicatesList);
      setAllMappedData(mapped);
      setPreviewFilterTab('all');
      setPreviewPage(1);
      setPreviewSearch('');
      setImporterStep('preview');
    } catch (err) {
      console.error(err);
      alert("Error checking duplicates: " + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmImport = async () => {
    const totalRowsInFile = csvRows.length || allMappedData.length || (filteredImportData.length + blockedDuplicatesImportData.length);
    if (filteredImportData.length === 0 && blockedDuplicatesImportData.length === 0) {
      alert("No valid new client rows to import.");
      return;
    }

    setIsSubmitting(true);
    const istDateStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date()).replace(/-/g, '');
    const batchRef = `IMP-${istDateStr}-${Math.random().toString(36).slice(2, 6).toUpperCase().padEnd(4, '0')}`;
    const fileName = importFile?.name || 'Bulk_Upload.csv';
    const fileSize = Number(importFile?.size || 0);

    const activeMappingSummary = {};
    IMPORT_FIELDS.forEach(field => {
      if (mapping[field.key]) {
        activeMappingSummary[field.label] = mapping[field.key];
      }
    });

    const duplicatesSummary = (blockedDuplicatesImportData || []).slice(0, 250).map(dup => ({
      row: dup._rowNum || '',
      company: dup.company || dup.name || '',
      name: dup.name || '',
      contact: dup.phone || dup.business_contact_1 || dup.cp1_mobile_2 || dup.business_gst || '',
      gst: dup.business_gst || '',
      category: dup._isAlreadyInReport ? 'Already in Report' : 'Duplicate',
      reason: dup._dupReason || 'Duplicate match found'
    }));

    let currentActorName = currentActor || userName || 'Admin';
    let currentActorEmail = '';

    try {
      const { data: { user } } = await supabase.auth.getUser();
      currentActorEmail = user?.email || '';
      const actor = normalizeEmployeeName(currentActor || userName || user?.email?.split('@')[0] || 'Admin', teamMembers);
      currentActorName = actor;

      const allInsertedLeads = [];
      const failedImportRows = [];

      if (filteredImportData.length > 0) {
        // Pre-fetch active Sales Target Location Master once for O(1) Location Name linking
        const masterLocLookup = new Map();
        try {
          const locRes = await getSalesTargetLocations({ tenantId: userCompany || undefined, branchCode: adminCompanyFilter || 'All' });
          (locRes?.locations || []).forEach(l => {
            const norm = String(l.location_name || '').trim().toLowerCase().replace(/\s+/g, ' ');
            if (norm) {
              const distKey = `${norm}|${String(l.district_name || '').trim().toLowerCase()}`;
              masterLocLookup.set(distKey, l.id);
              if (!masterLocLookup.has(norm)) masterLocLookup.set(norm, l.id);
            }
          });
        } catch (_) {}

        // 1. Fetch current lead count once to generate incremental lead_ref_ids cleanly beforehand
        const { count } = await supabase.from('leads').select('*', { count: 'exact', head: true });
        let currentSeq = count || 0;

        const chunkSize = 200;
        for (let i = 0; i < filteredImportData.length; i += chunkSize) {
          const chunk = filteredImportData.slice(i, i + chunkSize);

          // Strip out internal preview metadata and assign lead_ref_id before inserting
          const preparedChunk = chunk.map((r) => {
            const copy = normalizeLeadRecord({ ...r }, teamMembers);
            delete copy._rowNum;
            delete copy._isDuplicate;
            delete copy._dupReason;
            delete copy._isAlreadyInReport;
            delete copy._matchScore;
            delete copy._isPotentialMatch;
            delete copy._matchedRecord;
            delete copy._matchReason;
            delete copy._simDetails;

            currentSeq++;
            const seq = String(currentSeq).padStart(7, '0');
            copy.lead_ref_id = istDateStr + seq;

            // Resolve assigned_to to valid UUID or null
            if (copy.assigned_to) {
              copy.assigned_to = resolveTeamMemberId(copy.assigned_to, teamMembers);
            } else {
              copy.assigned_to = null;
            }

            if (!copy.entry_by) copy.entry_by = actor;
            if (!copy.created_by) copy.created_by = actor;

            if (!copy.sales_target_location_id && copy.city_name) {
              const normCity = String(copy.city_name).trim().toLowerCase().replace(/\s+/g, ' ');
              const distKey = `${normCity}|${String(copy.district_name || '').trim().toLowerCase()}`;
              const matchedId = masterLocLookup.get(distKey) || masterLocLookup.get(normCity);
              if (matchedId) {
                copy.sales_target_location_id = matchedId;
              }
            }

            if (r.data_status === 'Saved Drafts') {
              copy.status = 'DRAFT';
            } else {
              // Preserve user's real Lead Status from Excel; only default if empty/None/DRAFT
              if (!copy.status || copy.status === 'None' || copy.status === 'DRAFT' || copy.status === 'Verified Data' || copy.status === 'Partial Confirmed') {
                copy.status = tenantLeadStatuses[0] || '1;01>New Stage>New Lead';
              }
            }

            // Convert empty string for dates, timestamps, or UUIDs to null to prevent Postgres syntax errors
            Object.keys(copy).forEach(k => {
              if (copy[k] === '' && (k.endsWith('_date') || k.endsWith('_at') || k.endsWith('timestamp') || k === 'assigned_to')) {
                copy[k] = null;
              }
            });

            return {
              rawRow: r,
              cleanRow: sanitizeLeadPayloadForDb(copy, false)
            };
          });

          let cleanChunk = preparedChunk.map(item => item.cleanRow);
          let { data: insertedRows, error } = await supabase.from('leads').insert(cleanChunk).select();
          if (error && String(error.message || '').includes('sales_target_location_id')) {
            cleanChunk = cleanChunk.map(({ sales_target_location_id, ...rest }) => rest);
            preparedChunk.forEach(item => {
              if (item.cleanRow && 'sales_target_location_id' in item.cleanRow) {
                delete item.cleanRow.sales_target_location_id;
              }
            });
            const retryRes = await supabase.from('leads').insert(cleanChunk).select();
            insertedRows = retryRes.data;
            error = retryRes.error;
          }
          if (error) {
            console.warn(`Batch chunk insert failed at row ${i + 1}, falling back to row-by-row for error isolation:`, error);
            for (let idx = 0; idx < preparedChunk.length; idx++) {
              const item = preparedChunk[idx];
              let { data: singleInserted, error: singleErr } = await supabase
                .from('leads')
                .insert([item.cleanRow])
                .select();
              if (singleErr && String(singleErr.message || '').includes('sales_target_location_id')) {
                const { sales_target_location_id, ...rowWithoutLocId } = item.cleanRow;
                const retrySingle = await supabase.from('leads').insert([rowWithoutLocId]).select();
                singleInserted = retrySingle.data;
                singleErr = retrySingle.error;
              }
              if (!singleErr && Array.isArray(singleInserted) && singleInserted.length > 0) {
                allInsertedLeads.push(...singleInserted);
              } else {
                failedImportRows.push({
                  row: item.rawRow?._rowNum || (i + idx + 1),
                  company: item.rawRow?.company || item.rawRow?.name || '',
                  name: item.rawRow?.name || '',
                  phone: item.rawRow?.phone || item.rawRow?.business_contact_1 || '',
                  error: singleErr?.message || error.message || 'Insert failed'
                });
              }
            }
          } else if (Array.isArray(insertedRows) && insertedRows.length > 0) {
            allInsertedLeads.push(...insertedRows);
          }

          // Brief yield to avoid blocking the main thread
          await new Promise(resolve => setTimeout(resolve, 30));
        }
      }

      const insertedDraftsCount = allInsertedLeads.filter(l => l.status === 'DRAFT').length;
      const insertedRegisteredCount = allInsertedLeads.filter(l => l.status !== 'DRAFT').length;
      const createdRefs = allInsertedLeads.map(l => l.lead_ref_id).filter(Boolean);
      const firstLeadRef = createdRefs[0] || '';
      const lastLeadRef = createdRefs[createdRefs.length - 1] || '';

      // 2. Immediately upsert all inserted leads to local IndexedDB
      if (allInsertedLeads.length > 0) {
        await upsertLeadsLocally(allInsertedLeads);

        // Batch insert registration notes in background for audit & delta sync tracking
        try {
          const notes = allInsertedLeads.map(l => ({
            lead_id: l.id,
            note_text: (l.status === 'DRAFT' ? `Client Draft Saved via Bulk Upload [${batchRef} - ${fileName}]` : `Client Registered via Bulk Import [${batchRef} - ${fileName}]`) + (l.assigned_to ? ` (Assigned to ${normalizeEmployeeName(l.assigned_to, teamMembers)})` : ''),
            created_by: actor
          }));
          for (let j = 0; j < notes.length; j += 200) {
            await supabase.from('lead_notes').insert(notes.slice(j, j + 200));
          }
        } catch (noteErr) {
          console.warn("Failed to create bulk import notes:", noteErr);
        }
      }

      // 3. Record permanent bulk upload batch log (non-blocking)
      let recordedBatch = null;
      try {
        const ourCompanyVal = allInsertedLeads[0]?.our_company || filteredImportData[0]?.our_company || formData.our_company || userCompany || '';
        const batchRes = await recordImportBatch({
          batchRef,
          importModule: 'lead_registration',
          userCompany,
          ourCompany: ourCompanyVal,
          fileName,
          fileSize,
          totalRecords: totalRowsInFile,
          successfulRecords: allInsertedLeads.length,
          failedRecords: failedImportRows.length,
          draftsCount: insertedDraftsCount,
          registeredCount: insertedRegisteredCount,
          duplicatesCount: blockedDuplicatesImportData.length,
          alreadyInReportCount: alreadyInReportImportData.length,
          potentialMatchesCount: potentialMatchesImportData.length,
          defaultDataStatus,
          mapping: activeMappingSummary,
          duplicatesSummary,
          errorsSummary: failedImportRows,
          createdRefsSample: createdRefs.slice(0, 100),
          firstLeadRef,
          lastLeadRef
        });
        if (batchRes && typeof batchRes === 'object' && !Array.isArray(batchRes) && batchRes.success && batchRes.batch) {
          recordedBatch = batchRes.batch;
          if (typeof mergeAndSaveBulkUploadCache === 'function') {
            const merged = await mergeAndSaveBulkUploadCache(uploadScopeKey, [batchRes.batch]);
            if (merged && Array.isArray(merged.rows)) {
              setUploadHistoryCount(merged.rows.length);
            }
          }
        }
      } catch (batchErr) {
        console.warn('Non-blocking bulk upload history logging failed:', batchErr);
      }

      setShowImporter(false);

      const batchSummaryMeta = {
        fileName,
        uploaderName: recordedBatch?.uploader_name || currentActorName,
        batchRef: recordedBatch?.batch_ref_code || batchRef,
        batchId: recordedBatch?.id || null,
        totalRows: totalRowsInFile,
        duplicatesCount: blockedDuplicatesImportData.length,
        failedCount: failedImportRows.length
      };

      if (allInsertedLeads.length === 0 && blockedDuplicatesImportData.length > 0 && failedImportRows.length === 0) {
        setUploadModal({
          type: 'success',
          title: 'Duplicate Check Log Saved',
          draftsCount: 0,
          registeredCount: 0,
          ...batchSummaryMeta,
          message: `All ${blockedDuplicatesImportData.length} rows in "${fileName}" were already present as duplicates and skipped. Complete audit log saved in Upload History.`,
          primaryBtnText: 'View in Upload History',
          onPrimaryClick: () => {
            setUploadModal(null);
            setSelectedUploadBatchId(batchSummaryMeta.batchId);
            setShowUploadHistory(true);
          }
        });
      } else if (insertedRegisteredCount > 0 && onRegistrationSuccess) {
        setUploadModal({
          type: failedImportRows.length > 0 ? 'error' : 'success',
          title: failedImportRows.length > 0 ? 'Bulk Upload Completed with Some Errors' : 'Bulk Upload Complete!',
          draftsCount: insertedDraftsCount,
          registeredCount: insertedRegisteredCount,
          ...batchSummaryMeta,
          message: 'Clients registered successfully in Lead Registered Report and Drafts stored in Saved Drafts.',
          primaryBtnText: 'View Registered Report',
          onPrimaryClick: () => {
            setUploadModal(null);
            onRegistrationSuccess(allInsertedLeads);
          }
        });
      } else {
        // Only drafts uploaded -> stay in New Lead Registration -> Saved Drafts
        setActiveView('drafts');
        loadDrafts();
        setUploadModal({
          type: failedImportRows.length > 0 && allInsertedLeads.length === 0 ? 'error' : 'success',
          title: failedImportRows.length > 0 && allInsertedLeads.length === 0 ? 'Upload Failed' : 'Bulk Upload Successful!',
          draftsCount: insertedDraftsCount,
          registeredCount: 0,
          ...batchSummaryMeta,
          message: allInsertedLeads.length > 0
            ? 'Incomplete records saved as Drafts. They are now ready in "Saved Drafts" tab for data entry completion.'
            : 'No records could be inserted. Check Upload History for row-by-row error details.',
          primaryBtnText: insertedDraftsCount > 0 ? `View Saved Drafts (${insertedDraftsCount.toLocaleString()})` : 'Close',
          onPrimaryClick: () => {
            setUploadModal(null);
            setActiveView('drafts');
            loadDrafts();
          }
        });
      }

      if (allInsertedLeads.length > 0) {
        window.dispatchEvent(new CustomEvent('crm_leads_imported', { detail: allInsertedLeads }));
      }
    } catch (err) {
      console.error(err);
      let failedBatch = null;
      try {
        const failRes = await recordImportBatch({
          batchRef,
          importModule: 'lead_registration',
          userCompany,
          ourCompany: formData.our_company || userCompany || '',
          fileName,
          fileSize,
          totalRecords: totalRowsInFile,
          successfulRecords: 0,
          failedRecords: filteredImportData.length || totalRowsInFile || 1,
          draftsCount: 0,
          registeredCount: 0,
          duplicatesCount: blockedDuplicatesImportData.length,
          alreadyInReportCount: alreadyInReportImportData.length,
          potentialMatchesCount: potentialMatchesImportData.length,
          defaultDataStatus,
          status: 'FAILED',
          mapping: activeMappingSummary,
          duplicatesSummary,
          errorsSummary: [{ row: 0, company: fileName, phone: '', error: err?.message || 'Error uploading file' }]
        });
        if (failRes && typeof failRes === 'object' && !Array.isArray(failRes) && failRes.success && failRes.batch) {
          failedBatch = failRes.batch;
          if (typeof mergeAndSaveBulkUploadCache === 'function') {
            const merged = await mergeAndSaveBulkUploadCache(uploadScopeKey, [failRes.batch]);
            if (merged && Array.isArray(merged.rows)) {
              setUploadHistoryCount(merged.rows.length);
            }
          }
        }
      } catch {
        // Non-blocking audit logging
      }

      setUploadModal({
        type: 'error',
        title: 'Upload Failed',
        draftsCount: 0,
        registeredCount: 0,
        fileName,
        uploaderName: failedBatch?.uploader_name || currentActorName,
        batchRef: failedBatch?.batch_ref_code || batchRef,
        batchId: failedBatch?.id || null,
        totalRows: totalRowsInFile,
        duplicatesCount: blockedDuplicatesImportData.length,
        failedCount: filteredImportData.length || totalRowsInFile || 1,
        message: err.message || 'Error uploading file',
        primaryBtnText: 'Close',
        onPrimaryClick: () => setUploadModal(null)
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderInput = (label, name, type = 'text', required = false) => {
    const fieldConfig = clientFormFields?.[name];
    if (fieldConfig && fieldConfig.enabled === false) return null;
    const isReq = fieldConfig?.required !== undefined ? fieldConfig.required : required;
    const displayLabel = fieldConfig?.label || label;
    const isPhoneOrGstDup = Boolean(!isEditMode && duplicateInfo?.matchedFields?.[name]);
    const isCompanyDup = Boolean(!isEditMode && name === 'company' && companyDuplicateInfo);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        <label style={{ fontSize: '0.85rem', color: isPhoneOrGstDup ? '#be123c' : 'var(--text-secondary)', fontWeight: isPhoneOrGstDup ? 700 : 500 }}>
          {displayLabel} {isReq && <span style={{color: 'red'}}>*</span>}
        </label>
        <input 
          type={type} 
          name={name} 
          value={formData[name] ?? ''} 
          onChange={handleChange}
          onBlur={() => {
            if (!isEditMode && (ALL_CONTACT_KEYS.includes(name) || name === 'business_gst')) {
              runLiveDuplicateCheck();
            }
          }}
          required={isReq}
          style={{
            padding: '0.6rem 0.8rem',
            borderRadius: '6px',
            border: isPhoneOrGstDup ? '1.5px solid #e11d48' : isCompanyDup ? '1.5px solid #d97706' : '1px solid var(--border-light)',
            backgroundColor: isPhoneOrGstDup ? 'rgba(225, 29, 72, 0.05)' : undefined,
            fontSize: '0.9rem'
          }}
        />
        {isPhoneOrGstDup && (
          <div style={{
            marginTop: '0.2rem',
            padding: '0.45rem 0.65rem',
            borderRadius: '6px',
            backgroundColor: '#fff1f2',
            border: '1px solid #fecdd3',
            color: '#9f1239',
            fontSize: '0.76rem',
            lineHeight: 1.35
          }}>
            <strong>🚨 Already Registered (#{duplicateInfo.lead_ref_id || duplicateInfo.id}):</strong>{' '}
            {duplicateInfo.company || duplicateInfo.name || 'Existing Lead'} • Status: <strong>{duplicateInfo.status || 'Active'}</strong> • Assigned: <strong>{duplicateInfo.assigned_to}</strong>
          </div>
        )}
        {isCompanyDup && !isPhoneOrGstDup && (
          <div style={{
            marginTop: '0.2rem',
            padding: '0.45rem 0.65rem',
            borderRadius: '6px',
            backgroundColor: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            fontSize: '0.76rem',
            lineHeight: 1.35
          }}>
            <strong>⚠️ Matching Business Name Found (#{companyDuplicateInfo.lead_ref_id}):</strong>{' '}
            <strong>{companyDuplicateInfo.company}</strong>{companyDuplicateInfo.location ? ` (${companyDuplicateInfo.location})` : ''} • Status: <strong>{companyDuplicateInfo.status}</strong> • Assigned: <strong>{companyDuplicateInfo.assigned_to}</strong>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="reg-mobile-outer w-full flex-1 overflow-y-auto pr-0 sm:pr-2 pb-8">
      <div className="reg-mobile-card bg-surface rounded-xl border border-line p-4 sm:p-7 shadow-sm">
        
        {/* Header with Upload Tools */}
        <div className="flex flex-wrap justify-between items-center mb-5 gap-3">
          <h2 className="reg-mobile-title m-0 flex items-center gap-2.5 text-ink font-bold text-lg sm:text-xl">
            <CheckCircle2 size={22} className="text-accent shrink-0" />
            <span>{isEditMode ? 'Edit Lead Profile' : 'New Lead Registration'}</span>
          </h2>
          
          <div className="reg-mobile-tools flex gap-2.5 items-center flex-wrap">
            {!isEditMode && (
              <>
                <div className="flex flex-wrap gap-1 border border-line rounded-lg p-0.5 bg-canvas">
                  <button 
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="px-2.5 py-1.5 bg-transparent border-0 rounded-md cursor-pointer flex items-center gap-1.5 text-xs sm:text-sm font-medium text-muted hover:text-ink hover:bg-surface"
                    title="Download Excel Template"
                  >
                    <Download size={14} /> Template (.xlsx)
                  </button>
                  <button 
                    type="button"
                    onClick={handleDownloadCsvTemplate}
                    className="px-2.5 py-1.5 bg-transparent border-0 rounded-md cursor-pointer flex items-center gap-1.5 text-xs sm:text-sm font-medium text-muted hover:text-ink hover:bg-surface"
                    title="Download CSV Template"
                  >
                    <Download size={14} /> Template (.csv)
                  </button>
                </div>
                <label className="px-3.5 py-2 bg-canvas border border-line rounded-lg cursor-pointer flex items-center gap-2 text-xs sm:text-sm font-semibold text-ink hover:border-accent">
                  <Upload size={15} className="text-accent" /> Bulk Upload CSV
                  <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFileUpload} className="hidden" />
                </label>
              </>
            )}
            {isEditMode && onClose && (
              <button type="button" onClick={onClose} aria-label="Close edit profile" className="bg-surface-subtle border border-line cursor-pointer p-2 rounded-full text-muted hover:text-ink"><X size={18} /></button>
            )}
          </div>
        </div>

        {/* Registration lifecycle tabs */}
        {!isEditMode && (
          <div role="tablist" aria-label="Lead registration" className="reg-mobile-tabs mobile-scroll-row flex flex-wrap gap-2 mb-5 border-b border-line pb-3">
            {allowedTabs.map(tab => {
              const isTabActive = !showUploadHistory && activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isTabActive}
                  onClick={() => { setShowUploadHistory(false); setActiveView(tab.id); }}
                  className={`px-4 py-2 rounded-lg border text-xs sm:text-sm font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                    isTabActive
                      ? 'bg-accent border-accent text-white shadow-xs'
                      : 'bg-canvas border-line text-muted hover:text-ink'
                  }`}
                >
                  {tab.label}{tab.id === 'drafts' ? ` (${draftsList.length})` : ''}
                </button>
              );
            })}
            {canViewTab('form') && (
              <button
                type="button"
                role="tab"
                aria-selected={showUploadHistory}
                onClick={() => setShowUploadHistory(true)}
                className={`px-4 py-2 rounded-lg border text-xs sm:text-sm font-semibold cursor-pointer inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  showUploadHistory
                    ? 'bg-accent border-accent text-white shadow-xs'
                    : 'bg-canvas border-line text-muted hover:text-ink'
                }`}
              >
                <History size={15} /> Upload History ({uploadHistoryCount})
              </button>
            )}
          </div>
        )}
        {deleteDraft && (
          <div role="dialog" aria-modal="true" aria-labelledby="registration-delete-title" className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs z-[10000] flex justify-center items-center p-4">
            <div className="bg-surface text-ink border border-line p-5 sm:p-6 rounded-2xl max-w-[500px] w-full shadow-2xl">
              <h3 id="registration-delete-title" className="m-0 text-base font-bold text-ink">Delete Saved Draft</h3>
              <p className="mt-1.5 mb-3 text-xs sm:text-sm text-muted">{deleteDraft.company || deleteDraft.name} ko Lead Deleted mein archive karne ka reason likhein.</p>
              <label htmlFor="registration-delete-reason" className="block text-xs font-semibold text-ink mb-1.5">Deletion reason (required)</label>
              <textarea id="registration-delete-reason" autoFocus value={deleteReason} onChange={event => setDeleteReason(event.target.value)} maxLength={1000} rows={4} placeholder="Example: Duplicate lead — already registered" className="w-full mb-4 p-2.5 bg-canvas text-ink border border-line rounded-lg text-sm outline-none focus:ring-2 focus:ring-red-500/30" />
              <div className="flex justify-end gap-2.5">
                <button type="button" disabled={isDeletingDraft} onClick={() => { setDeleteDraft(null); setDeleteReason(''); }} className="px-4 py-2 rounded-lg border border-line bg-surface text-ink text-xs font-semibold cursor-pointer">Cancel</button>
                <button type="button" disabled={isDeletingDraft || deleteReason.trim().length < 3} onClick={handleDeleteDraft} className="px-4 py-2 rounded-lg border-0 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer">{isDeletingDraft ? 'Saving…' : 'Delete with Reason'}</button>
              </div>
            </div>
          </div>
        )}
        {/* Drafts View */}
        {!isEditMode && showUploadHistory && canViewTab('form') ? (
          <BulkUploadHistoryView
            userCompany={userCompany}
            adminCompanyFilter={adminCompanyFilter}
            userId={userId}
            userName={currentActor || userName}
            userRole={userRole}
            canViewAllUploads={canViewAllDrafts}
            initialSelectedBatchId={selectedUploadBatchId}
            onClearSelectedBatch={() => setSelectedUploadBatchId(null)}
            onCountChange={setUploadHistoryCount}
            onBackToForm={() => { setShowUploadHistory(false); setActiveView('form'); }}
          />
        ) : !isEditMode && ['submitted', 'deleted'].includes(activeView) ? (
          <RegistrationHistoryTable
            key={registrationScope + activeView}
            view={activeView}
            rows={canViewTab(activeView) ? viewRows(activeView) : []}
            loading={isLoadingDrafts}
            error={registrationErrors[activeView]}
            onRetry={() => loadRegistrationRecords(activeView)}
            canRestore={activeView === 'deleted' && (checkIsMasterAdmin(moduleAccess, userRole) || checkIsAdminRole(userRole) || moduleAccess?.can_delete_leads === true || moduleAccess?.report?.delete === true || moduleAccess?.leads?.delete === true)}
            canPermanentDelete={activeView === 'deleted' && (checkIsMasterAdmin(moduleAccess, userRole) || checkIsAdminRole(userRole))}
            onRestored={async (restoredRows) => {
              const rowsToSync = Array.isArray(restoredRows) ? restoredRows : [];
              for (const row of rowsToSync) {
                await cacheRegistrationChange(row);
              }
              if (rowsToSync.length > 0) {
                notifyRegistrationChanged(rowsToSync[0]);
                const operationalRestored = rowsToSync.filter(r => r && r.status !== 'DRAFT');
                if (operationalRestored.length > 0 && typeof window !== 'undefined') {
                  upsertLeadsLocally(operationalRestored);
                  window.dispatchEvent(new CustomEvent('crm_leads_imported', { detail: operationalRestored }));
                }
              }
            }}
            onPurged={async (purgedIds) => {
              const ids = Array.isArray(purgedIds) ? purgedIds : [];
              if (ids.length === 0) return;
              const removals = ids.map(id => ({ id, _removed: true }));
              const key = `${registrationScope}:deleted`;
              const cached = getRegistrationSnapshot(key);
              const snapshot = { ...cached, rows: mergeRegistrationRows(cached.rows, removals, 'deleted') };
              await saveRegistrationCache(key, snapshot);
              if (registrationScopeRef.current === registrationScope) {
                setRegistrationData(previous => ({
                  scope: registrationScope,
                  lists: { ...(previous.scope === registrationScope ? previous.lists : {}), deleted: snapshot.rows }
                }));
              }
              await Promise.allSettled(ids.map(id => deleteLeadLocally(id)));
              notifyRegistrationChanged({ id: ids[0], _removed: true });
            }}
          />
        ) : !isEditMode && activeView === 'denied' ? <p>You do not have access to registration tabs.</p> : activeView === 'drafts' && !isEditMode ? (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <FileText size={20} color="var(--accent-color)" /> Saved Registration Drafts
                </h3>
                <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                  Incomplete/adhoore client forms saved for data entry completion. Resume any draft to verify and register to report.
                </p>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                {/* Search Bar */}
                <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                  <Search size={14} style={{ position: 'absolute', left: '0.6rem', color: 'var(--text-secondary)' }} />
                  <input
                    type="text"
                    value={draftSearch}
                    onChange={(e) => { setDraftSearch(e.target.value); setDraftPage(1); }}
                    placeholder="Search drafts by Name, Phone, City, GST..."
                    style={{
                      padding: '0.45rem 0.6rem 0.45rem 1.9rem',
                      fontSize: '0.85rem',
                      borderRadius: '6px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-surface)',
                      color: 'var(--text-primary)',
                      width: '240px'
                    }}
                  />
                </div>

                {/* Tarika A vs Tarika B Scope Toggle (for authorized users with can_view_all_drafts power) */}
                {canViewAllDrafts && (
                  <div style={{ display: 'flex', gap: '0.2rem', background: 'var(--bg-primary)', padding: '0.2rem', borderRadius: '8px', border: '1px solid var(--border-light)' }}>
                    <button
                      type="button"
                      onClick={() => { setDraftViewFilter('all'); setDraftPage(1); }}
                      style={{
                        padding: '0.35rem 0.7rem',
                        borderRadius: '6px',
                        border: 'none',
                        fontSize: '0.8rem',
                        fontWeight: draftViewFilter === 'all' ? 700 : 500,
                        backgroundColor: draftViewFilter === 'all' ? 'var(--bg-surface)' : 'transparent',
                        color: draftViewFilter === 'all' ? 'var(--accent-color)' : 'var(--text-secondary)',
                        boxShadow: draftViewFilter === 'all' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                        cursor: 'pointer'
                      }}
                    >
                      📋 All Drafts ({draftsList.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setDraftViewFilter('my'); setDraftPage(1); }}
                      style={{
                        padding: '0.35rem 0.7rem',
                        borderRadius: '6px',
                        border: 'none',
                        fontSize: '0.8rem',
                        fontWeight: draftViewFilter === 'my' ? 700 : 500,
                        backgroundColor: draftViewFilter === 'my' ? 'var(--bg-surface)' : 'transparent',
                        color: draftViewFilter === 'my' ? 'var(--accent-color)' : 'var(--text-secondary)',
                        boxShadow: draftViewFilter === 'my' ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                        cursor: 'pointer'
                      }}
                    >
                      👤 My Drafts ({draftsList.filter(d => (d.entry_by || d.created_by || '').toLowerCase().includes((currentActor || '').toLowerCase())).length})
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setCurrentDraftId(null);
                    setActiveView('form');
                  }}
                  style={{
                    padding: '0.5rem 1rem',
                    background: 'var(--accent-color)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '6px',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.4rem'
                  }}
                >
                  <UserPlus size={15} /> Start New Client Form
                </button>
              </div>
            </div>

            {registrationErrors.drafts && <p role="alert">{registrationErrors.drafts} <button type="button" onClick={loadDrafts}>Retry</button></p>}
            {isLoadingDrafts && <p role="status">Updating drafts…</p>}
            {filteredDraftsList.length === 0 ? (
              <div style={{ padding: '3rem 1.5rem', textAlign: 'center', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px dashed var(--border-light)' }}>
                <Clock size={36} color="var(--text-secondary)" style={{ margin: '0 auto 0.75rem auto', opacity: 0.6 }} />
                <h4 style={{ margin: 0, color: 'var(--text-primary)', fontSize: '1rem' }}>No Matching Saved Drafts</h4>
                <p style={{ margin: '0.5rem 0 1.25rem 0', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                  {draftSearch ? 'Aapki search query se koi draft match nahi hua.' : 'Aapka koi saved draft nahi hai. Jab aap form bharte waqt "Save as Draft" ya CSV se adhoora data upload karenge, tab wo yahan aayega.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setCurrentDraftId(null);
                    setDraftSearch('');
                    setActiveView('form');
                  }}
                  style={{
                    padding: '0.5rem 1.2rem',
                    background: 'var(--accent-color)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '6px',
                    fontWeight: 600,
                    fontSize: '0.85rem',
                    cursor: 'pointer'
                  }}
                >
                  Fill Lead Registration Form
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 350px)', minHeight: 380, border: '1px solid var(--border-light)', borderRadius: '8px' }}>
                  <table style={{ width: draftWidths.getTotalTableWidth(), minWidth: '100%', tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 0, textAlign: 'left', fontSize: '0.88rem' }}>
                    <thead style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface)' }}>
                      <tr style={{ background: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                        {[['company', 'Business / Lead Name'], ['contact', 'Contact Person & Phone'], ['location', 'City / State'], ['missing', 'Missing Information'], ['saved', 'Last Saved'], ['actor', 'Saved By'], ['actions', 'Actions']].map(([key, label]) => <th key={key} style={{ padding: '0.75rem 1rem', fontWeight: 600, position: 'sticky', top: 0, zIndex: 10, width: draftWidths.colWidths[key], backgroundColor: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
                          {label}<ColumnResizer colKey={key} isResizing={draftWidths.resizingCol === key} onResizeStart={draftWidths.handleResizeStart} onReset={draftWidths.resetColWidth} />
                        </th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {paginatedDrafts.map(draft => {
                        const missing = [];
                        if (!draft.business_gst) missing.push('GST');
                        if (!draft.phone) missing.push('Phone');
                        if (!draft.city_name && !draft.state_name) missing.push('Address');
                        if (!draft.email) missing.push('Email');

                        return (
                          <tr key={draft.id} style={{ borderBottom: '1px solid var(--border-light)', background: 'var(--bg-surface)' }}>
                            <td style={{ padding: '0.75rem 1rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                                <span>{draft.company || draft.name || 'Unnamed Client'}</span>
                                {draft.lead_ref_id && (
                                  <span style={{ fontSize: '0.7rem', padding: '0.1rem 0.35rem', borderRadius: '3px', background: 'var(--bg-primary)', color: 'var(--text-secondary)', fontFamily: 'monospace' }}>
                                    #{draft.lead_ref_id}
                                  </span>
                                )}
                              </div>
                              {draft.business_gst && (
                                <span style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-secondary)', fontWeight: 400, marginTop: '2px' }}>
                                  GST: {draft.business_gst}
                                </span>
                              )}
                            </td>
                            <td style={{ padding: '0.75rem 1rem', color: 'var(--text-primary)' }}>
                              <div>{draft.name || '-'}</div>
                              <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{draft.phone || '-'}</div>
                            </td>
                            <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)' }}>
                              {[draft.city_name, draft.state_name].filter(Boolean).join(', ') || '-'}
                            </td>
                            <td style={{ padding: '0.75rem 1rem' }}>
                              {missing.length > 0 ? (
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem' }}>
                                  {missing.map(m => (
                                    <span key={m} style={{ fontSize: '0.7rem', padding: '0.1rem 0.4rem', borderRadius: '4px', background: '#fef3c7', color: '#92400e', fontWeight: 600, border: '1px solid #fde68a' }}>
                                      {m}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span style={{ fontSize: '0.75rem', color: '#059669', fontWeight: 600 }}>All Core Info Filled</span>
                              )}
                            </td>
                            <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                              {draft.updated_at || draft.created_at ? (
                                new Date(draft.updated_at || draft.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'short', timeStyle: 'short' })
                              ) : '-'}
                            </td>
                            <td style={{ padding: '0.75rem 1rem', color: 'var(--text-secondary)', fontSize: '0.82rem' }}>
                              {draft.entry_by || draft.created_by || '-'}
                            </td>
                            <td style={{ padding: '0.75rem 1rem', textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'center' }}>
                                <button
                                  type="button"
                                  onClick={() => handleResumeDraft(draft)}
                                  style={{
                                    padding: '0.35rem 0.75rem',
                                    background: 'var(--accent-color)',
                                    color: '#fff',
                                    border: 'none',
                                    borderRadius: '5px',
                                    fontSize: '0.8rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.3rem'
                                  }}
                                  title="Resume & Complete Registration"
                                >
                                  <Edit3 size={13} /> Complete &amp; Register
                                </button>
                                <button
                                  type="button"
                                  onClick={() => { setDeleteDraft(draft); setDeleteReason(''); }}
                                  style={{
                                    padding: '0.35rem 0.65rem',
                                    background: '#fee2e2',
                                    color: '#b91c1c',
                                    border: '1px solid #fca5a5',
                                    borderRadius: '5px',
                                    fontSize: '0.8rem',
                                    fontWeight: 600,
                                    cursor: 'pointer',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.3rem'
                                  }}
                                  title="Delete Draft"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Standard Unified Pagination Bar */}
                <StandardTablePagination
                  currentPage={draftPage}
                  totalRecords={filteredDraftsList.length}
                  pageSize={draftPageSize === 'All' ? 100000 : Number(draftPageSize)}
                  onPageChange={setDraftPage}
                  onPageSizeChange={(newSize) => {
                    setDraftPageSize(newSize);
                    setDraftPage(1);
                  }}
                  style={{ borderRadius: '0 0 10px 10px' }}
                />
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Active Draft Banner */}
            {currentDraftId && (
              <div className="bg-sky-500/10 border border-sky-500/30 rounded-xl px-4 py-3 mb-4 flex flex-wrap justify-between items-center gap-2">
                <div className="text-sm text-ink font-semibold flex items-center gap-2">
                  <Edit3 size={15} className="text-sky-500 shrink-0" />
                  <span>Resuming Saved Draft {formData.lead_ref_id ? `(Lead #${formData.lead_ref_id})` : ''}</span>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentDraftId(null);
                      setActiveView('drafts');
                      loadDrafts();
                    }}
                    className="px-3 py-1.5 bg-accent hover:bg-accent-hover border-0 rounded-md text-xs text-white cursor-pointer font-semibold inline-flex items-center gap-1 shadow-xs"
                    title="Return to Saved Drafts list"
                  >
                    <ChevronLeft size={14} /> Back to Saved Drafts
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCurrentDraftId(null);
                      setFormData(prev => ({
                        ...prev,
                        source_name: '', entry_by: currentActor || userName || '', assigned_to: currentActor || userName || '', business_type: '', business_gst: '', company: '', priority: '', our_company: defaultWorkspaceCompany,
                        business_contact_1: '', business_contact_2: '', business_alt_1: '', business_alt_2: '',
                        business_email_1: '', business_email_2: '', business_alt_email_1: '', business_alt_email_2: '',
                        name: '', phone: '', cp1_mobile_2: '', cp1_alt_1: '', cp1_alt_2: '', email: '', cp1_email_2: '',
                        cp2_name: '', cp2_mobile_1: '', cp2_mobile_2: '', cp2_alt_1: '', cp2_alt_2: '', cp2_email_1: '', cp2_email_2: '',
                        cp3_name: '', cp3_mobile_1: '', cp3_mobile_2: '', cp3_alt_1: '', cp3_alt_2: '', cp3_email_1: '', cp3_email_2: '',
                        state_name: '', district_name: '', pin_code: '', city_name: '', sales_target_location_id: '', tehsil_name: '', block_name: '', address: '',
                        requirement: '', investment: '', buying_timeline: ''
                      }));
                    }}
                    className="px-3 py-1.5 bg-surface border border-sky-500/40 rounded-md text-xs text-sky-500 cursor-pointer font-semibold hover:bg-sky-500/10"
                    title="Clear form to start a fresh lead"
                  >
                    Start Fresh Form
                  </button>
                </div>
              </div>
            )}

            {/* Real-Time Compact Sticky Duplicate Alert Banner */}
        {duplicateInfo && (
          <div style={{
            position: 'sticky',
            top: '0.35rem',
            zIndex: 30,
            backgroundColor: duplicateInfo.isRegisteredReport ? '#fff1f2' : '#fef2f2',
            border: `1.5px solid ${duplicateInfo.isRegisteredReport ? '#fecdd3' : '#fecaca'}`,
            borderRadius: '10px',
            padding: '0.6rem 0.9rem',
            marginBottom: '1rem',
            boxShadow: '0 6px 16px -4px rgba(15, 23, 42, 0.14)',
            display: 'flex',
            alignItems: 'flex-start',
            gap: '0.65rem'
          }}>
            <AlertTriangle size={18} color={duplicateInfo.isRegisteredReport ? '#be123c' : '#ef4444'} style={{ flexShrink: 0, marginTop: '2px' }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 800, fontSize: '0.84rem', color: duplicateInfo.isRegisteredReport ? '#9f1239' : '#b91c1c', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', lineHeight: 1.3 }}>
                <span>{duplicateInfo.isRegisteredReport ? '🚨 ALREADY REGISTERED IN LEAD REGISTERED REPORT!' : '⚠️ Duplicate Lead Found in Database!'}</span>
                {duplicateInfo.lead_ref_id && (
                  <span style={{ fontSize: '0.73rem', padding: '0.08rem 0.42rem', borderRadius: '4px', backgroundColor: '#fee2e2', color: duplicateInfo.isRegisteredReport ? '#9f1239' : '#991b1b', fontFamily: 'monospace', fontWeight: 700 }}>
                    #{duplicateInfo.lead_ref_id}
                  </span>
                )}
              </div>
              <div style={{ fontSize: '0.78rem', color: '#1e293b', marginTop: '0.2rem', lineHeight: 1.35 }}>
                Matching <strong>{duplicateInfo.matchedOn}</strong> (<code>{duplicateInfo.matchVal}</code>) • <strong>{duplicateInfo.company || duplicateInfo.name || 'Unnamed Lead'}</strong>{duplicateInfo.name && duplicateInfo.company ? ` (${duplicateInfo.name})` : ''} • Status: <strong style={{ color: duplicateInfo.isRegisteredReport ? '#be123c' : '#991b1b' }}>{duplicateInfo.status || 'Active'}</strong>
              </div>

              {/* Ownership & Assignment Meta Badges */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginTop: '0.35rem', flexWrap: 'wrap', fontSize: '0.72rem' }}>
                <span style={{ padding: '0.12rem 0.45rem', borderRadius: '5px', backgroundColor: '#ffffff', border: '1px solid #fecdd3', color: '#475569' }}>
                  👤 <strong>Created:</strong> <span style={{ color: '#0f172a', fontWeight: 600 }}>{duplicateInfo.created_by}</span>
                </span>
                <span style={{ padding: '0.12rem 0.45rem', borderRadius: '5px', backgroundColor: '#ffffff', border: '1px solid #fecdd3', color: '#475569' }}>
                  ✍️ <strong>Entry:</strong> <span style={{ color: '#0f172a', fontWeight: 600 }}>{duplicateInfo.entry_by}</span>
                </span>
                <span style={{ padding: '0.12rem 0.45rem', borderRadius: '5px', backgroundColor: '#ffffff', border: '1px solid #fecdd3', color: '#475569' }}>
                  🎯 <strong>Assigned:</strong> <span style={{ color: '#9f1239', fontWeight: 700 }}>{duplicateInfo.assigned_to}</span>
                </span>
              </div>
            </div>
          </div>
        )}
        
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          
          {/* GROUP 1: Lead Info */}
          <div style={{ border: '1px solid var(--border-light)', borderRadius: '8px', overflow: 'visible', position: 'relative', zIndex: 10 }}>
            <button type="button" onClick={() => toggleSection('leadInfo')} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', background: 'var(--bg-primary)', border: 'none', cursor: 'pointer', fontWeight: 600, color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><FileText size={18} /> 01 - Lead Information</div>
              {expandedSections.leadInfo ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>
            {expandedSections.leadInfo && (
              <div style={{ padding: '1.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', background: 'var(--bg-surface)' }}>
                {renderInput('Lead Date', 'lead_date', 'date', true)}

                {(!clientFormFields?.our_company || clientFormFields.our_company.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.our_company?.label || 'Our Company Name'} <span style={{color: 'red'}}>*</span>
                    </label>
                    <UniversalBranchSelect
                      name="our_company"
                      value={formData.our_company === 'NSTL' ? 'NSTLP' : (formData.our_company || defaultWorkspaceCompany)}
                      onChange={(val) => setFormData(prev => ({ ...prev, our_company: val }))}
                      branches={availableBranches}
                      placeholder="Select Company / Branch"
                      triggerStyle={{
                        borderRadius: '6px',
                        border: '1px solid var(--border-light)',
                        padding: '0.5rem 0.75rem',
                        minHeight: '38px',
                        fontSize: '0.86rem'
                      }}
                    />
                  </div>
                )}

                {(!clientFormFields?.source || clientFormFields.source.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.source?.label || 'Lead Source'} {Boolean(clientFormFields?.source?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <select 
                      name="source" 
                      value={formData.source} 
                      onChange={handleChange} 
                      required={Boolean(clientFormFields?.source?.required)}
                      style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.9rem' }}
                    >
                      <option value="">Select Lead Source</option>
                      {sources.map(src => (
                        <option key={src} value={src}>{src}</option>
                      ))}
                    </select>
                  </div>
                )}

                {renderInput('Source Name', 'source_name', 'text')}

                {/* Lead Entry By - Custom Search & Dropdown (Top Manual Entry Allowed) */}
                {(!clientFormFields?.entry_by || clientFormFields.entry_by.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.entry_by?.label || 'Lead Entry By'} {Boolean(clientFormFields?.entry_by?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <SearchableEntryByDropdown
                      value={formData.entry_by || ''}
                      onChange={(val) => setFormData(prev => ({ ...prev, entry_by: val }))}
                      teamMembers={teamMembers}
                    />
                  </div>
                )}

                {/* Assigned To Row - Strict Custom Search & Dropdown ONLY (No Manual Option) */}
                {(!clientFormFields?.assigned_to || clientFormFields.assigned_to.enabled !== false) && (
                  <div className="form-group" style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.assigned_to?.label || 'Assign To (Agent)'} {Boolean(clientFormFields?.assigned_to?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <SearchableAssignToDropdown
                      value={formData.assigned_to || ''}
                      onChange={(val) => setFormData(prev => ({ ...prev, assigned_to: val }))}
                      teamMembers={teamMembers}
                    />
                  </div>
                )}

                {(!clientFormFields?.status || clientFormFields.status.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.status?.label || 'Client Status'} {Boolean(clientFormFields?.status?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <select 
                      name="status" 
                      value={formData.status} 
                      onChange={handleChange} 
                      required={Boolean(clientFormFields?.status?.required)}
                      style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.9rem' }}
                    >
                      {clientStatuses.map(st => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                )}

                {(!clientFormFields?.priority || clientFormFields.priority.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.priority?.label || 'Lead Priority Type'} {Boolean(clientFormFields?.priority?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <select 
                      name="priority" 
                      value={formData.priority} 
                      onChange={handleChange} 
                      required={Boolean(clientFormFields?.priority?.required)}
                      style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.9rem' }}
                    >
                      <option value="">Select Priority</option>
                      {priorities.map(p => (
                        <option key={p} value={p}>{p}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* GROUP 2: Business Info */}
          <div style={{ border: '1px solid var(--border-light)', borderRadius: '8px', overflow: 'hidden' }}>
            <button type="button" onClick={() => toggleSection('businessInfo')} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', background: 'var(--bg-primary)', border: 'none', cursor: 'pointer', fontWeight: 600, color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><Briefcase size={18} /> 02 - Business Details</div>
              {expandedSections.businessInfo ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>
            {expandedSections.businessInfo && (
              <div style={{ padding: '1.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', background: 'var(--bg-surface)' }}>
                {renderInput('Business Name', 'company', 'text', true)}
                {(!clientFormFields?.business_type || clientFormFields.business_type.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.business_type?.label || 'Business Type'} {Boolean(clientFormFields?.business_type?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <select 
                      name="business_type" 
                      value={formData.business_type} 
                      onChange={handleChange} 
                      required={Boolean(clientFormFields?.business_type?.required)}
                      style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.9rem' }}
                    >
                      <option value="">Select Business Type</option>
                      {businessTypes.map(bt => (
                        <option key={bt} value={bt}>{bt}</option>
                      ))}
                      {formData.business_type && !businessTypes.includes(formData.business_type) && (
                        <option value={formData.business_type}>{formData.business_type}</option>
                      )}
                    </select>
                  </div>
                )}
                {renderInput('Business GST', 'business_gst')}
                {renderInput('Contact Number 1', 'business_contact_1')}
                {renderInput('Contact Number 2', 'business_contact_2')}
                {renderInput('Alternate Number 1', 'business_alt_1')}
                {renderInput('Alternate Number 2', 'business_alt_2')}
                {renderInput('Mail ID 1', 'business_email_1', 'email')}
                {renderInput('Mail ID 2', 'business_email_2', 'email')}
                {renderInput('Alternate Mail ID 1', 'business_alt_email_1', 'email')}
                {renderInput('Alternate Mail ID 2', 'business_alt_email_2', 'email')}
              </div>
            )}
          </div>

          {/* GROUP 3: Contact Person 1 */}
          <div style={{ border: '1px solid var(--border-light)', borderRadius: '8px', overflow: 'hidden' }}>
            <button type="button" onClick={() => toggleSection('cp1')} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', background: 'var(--bg-primary)', border: 'none', cursor: 'pointer', fontWeight: 600, color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><User size={18} /> 03 - Contact Person 1 (Primary)</div>
              {expandedSections.cp1 ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>
            {expandedSections.cp1 && (
              <div style={{ padding: '1.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', background: 'var(--bg-surface)' }}>
                {renderInput('Name', 'name', 'text', true)}
                {renderInput('Mobile Number 1', 'phone', 'text', true)}
                {renderInput('Mobile Number 2', 'cp1_mobile_2')}
                {renderInput('Alternate Number 1', 'cp1_alt_1')}
                {renderInput('Alternate Number 2', 'cp1_alt_2')}
                {renderInput('Mail ID 1', 'email', 'email')}
                {renderInput('Alternate Mail ID 1', 'cp1_email_2', 'email')}
              </div>
            )}
          </div>

          {/* GROUP 4: Contact Person 2 */}
          <div style={{ border: '1px solid var(--border-light)', borderRadius: '8px', overflow: 'hidden' }}>
            <button type="button" onClick={() => toggleSection('cp2')} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', background: 'var(--bg-primary)', border: 'none', cursor: 'pointer', fontWeight: 600, color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><User size={18} /> 04 - Contact Person 2</div>
              {expandedSections.cp2 ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>
            {expandedSections.cp2 && (
              <div style={{ padding: '1.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', background: 'var(--bg-surface)' }}>
                {renderInput('Name', 'cp2_name')}
                {renderInput('Mobile Number 1', 'cp2_mobile_1')}
                {renderInput('Mobile Number 2', 'cp2_mobile_2')}
                {renderInput('Alternate Number 1', 'cp2_alt_1')}
                {renderInput('Alternate Number 2', 'cp2_alt_2')}
                {renderInput('Mail ID 1', 'cp2_email_1', 'email')}
                {renderInput('Alternate Mail ID 1', 'cp2_email_2', 'email')}
              </div>
            )}
          </div>

          {/* GROUP 5: Contact Person 3 */}
          <div style={{ border: '1px solid var(--border-light)', borderRadius: '8px', overflow: 'hidden' }}>
            <button type="button" onClick={() => toggleSection('cp3')} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', background: 'var(--bg-primary)', border: 'none', cursor: 'pointer', fontWeight: 600, color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><User size={18} /> 05 - Contact Person 3</div>
              {expandedSections.cp3 ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>
            {expandedSections.cp3 && (
              <div style={{ padding: '1.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', background: 'var(--bg-surface)' }}>
                {renderInput('Name', 'cp3_name')}
                {renderInput('Mobile Number 1', 'cp3_mobile_1')}
                {renderInput('Mobile Number 2', 'cp3_mobile_2')}
                {renderInput('Alternate Number 1', 'cp3_alt_1')}
                {renderInput('Alternate Number 2', 'cp3_alt_2')}
                {renderInput('Mail ID 1', 'cp3_email_1', 'email')}
                {renderInput('Alternate Mail ID 1', 'cp3_email_2', 'email')}
              </div>
            )}
          </div>

          {/* GROUP 6: Location */}
          <div style={{ border: '1px solid var(--border-light)', borderRadius: '8px', overflow: 'hidden' }}>
            <button type="button" onClick={() => toggleSection('location')} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', background: 'var(--bg-primary)', border: 'none', cursor: 'pointer', fontWeight: 600, color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><MapPin size={18} /> 06 - Location Details</div>
              {expandedSections.location ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>
            {expandedSections.location && (
              <div style={{ padding: '1.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', background: 'var(--bg-surface)' }}>
                {/* State Dropdown */}
                {(!clientFormFields?.state_name || clientFormFields.state_name.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.state_name?.label || 'State Name'} {Boolean(clientFormFields?.state_name?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <select
                      name="state_name"
                      value={formData.state_name || ''}
                      required={Boolean(clientFormFields?.state_name?.required)}
                      onChange={(e) => {
                        const newSt = e.target.value;
                        setFormData(prev => ({ ...prev, state_name: newSt, district_name: '' }));
                      }}
                      style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.9rem', outline: 'none' }}
                    >
                      <option value="">Select State / UT ({statesList.length})</option>
                      {statesList.map((st) => (
                        <option key={st.id || st.state_name} value={st.state_name}>
                          {st.state_name}
                        </option>
                      ))}
                      {formData.state_name && !statesList.some(s => s.state_name?.toLowerCase() === formData.state_name?.toLowerCase()) && (
                        <option value={formData.state_name}>{formData.state_name}</option>
                      )}
                    </select>
                  </div>
                )}

                {/* District Dropdown */}
                {(!clientFormFields?.district_name || clientFormFields.district_name.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.district_name?.label || 'District Name'} {Boolean(clientFormFields?.district_name?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <select
                      name="district_name"
                      value={formData.district_name || ''}
                      onChange={handleChange}
                      disabled={!formData.state_name}
                      required={Boolean(clientFormFields?.district_name?.required)}
                      style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: !formData.state_name ? 'var(--bg-secondary)' : 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.9rem', outline: 'none' }}
                    >
                      <option value="">
                        {formData.state_name 
                          ? (districtsList.length > 0 ? `Select District (${districtsList.length})` : 'Select District...') 
                          : 'Select State First'}
                      </option>
                      {districtsList.map((dt) => (
                        <option key={dt.id || dt.district_name} value={dt.district_name}>
                          {dt.district_name}
                        </option>
                      ))}
                      {formData.district_name && !districtsList.some(d => d.district_name?.toLowerCase() === formData.district_name?.toLowerCase()) && (
                        <option value={formData.district_name}>{formData.district_name}</option>
                      )}
                    </select>
                  </div>
                )}

                {renderInput('PIN Code', 'pin_code')}
                {(!clientFormFields?.city_name || clientFormFields.city_name.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.city_name?.label === 'City Name' ? 'Location Name' : (clientFormFields?.city_name?.label || 'Location Name')}{' '}
                      {Boolean(clientFormFields?.city_name?.required) && <span style={{ color: 'red' }}>*</span>}
                    </label>
                    <LocationNameSelect
                      value={formData.city_name || ''}
                      locationId={formData.sales_target_location_id || ''}
                      stateName={formData.state_name || ''}
                      districtName={formData.district_name || ''}
                      tenantId={userCompany || undefined}
                      branchCode={formData.our_company || adminCompanyFilter || 'All'}
                      required={Boolean(clientFormFields?.city_name?.required)}
                      onChange={(sel) => {
                        setFormData(prev => ({
                          ...prev,
                          city_name: sel.location_name,
                          sales_target_location_id: sel.sales_target_location_id || '',
                          ...(sel.state_name && !prev.state_name ? { state_name: sel.state_name } : {}),
                          ...(sel.district_name && !prev.district_name ? { district_name: sel.district_name } : {})
                        }));
                      }}
                      placeholder="Select or type Location Name..."
                    />
                  </div>
                )}
                {renderInput('Tehsil Name', 'tehsil_name')}
                {renderInput('Block Name', 'block_name')}
                <div style={{ gridColumn: '1 / -1' }}>
                  {renderInput('Full Address', 'address')}
                </div>
              </div>
            )}
          </div>

          {/* GROUP 7: Requirements */}
          <div style={{ border: '1px solid var(--border-light)', borderRadius: '8px', overflow: 'hidden' }}>
            <button type="button" onClick={() => toggleSection('requirements')} style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem', background: 'var(--bg-primary)', border: 'none', cursor: 'pointer', fontWeight: 600, color: 'var(--text-primary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}><FileText size={18} /> 07 - Requirement & Timeline</div>
              {expandedSections.requirements ? <ChevronUp size={20} /> : <ChevronDown size={20} />}
            </button>
            {expandedSections.requirements && (
              <div style={{ padding: '1.5rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', background: 'var(--bg-surface)' }}>
                <div style={{ gridColumn: '1 / -1' }}>
                  {renderInput('Detailed Requirement', 'requirement')}
                </div>
                
                {(!clientFormFields?.investment || clientFormFields.investment.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.investment?.label || 'Investment Size'} {Boolean(clientFormFields?.investment?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <select 
                      name="investment" 
                      value={formData.investment} 
                      onChange={handleChange} 
                      required={Boolean(clientFormFields?.investment?.required)}
                      style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.9rem' }}
                    >
                      <option value="">Select Investment</option>
                      <option value="Below 1 Lakh">Below 1 Lakh</option>
                      <option value="1 Lakh - 5 Lakh">1 Lakh - 5 Lakh</option>
                      <option value="5 Lakh - 10 Lakh">5 Lakh - 10 Lakh</option>
                      <option value="10 Lakh - 25 Lakh">10 Lakh - 25 Lakh</option>
                      <option value="25 Lakh - 50 Lakh">25 Lakh - 50 Lakh</option>
                      <option value="Above 50 Lakh">Above 50 Lakh</option>
                    </select>
                  </div>
                )}
                
                {(!clientFormFields?.buying_timeline || clientFormFields.buying_timeline.enabled !== false) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <label style={{ fontSize: '0.85rem', color: 'var(--text-secondary)', fontWeight: 500 }}>
                      {clientFormFields?.buying_timeline?.label || 'Buying Timeline'} {Boolean(clientFormFields?.buying_timeline?.required) && <span style={{color: 'red'}}>*</span>}
                    </label>
                    <select 
                      name="buying_timeline" 
                      value={formData.buying_timeline} 
                      onChange={handleChange} 
                      required={Boolean(clientFormFields?.buying_timeline?.required)}
                      style={{ padding: '0.6rem 0.8rem', borderRadius: '6px', border: '1px solid var(--border-light)', fontSize: '0.9rem' }}
                    >
                      <option value="">Select Buying Timeline</option>
                      <option value="Immediate">Immediate</option>
                      <option value="Within 7 Days">Within 7 Days</option>
                      <option value="Within 15 Days">Within 15 Days</option>
                      <option value="Within 30 Days">Within 30 Days</option>
                      <option value="Within 60 Days">Within 60 Days</option>
                      <option value="After 60 Days">After 60 Days</option>
                      <option value="Not Decided">Not Decided</option>
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Action Buttons: Save Draft vs Final Submit */}
          <div style={{ marginTop: '1.25rem', display: 'flex', justifyContent: 'flex-end', gap: '1rem', flexWrap: 'wrap' }}>
            {!isEditMode && (
              <button 
                type="button" 
                onClick={handleSaveDraft}
                disabled={isSavingDraft || isSubmitting}
                style={{ 
                  padding: '0.75rem 1.5rem', 
                  backgroundColor: 'var(--bg-primary)', 
                  color: 'var(--text-primary)', 
                  border: '1px solid var(--border-light)', 
                  borderRadius: '8px', 
                  fontSize: '0.95rem', 
                  fontWeight: 600, 
                  cursor: isSavingDraft ? 'not-allowed' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.5rem',
                  boxShadow: '0 1px 2px rgba(0,0,0,0.05)'
                }}
              >
                <Save size={18} />
                {isSavingDraft ? 'Saving Draft...' : 'Save as Draft (Adhoora Form)'}
              </button>
            )}

            <button 
              type="submit" 
              disabled={isSubmitting || isSavingDraft || Boolean(!isEditMode && duplicateInfo?.isRegisteredReport && !isRegistrationAdmin)}
              title={(!isEditMode && duplicateInfo?.isRegisteredReport && !isRegistrationAdmin) ? `Duplicate Lead Blocked (#${duplicateInfo.lead_ref_id || duplicateInfo.id})` : undefined}
              style={{ 
                padding: '0.75rem 2rem', 
                backgroundColor: (!isEditMode && duplicateInfo?.isRegisteredReport && !isRegistrationAdmin) ? '#94a3b8' : 'var(--accent-color)', 
                color: 'white', 
                border: 'none', 
                borderRadius: '8px', 
                fontSize: '1rem', 
                fontWeight: 600, 
                cursor: (isSubmitting || isSavingDraft || (!isEditMode && duplicateInfo?.isRegisteredReport && !isRegistrationAdmin)) ? 'not-allowed' : 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem'
              }}
            >
              <CheckCircle2 size={20} />
              {(!isEditMode && duplicateInfo?.isRegisteredReport && !isRegistrationAdmin)
                ? `Duplicate Blocked (#${duplicateInfo.lead_ref_id || 'Existing'})`
                : isSubmitting ? (isEditMode ? 'Updating...' : 'Registering & Syncing...') : (isEditMode ? 'Update Client' : 'Final Submit & Register Client')}
            </button>
          </div>

        </form>
        </>
        )}
      </div>

      {/* Bulk Importer Modal */}
      {showImporter && (
        <div style={{ position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh', backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(8px)', zIndex: 1000, display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '1rem' }}>
          <div style={{ backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '16px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)', width: '96vw', maxWidth: '1400px', height: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Modal Header */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem 1.5rem', borderBottom: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <Upload size={20} color="var(--accent-color)" />
                <h3 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--text-primary)', fontWeight: 700 }}>
                  CSV / Excel Bulk Importer
                </h3>
                {importFile && (
                  <span style={{ fontSize: '0.75rem', padding: '0.15rem 0.5rem', borderRadius: '4px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                    📄 {importFile.name}
                  </span>
                )}
              </div>
              <button onClick={() => setShowImporter(false)} style={{ background: 'none', border: 'none', cursor: 'pointer', padding: '0.4rem', borderRadius: '50%', backgroundColor: 'var(--th-bg)' }}><X size={18} color="var(--text-secondary)" /></button>
            </div>
            
            {/* Progress Bar / Steps */}
            <div style={{ display: 'flex', justifyContent: 'center', gap: '2rem', padding: '0.75rem', background: 'var(--bg-surface)', borderBottom: '1px solid var(--border-light)', fontSize: '0.85rem' }}>
              <span style={{ fontWeight: importerStep === 'mapping' ? 700 : 500, color: importerStep === 'mapping' ? 'var(--accent-color)' : 'var(--text-secondary)' }}>
                1. Map File Columns
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>➔</span>
              <span style={{ fontWeight: importerStep === 'preview' ? 700 : 500, color: importerStep === 'preview' ? 'var(--accent-color)' : 'var(--text-secondary)' }}>
                2. Full Preview & Verify ({allMappedData.length || csvRows.length} Rows)
              </span>
            </div>

            {/* Modal Content */}
            <div style={{ flex: 1, overflowY: 'auto', padding: '1.25rem', display: 'flex', flexDirection: 'column' }}>
              {importerStep === 'mapping' ? (
                <div>
                  {/* Default Data Status Selector (for files without Data Status column) */}
                  <div style={{ padding: '0.85rem 1rem', background: 'var(--bg-primary)', border: '1.5px solid var(--border-light)', borderRadius: '10px', marginBottom: '1.25rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        🎯 Default Data Status <span style={{ fontSize: '0.75rem', fontWeight: 500, color: 'var(--text-secondary)' }}>(When &quot;Data Status&quot; column is not in CSV)</span>
                      </div>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>
                        Decides where records will go: <strong>Saved Drafts</strong> (New Lead Registration queue) or <strong>Report</strong> (Registered)
                      </div>
                    </div>
                    <select
                      value={defaultDataStatus}
                      onChange={(e) => setDefaultDataStatus(e.target.value)}
                      style={{ padding: '0.5rem 0.85rem', borderRadius: '6px', border: '1.5px solid var(--accent-color)', fontWeight: 600, fontSize: '0.85rem', background: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: 'pointer' }}
                    >
                      <option value="Verified Data">✅ Verified Data (Lead Registered Report)</option>
                      <option value="Partial Confirmed">⏳ Partial Confirmed (Lead Registered Report)</option>
                      <option value="Saved Drafts">📁 Saved Drafts (New Lead Registration Queue)</option>
                    </select>
                  </div>

                  <p style={{ margin: '0 0 1rem 0', fontSize: '0.9rem', color: 'var(--text-secondary)' }}>
                    Select which column from your CSV/Excel file corresponds to each client registration field. If a field matches automatically, we've preselected it for you.
                  </p>
                  
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', padding: '0.5rem', fontWeight: 600, borderBottom: '2px solid var(--border-light)', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                      <span>System Field Name</span>
                      <span>Your File Column Header</span>
                    </div>
                    {IMPORT_FIELDS.map(field => (
                      <div key={field.key} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', alignItems: 'center', padding: '0.4rem 0.5rem', borderRadius: '6px', borderBottom: '1px solid var(--border-light)', fontSize: '0.9rem' }}>
                        <span style={{ fontWeight: 500, color: 'var(--text-primary)' }}>
                          {field.label} {field.key === 'phone' && <span style={{ color: 'red' }}>*</span>}
                        </span>
                        <select 
                          value={mapping[field.key] || ''} 
                          onChange={(e) => setMapping(prev => ({ ...prev, [field.key]: e.target.value }))}
                          style={{ padding: '0.4rem', borderRadius: '6px', border: '1px solid var(--border-light)', outline: 'none', background: 'var(--bg-surface)', fontSize: '0.85rem' }}
                        >
                          <option value="">-- Don't Map --</option>
                          {csvHeaders.map(h => (
                            <option key={h} value={h}>{h}</option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', flex: 1, gap: '1rem', minHeight: 0 }}>
                  {/* Summary Stats Cards: Clean 4-Card System (Non-Repeating Interactive Filters) */}
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.75rem' }}>
                    {/* Card 1: Total Rows in File */}
                    <div 
                      onClick={() => { setPreviewFilterTab('all'); setPreviewPage(1); }}
                      style={{ 
                        padding: '0.75rem 1rem', 
                        borderRadius: '10px', 
                        background: previewFilterTab === 'all' ? 'var(--nav-active-bg, #eff6ff)' : 'var(--bg-primary)', 
                        border: `2px solid ${previewFilterTab === 'all' ? 'var(--accent-color, #2563eb)' : 'var(--border-light)'}`, 
                        boxShadow: previewFilterTab === 'all' ? '0 2px 8px rgba(37,99,235,0.18)' : 'none',
                        textAlign: 'center',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>{allMappedData.length}</div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>📋 Total Rows in File</div>
                    </div>

                    {/* Card 2: 100% Clean Leads */}
                    <div 
                      onClick={() => { setPreviewFilterTab('clean'); setPreviewPage(1); }}
                      style={{ 
                        padding: '0.75rem 1rem', 
                        borderRadius: '10px', 
                        background: previewFilterTab === 'clean' ? '#d1fae5' : '#ecfdf5', 
                        border: `2px solid ${previewFilterTab === 'clean' ? '#059669' : '#a7f3d0'}`, 
                        boxShadow: previewFilterTab === 'clean' ? '0 2px 8px rgba(5,150,105,0.18)' : 'none',
                        textAlign: 'center',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#047857' }}>{cleanImportData.length}</div>
                      <div style={{ fontSize: '0.78rem', color: '#065f46', fontWeight: 600 }}>🟢 100% Clean Leads</div>
                    </div>

                    {/* Card 3: Potential Matches */}
                    <div 
                      onClick={() => { setPreviewFilterTab('potentialMatches'); setPreviewPage(1); }}
                      style={{ 
                        padding: '0.75rem 1rem', 
                        borderRadius: '10px', 
                        background: previewFilterTab === 'potentialMatches' ? '#ffedd5' : '#fff7ed', 
                        border: `2px solid ${previewFilterTab === 'potentialMatches' ? '#ea580c' : '#fed7aa'}`, 
                        boxShadow: previewFilterTab === 'potentialMatches' ? '0 2px 8px rgba(234,88,12,0.18)' : 'none',
                        textAlign: 'center',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#c2410c' }}>{potentialMatchesImportData.length}</div>
                      <div style={{ fontSize: '0.78rem', color: '#9a3412', fontWeight: 600 }}>🔍 Potential Matches (50–99%)</div>
                    </div>

                    {/* Card 4: Blocked Duplicates */}
                    <div 
                      onClick={() => { setPreviewFilterTab('blocked'); setPreviewPage(1); }}
                      style={{ 
                        padding: '0.75rem 1rem', 
                        borderRadius: '10px', 
                        background: previewFilterTab === 'blocked' ? '#fee2e2' : '#fff1f2', 
                        border: `2px solid ${previewFilterTab === 'blocked' ? '#e11d48' : '#fecdd3'}`, 
                        boxShadow: previewFilterTab === 'blocked' ? '0 2px 8px rgba(225,29,72,0.18)' : 'none',
                        textAlign: 'center',
                        cursor: 'pointer',
                        transition: 'all 0.15s'
                      }}
                    >
                      <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#be123c' }}>{blockedDuplicatesImportData.length}</div>
                      <div style={{ fontSize: '0.78rem', color: '#9f1239', fontWeight: 600 }}>🚨 Blocked Duplicates</div>
                    </div>
                  </div>

                  {/* Informational Alert Banners (Clean, Non-Repeating) */}
                  {blockedDuplicatesImportData.length > 0 && (
                    <div style={{ padding: '0.6rem 1rem', background: '#fff1f2', border: '1px solid #fecdd3', borderRadius: '8px', color: '#9f1239', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <AlertTriangle size={16} color="#e11d48" style={{ flexShrink: 0 }} />
                      <span><strong>Notice:</strong> {blockedDuplicatesImportData.length} client(s) are 100% duplicate or already exist in Lead Registered Report and are safely excluded from import.</span>
                    </div>
                  )}

                  {potentialMatchesImportData.length > 0 && (
                    <div style={{ padding: '0.6rem 1rem', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: '8px', color: '#9a3412', fontSize: '0.82rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <Search size={16} color="#ea580c" style={{ flexShrink: 0 }} />
                      <span><strong>Similarity Notice:</strong> {potentialMatchesImportData.length} row(s) match 50%–99% with existing leads. Click the <strong>Potential Matches</strong> card above to review them before importing.</span>
                    </div>
                  )}

                  {/* Compact Toolbar: Live Search & Rows Per Page */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <Search size={14} style={{ position: 'absolute', left: '0.6rem', color: 'var(--text-secondary)' }} />
                      <input
                        type="text"
                        value={previewSearch}
                        onChange={(e) => { setPreviewSearch(e.target.value); setPreviewPage(1); }}
                        placeholder="Search in preview..."
                        style={{
                          padding: '0.35rem 0.6rem 0.35rem 1.9rem',
                          fontSize: '0.8rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          width: '240px'
                        }}
                      />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      <span>Rows:</span>
                      <select
                        value={previewPageSize}
                        onChange={(e) => { setPreviewPageSize(Number(e.target.value)); setPreviewPage(1); }}
                        style={{
                          padding: '0.3rem 0.5rem',
                          borderRadius: '6px',
                          border: '1px solid var(--border-light)',
                          background: 'var(--bg-surface)',
                          color: 'var(--text-primary)',
                          fontSize: '0.78rem'
                        }}
                      >
                        <option value={20}>20</option>
                        <option value={25}>25</option>
                        <option value={50}>50</option>
                        <option value={100}>100</option>
                        <option value={500}>500</option>
                        <option value={0}>All Rows</option>
                      </select>
                    </div>
                  </div>

                  {/* Full Dynamic Mapped Table */}
                  <div style={{ 
                    flex: 1, 
                    overflow: 'auto', 
                    border: '1px solid var(--border-light)', 
                    borderRadius: '8px', 
                    background: 'var(--bg-surface)',
                    minHeight: '220px',
                    maxHeight: 'calc(92vh - 350px)'
                  }}>
                    {searchedPreviewList.length === 0 ? (
                      <div style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                        No records match your selected filter or search query.
                      </div>
                    ) : (
                      <table style={{ width: 'max-content', minWidth: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: '0.8rem', textAlign: 'left' }}>
                        <thead style={{ background: 'var(--bg-primary)' }}>
                          <tr>
                            <th 
                              className="bulk-preview-sticky-col-1"
                              style={{ 
                                padding: '0.6rem 0.3rem', 
                                fontWeight: 700, 
                                textAlign: 'center', 
                                borderBottom: '2px solid var(--border-light)', 
                                borderRight: '1px solid var(--border-light)' 
                              }}>#</th>
                            <th 
                              className="bulk-preview-sticky-col-2"
                              style={{ 
                                padding: '0.6rem 0.5rem', 
                                fontWeight: 700, 
                                textAlign: 'center', 
                                borderBottom: '2px solid var(--border-light)', 
                                borderRight: '2px solid var(--border-light)' 
                              }}>Duplication Status %</th>
                            {mappedDisplayFields.map(field => (
                              <th key={field.key} style={{ 
                                position: 'sticky',
                                top: 0,
                                zIndex: 10,
                                padding: '0.6rem 0.75rem', 
                                fontWeight: 700, 
                                whiteSpace: 'nowrap', 
                                borderBottom: '2px solid var(--border-light)', 
                                borderRight: '1px solid var(--border-light)',
                                background: 'var(--bg-primary)'
                              }}>
                                {field.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {paginatedPreviewRows.map((row, idx) => {
                            const isDup = row._isDuplicate;
                            const rowBg = isDup ? '#fff1f2' : (row._matchScore >= 75 ? '#fff7ed' : (idx % 2 === 0 ? 'var(--bg-surface)' : 'var(--bg-primary)'));
                            return (
                              <tr 
                                key={idx} 
                                style={{ 
                                  backgroundColor: rowBg
                                }}
                              >
                                <td 
                                  className="bulk-preview-sticky-col-1"
                                  style={{ 
                                    padding: '0.5rem 0.3rem', 
                                    textAlign: 'center', 
                                    color: 'var(--text-secondary)', 
                                    fontSize: '0.75rem', 
                                    fontFamily: 'monospace', 
                                    backgroundColor: rowBg, 
                                    borderBottom: '1px solid var(--border-light)', 
                                    borderRight: '1px solid var(--border-light)' 
                                  }}>
                                  {row._rowNum || idx + 1}
                                </td>
                                <td 
                                  className="bulk-preview-sticky-col-2"
                                  style={{ 
                                    padding: '0.4rem 0.5rem', 
                                    textAlign: 'left', 
                                    backgroundColor: rowBg, 
                                    borderBottom: '1px solid var(--border-light)', 
                                    borderRight: '2px solid var(--border-light)',
                                    boxSizing: 'border-box',
                                    overflow: 'hidden'
                                  }}>
                                  {row._isAlreadyInReport ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem' }}>
                                      <span style={{ fontSize: '0.7rem', fontWeight: 800, padding: '0.15rem 0.5rem', borderRadius: '4px', backgroundColor: '#fee2e2', color: '#be123c', border: '1px solid #fecdd3', whiteSpace: 'nowrap' }}>
                                        🚨 100% In Report
                                      </span>
                                      {row._dupReason && (
                                        <span style={{ fontSize: '0.65rem', color: '#9f1239', fontWeight: 600, maxWidth: '100%', lineHeight: 1.2 }}>
                                          {row._dupReason}
                                        </span>
                                      )}
                                    </div>
                                  ) : isDup ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem' }}>
                                      <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '4px', backgroundColor: '#fef3c7', color: '#92400e', border: '1px solid #fde68a', whiteSpace: 'nowrap' }}>
                                        ⚠️ 100% Duplicate
                                      </span>
                                      {row._dupReason && (
                                        <span style={{ fontSize: '0.65rem', color: '#b45309', fontWeight: 500, maxWidth: '100%', lineHeight: 1.2 }}>
                                          {row._dupReason}
                                        </span>
                                      )}
                                    </div>
                                  ) : (row._matchScore && row._matchScore >= 50) ? (
                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '0.25rem', width: '100%', maxWidth: '100%', boxSizing: 'border-box', overflow: 'hidden' }}>
                                      {/* 1. Header Pill: Match Badge + Location Tag */}
                                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem', width: '100%', boxSizing: 'border-box' }}>
                                        <span style={{ 
                                          fontSize: '0.72rem', 
                                          fontWeight: 800, 
                                          padding: '0.18rem 0.55rem', 
                                          borderRadius: '6px', 
                                          backgroundColor: row._matchScore >= 95 ? '#fee2e2' : (row._matchScore >= 80 ? '#ffedd5' : '#fef9c3'), 
                                          color: row._matchScore >= 95 ? '#be123c' : (row._matchScore >= 80 ? '#c2410c' : '#854d0e'), 
                                          border: `1px solid ${row._matchScore >= 95 ? '#fecdd3' : (row._matchScore >= 80 ? '#fed7aa' : '#fef08a')}`,
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: '0.3rem',
                                          whiteSpace: 'nowrap',
                                          flexShrink: 0,
                                          boxShadow: '0 1px 2px rgba(0,0,0,0.04)'
                                        }}>
                                          {row._matchScore >= 95 ? '🔴' : (row._matchScore >= 80 ? '🟠' : '🟡')} {row._matchScore}% Match
                                        </span>

                                        {(row.district_name || row.district || row.state_name || row.state) && (
                                          <span style={{
                                            fontSize: '0.62rem',
                                            fontWeight: 700,
                                            padding: '0.15rem 0.4rem',
                                            borderRadius: '4px',
                                            background: 'var(--bg-primary, #f1f5f9)',
                                            color: 'var(--text-secondary, #475569)',
                                            border: '1px solid var(--border-light, #cbd5e1)',
                                            whiteSpace: 'nowrap',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            maxWidth: '120px'
                                          }} title={row.district_name || row.district || row.state_name || row.state}>
                                            📍 {row.district_name || row.district || row.state_name || row.state}
                                          </span>
                                        )}
                                      </div>

                                      {/* 2. Clean Structured Reason */}
                                      {(() => {
                                        const cleanReason = row._simDetails?.reason || (row._matchReason ? row._matchReason.replace(/^\d+%\s*Similarity:\s*/i, '').replace(/\s*with\s*#\d+.*$/i, '') : '');
                                        if (!cleanReason) return null;
                                        return (
                                          <div style={{
                                            fontSize: '0.66rem',
                                            color: row._matchScore >= 95 ? '#9f1239' : (row._matchScore >= 80 ? '#9a3412' : '#713f12'),
                                            fontWeight: 600,
                                            lineHeight: 1.25,
                                            width: '100%',
                                            wordBreak: 'break-word',
                                            overflowWrap: 'break-word'
                                          }}>
                                            ⚡ {cleanReason}
                                          </div>
                                        );
                                      })()}

                                      {/* 3. Existing Matched Lead Mini-Card Box */}
                                      {row._matchedRecord && (
                                        <div style={{
                                          width: '100%',
                                          boxSizing: 'border-box',
                                          backgroundColor: 'rgba(255, 255, 255, 0.75)',
                                          border: `1px dashed ${row._matchScore >= 95 ? '#fca5a5' : (row._matchScore >= 80 ? '#fdba74' : '#fde047')}`,
                                          borderRadius: '6px',
                                          padding: '0.25rem 0.45rem',
                                          display: 'flex',
                                          flexDirection: 'column',
                                          gap: '0.12rem',
                                          boxShadow: '0 1px 2px rgba(0,0,0,0.02)',
                                          overflow: 'hidden'
                                        }}>
                                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.3rem', width: '100%' }}>
                                            <span style={{ fontSize: '0.58rem', color: 'var(--text-secondary, #64748b)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.3px', flexShrink: 0 }}>
                                              Existing Lead
                                            </span>
                                            <span style={{
                                              fontSize: '0.62rem',
                                              fontWeight: 800,
                                              fontFamily: 'monospace',
                                              color: 'var(--accent-color, #2563eb)',
                                              background: '#eff6ff',
                                              padding: '0.05rem 0.35rem',
                                              borderRadius: '3px',
                                              border: '1px solid #bfdbfe',
                                              flexShrink: 0
                                            }}>
                                              #{row._matchedRecord.lead_ref_id || row._matchedRecord.id}
                                            </span>
                                          </div>
                                          <div style={{
                                            fontSize: '0.72rem',
                                            fontWeight: 700,
                                            color: 'var(--text-primary, #1e293b)',
                                            whiteSpace: 'nowrap',
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            width: '100%',
                                            boxSizing: 'border-box'
                                          }} title={row._matchedRecord.company || row._matchedRecord.name}>
                                            🏢 {row._matchedRecord.company || row._matchedRecord.name}
                                          </div>
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem' }}>
                                      <span style={{ fontSize: '0.7rem', fontWeight: 700, padding: '0.15rem 0.5rem', borderRadius: '4px', backgroundColor: '#d1fae5', color: '#065f46', border: '1px solid #a7f3d0', whiteSpace: 'nowrap' }}>
                                        🟢 0% Clean
                                      </span>
                                      <span style={{ fontSize: '0.65rem', fontWeight: 600, color: row.data_status === 'Saved Drafts' ? 'var(--text-secondary)' : '#059669' }}>
                                        {row.data_status || 'Saved Drafts'}
                                      </span>
                                    </div>
                                  )}
                                </td>
                                {mappedDisplayFields.map(field => {
                                  let cellVal = row[field.key];
                                  if (field.key === 'assigned_to' && cellVal) {
                                    const member = teamMembers.find(m => (m.user_id === cellVal || m.id === cellVal));
                                    if (member) cellVal = member.emp_name || member.email;
                                  }
                                  return (
                                    <td key={field.key} style={{ padding: '0.5rem 0.75rem', borderBottom: '1px solid var(--border-light)', borderRight: '1px solid var(--border-light)', whiteSpace: 'nowrap', maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {cellVal ? String(cellVal) : <span style={{ color: 'var(--text-secondary)', opacity: 0.5 }}>-</span>}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>

                  {/* Standard Table Pagination */}
                  {searchedPreviewList.length > 0 && previewPageSize > 0 && (
                    <StandardTablePagination
                      currentPage={previewPage}
                      totalRecords={searchedPreviewList.length}
                      pageSize={previewPageSize === 'All' ? 100000 : Number(previewPageSize)}
                      onPageChange={setPreviewPage}
                      onPageSizeChange={(newSize) => {
                        setPreviewPageSize(newSize);
                        setPreviewPage(1);
                      }}
                      style={{ padding: '0.4rem 0.5rem', borderRadius: '0 0 8px 8px' }}
                    />
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div style={{ padding: '0.85rem 1.5rem', borderTop: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: 'var(--bg-primary)' }}>
              {importerStep === 'mapping' ? (
                <>
                  <button onClick={() => setShowImporter(false)} style={{ padding: '0.5rem 1.25rem', border: '1px solid var(--border-light)', borderRadius: '6px', cursor: 'pointer', background: 'var(--bg-surface)', fontWeight: 500 }}>
                    Cancel
                  </button>
                  <button onClick={handleProceedToPreview} disabled={isSubmitting} style={{ padding: '0.5rem 1.25rem', border: 'none', borderRadius: '6px', cursor: 'pointer', background: 'var(--accent-color)', color: 'white', fontWeight: 600 }}>
                    {isSubmitting ? 'Checking duplicates...' : 'Next: Preview & Confirm'}
                  </button>
                </>
              ) : (
                <>
                  <button onClick={() => setImporterStep('mapping')} style={{ padding: '0.5rem 1.25rem', border: '1px solid var(--border-light)', borderRadius: '6px', cursor: 'pointer', background: 'var(--bg-surface)', fontWeight: 600 }}>
                    ‹ Back to Mapping
                  </button>
                  <button
                    onClick={handleConfirmImport}
                    disabled={isSubmitting || (filteredImportData.length === 0 && blockedDuplicatesImportData.length === 0)}
                    style={{
                      padding: '0.5rem 1.5rem',
                      border: 'none',
                      borderRadius: '6px',
                      cursor: (isSubmitting || (filteredImportData.length === 0 && blockedDuplicatesImportData.length === 0)) ? 'not-allowed' : 'pointer',
                      background: filteredImportData.length > 0 ? '#10b981' : (blockedDuplicatesImportData.length > 0 ? '#d97706' : '#a7f3d0'),
                      color: 'white',
                      fontWeight: 700,
                      fontSize: '0.92rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.4rem'
                    }}
                  >
                    <CheckCircle2 size={18} />
                    {isSubmitting
                      ? 'Importing...'
                      : (filteredImportData.length > 0
                        ? `Confirm & Import (${filteredImportData.length} New Clients)`
                        : (blockedDuplicatesImportData.length > 0
                          ? `Save Duplicate Check Log (${blockedDuplicatesImportData.length} Duplicates)`
                          : 'Confirm & Import (0 New Clients)'))}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Centered In-App Notification / Success Modal */}
      {uploadModal && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.72)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 999999,
            padding: '1.25rem',
            animation: 'fadeIn 0.15s ease-out'
          }}
          onClick={() => {
            if (uploadModal.onPrimaryClick) uploadModal.onPrimaryClick();
            else setUploadModal(null);
          }}
        >
          <div
            style={{
              backgroundColor: 'var(--bg-surface, #ffffff)',
              borderRadius: '16px',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35), 0 0 0 1px rgba(0, 0, 0, 0.08)',
              maxWidth: '460px',
              width: '100%',
              padding: '2rem 1.75rem',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '1rem',
              position: 'relative'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close Button */}
            <button
              onClick={() => {
                if (uploadModal.onPrimaryClick) uploadModal.onPrimaryClick();
                else setUploadModal(null);
              }}
              style={{
                position: 'absolute',
                top: '1rem',
                right: '1rem',
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--text-secondary, #64748b)',
                padding: '0.35rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: '6px'
              }}
              title="Close"
            >
              <X size={18} />
            </button>

            {/* Icon */}
            {uploadModal.type === 'error' ? (
              <div
                style={{
                  width: '64px',
                  height: '64px',
                  borderRadius: '50%',
                  backgroundColor: '#fee2e2',
                  color: '#dc2626',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 0 0 8px rgba(239, 68, 68, 0.12)',
                  marginBottom: '0.25rem'
                }}
              >
                <AlertCircle size={36} strokeWidth={2.3} />
              </div>
            ) : (
              <div
                style={{
                  width: '64px',
                  height: '64px',
                  borderRadius: '50%',
                  backgroundColor: '#dcfce7',
                  color: '#16a34a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  boxShadow: '0 0 0 8px rgba(34, 197, 94, 0.15)',
                  marginBottom: '0.25rem'
                }}
              >
                <CheckCircle2 size={36} strokeWidth={2.4} />
              </div>
            )}

            {/* Title */}
            <h3
              style={{
                margin: 0,
                fontSize: '1.35rem',
                fontWeight: 700,
                color: 'var(--text-primary, #0f172a)'
              }}
            >
              {uploadModal.title}
            </h3>

            {/* Details Box */}
            <div
              style={{
                width: '100%',
                backgroundColor: 'var(--bg-subtle, #f8fafc)',
                border: '1px solid var(--border-light, #e2e8f0)',
                borderRadius: '10px',
                padding: '0.9rem 1rem',
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                textAlign: 'left'
              }}
            >
              {uploadModal.fileName && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.84rem', gap: '0.5rem' }}>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>📄 File Name:</span>
                  <strong style={{ color: 'var(--text-primary, #0f172a)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '240px' }} title={uploadModal.fileName}>
                    {uploadModal.fileName}
                  </strong>
                </div>
              )}
              {uploadModal.uploaderName && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>👤 Uploaded By:</span>
                  <strong style={{ color: 'var(--text-primary, #0f172a)' }}>{uploadModal.uploaderName}</strong>
                </div>
              )}
              {uploadModal.batchRef && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>🏷️ Batch Ref ID:</span>
                  <strong style={{ fontFamily: 'monospace', color: '#2563eb' }}>{uploadModal.batchRef}</strong>
                </div>
              )}
              {Number(uploadModal.totalRows || 0) > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>📊 Total Rows in File:</span>
                  <strong style={{ color: 'var(--text-primary, #0f172a)' }}>{Number(uploadModal.totalRows).toLocaleString()} rows</strong>
                </div>
              )}
              {uploadModal.draftsCount > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                  <span style={{ color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    📋 Saved as Drafts:
                  </span>
                  <strong style={{ color: '#d97706', fontSize: '1rem', fontWeight: 700 }}>
                    {uploadModal.draftsCount.toLocaleString()} rows
                  </strong>
                </div>
              )}
              {uploadModal.registeredCount > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.9rem' }}>
                  <span style={{ color: 'var(--text-secondary, #64748b)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    ✅ Registered in Report:
                  </span>
                  <strong style={{ color: '#16a34a', fontSize: '1rem', fontWeight: 700 }}>
                    {uploadModal.registeredCount.toLocaleString()} rows
                  </strong>
                </div>
              )}
              {Number(uploadModal.duplicatesCount || 0) > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>⚠️ Duplicates Skipped:</span>
                  <strong style={{ color: '#b45309' }}>{Number(uploadModal.duplicatesCount).toLocaleString()} rows</strong>
                </div>
              )}
              {Number(uploadModal.failedCount || 0) > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.84rem' }}>
                  <span style={{ color: 'var(--text-secondary, #64748b)' }}>❌ Failed Rows:</span>
                  <strong style={{ color: '#dc2626' }}>{Number(uploadModal.failedCount).toLocaleString()} rows</strong>
                </div>
              )}
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary, #64748b)', marginTop: '0.2rem', lineHeight: 1.5 }}>
                {uploadModal.message}
              </div>
            </div>

            {/* Action Buttons */}
            <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              <button
                onClick={() => {
                  if (uploadModal.onPrimaryClick) uploadModal.onPrimaryClick();
                  else setUploadModal(null);
                }}
                style={{
                  width: '100%',
                  padding: '0.85rem 1.25rem',
                  borderRadius: '8px',
                  border: 'none',
                  backgroundColor: uploadModal.type === 'error' ? '#ef4444' : '#2563eb',
                  color: '#ffffff',
                  fontSize: '0.95rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '0.5rem',
                  boxShadow: uploadModal.type === 'error' ? '0 4px 12px rgba(239, 68, 68, 0.25)' : '0 4px 12px rgba(37, 99, 235, 0.25)',
                  transition: 'all 0.15s ease'
                }}
              >
                {uploadModal.primaryBtnText || 'OK'}
              </button>
              {uploadModal.batchRef && uploadModal.primaryBtnText !== 'View in Upload History' && (
                <button
                  type="button"
                  onClick={() => {
                    const targetBatchId = uploadModal.batchId || null;
                    setUploadModal(null);
                    setSelectedUploadBatchId(targetBatchId);
                    setShowUploadHistory(true);
                  }}
                  style={{
                    width: '100%',
                    padding: '0.65rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light, #cbd5e1)',
                    backgroundColor: 'var(--bg-surface, #ffffff)',
                    color: 'var(--text-primary, #0f172a)',
                    fontSize: '0.88rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '0.45rem'
                  }}
                >
                  <History size={16} /> View in Upload History
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
