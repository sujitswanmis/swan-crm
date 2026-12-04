'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Send, CheckCircle2, AlertCircle, Eye, RefreshCw, Check, ChevronRight, ChevronLeft,
  ShieldCheck, Mail, Megaphone, Filter, Clock, Calendar, Gauge, Plus, Search, Info, Save, Trash2, ChevronDown, X
} from 'lucide-react';
import { crmStyles } from '@/components/common/CRMDesignSystem';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { compileEmailTemplateHtml } from '@/utils/emailTemplateCompiler';
import {
  getEmailCampaignAudienceStats,
  getEmailCampaignAudiencePreview,
  launchEmailBroadcastCampaign,
  saveEmailCampaignDraft,
  getEmailBroadcastCampaignsList,
  getEmailSyncedDepartmentsList,
  getEmailSyncedUserFilterOptions,
  processScheduledEmailQueue,
  cancelScheduledEmailCampaign,
  deleteEmailCampaignRecord
} from '@/app/actions/emailCampaigns';

const EMAIL_AUDIENCE_TYPES = [
  {
    id: 'party',
    label: 'Party Master',
    subtitle: 'Dealers, Distributors & Channel Partners',
    icon: '🏢',
    color: '#0284c7',
    countKey: 'partyCount',
    defaultRecipient: 'party_business_email'
  },
  {
    id: 'leads',
    label: 'Lead Management',
    subtitle: 'Active Leads, Inquiries & Prospects',
    icon: '🎯',
    color: '#10b981',
    countKey: 'leadCount',
    defaultRecipient: 'lead_business_email'
  },
  {
    id: 'end_customers',
    label: 'End Customer Master',
    subtitle: 'Machine Owners, Farmers & Retail Buyers',
    icon: '🚜',
    color: '#16a34a',
    countKey: 'customerCount',
    defaultRecipient: 'end_customer_p1'
  },
  {
    id: 'users',
    label: 'User Manage',
    subtitle: 'Internal Staff, Field Team & Employees',
    icon: '🧑‍💼',
    color: '#8b5cf6',
    countKey: 'userCount',
    defaultRecipient: 'employee'
  }
];

const EMAIL_RECIPIENT_PRIORITIES = {
  leads: [
    { id: 'lead_business_email', label: '🏢 Official Business Email (1st Priority, auto-fallback to CP1)' },
    { id: 'lead_cp1_email', label: '👤 Primary Contact CP1 Email (2nd Priority)' },
    { id: 'lead_cp2_email', label: '👥 Secondary Contact CP2 Email (3rd Priority)' },
    { id: 'lead_all_emails', label: '📢 All Lead Emails (Business + All CPs)' }
  ],
  party: [
    { id: 'party_business_email', label: '🏢 Party Official Email (1st Priority, fallback CP1)' },
    { id: 'party_cp1_email', label: '👤 Party Contact Person 1 Email' },
    { id: 'party_all_emails', label: '📢 All Party Emails (Official + CPs)' }
  ],
  end_customers: [
    { id: 'end_customer_p1', label: '🚜 Primary Customer Email 1' },
    { id: 'end_customer_p2', label: '📧 Alternate Customer Email' },
    { id: 'end_customer_all', label: '📢 Both Primary & Alternate Emails' }
  ],
  users: [
    { id: 'employee', label: '🧑‍💼 Official Company Mail / Staff Email' }
  ]
};

const EMAIL_AUDIENCE_FILTER_FIELDS = {
  leads: [
    { id: 'status', label: 'Pipeline Stage / Status', options: ['01 - New Stage', '02 - Contact Stage', '03 - Qualification Stage', '04 - Follow Up Stage', '05 - Sales Process Stage', '06 - Conversion Stage', '07 - Final Stage', '08 - Transfer to Party'] },
    { id: 'state', label: 'Lead State', options: ['Uttar Pradesh', 'Madhya Pradesh', 'Bihar', 'Punjab', 'Haryana', 'Maharashtra', 'Rajasthan', 'Gujarat', 'Delhi', 'Odisha', 'West Bengal', 'Uttarakhand'] },
    { id: 'priority', label: 'Lead Priority', options: ['High / Hot', 'Medium / Warm', 'Normal / Low'] },
    { id: 'email_status', label: 'Email Availability', options: ['Has Email (Available)', 'No Email (Missing)'] }
  ],
  party: [
    { id: 'state', label: 'State', options: ['Uttar Pradesh', 'Madhya Pradesh', 'Bihar', 'Punjab', 'Haryana', 'Maharashtra', 'Rajasthan', 'Gujarat', 'Delhi', 'Odisha', 'West Bengal', 'Uttarakhand'] },
    { id: 'nature', label: 'Partner Nature / Type', options: ['Exclusive Swan', 'Dealer', 'Distributor', 'Direct Partner'] },
    { id: 'status', label: 'Activation Status', options: ['Active', 'Hold / Payment Hold', 'Draft'] },
    { id: 'email_status', label: 'Email Availability', options: ['Has Email (Available)', 'No Email (Missing)'] }
  ],
  users: [
    { id: 'department', label: 'Department', options: ['Accounts & Finance', 'Administration', 'Customer Support', 'Dispatch', 'Human Resource', 'Information Technology', 'Marketing', 'Operations', 'Production', 'Purchase', 'Sales', 'Sales & Marketing', 'Service'] },
    { id: 'sub_department', label: 'Sub-Department', options: [] },
    { id: 'status', label: 'Employment Status', options: ['Active', 'InActive', 'Resigned'] },
    { id: 'designation', label: 'Role / Designation', options: [] },
    { id: 'role', label: 'Permission Role Preset', options: [] },
    { id: 'company', label: 'Company / Branch Unit', options: [] },
    { id: 'email_status', label: 'Email Availability', options: ['Has Email (Available)', 'No Email (Missing)'] }
  ],
  end_customers: [
    { id: 'state', label: 'State', options: ['Uttar Pradesh', 'Madhya Pradesh', 'Bihar', 'Punjab', 'Haryana', 'Maharashtra', 'Rajasthan', 'Gujarat', 'Delhi', 'Odisha', 'West Bengal', 'Uttarakhand'] },
    { id: 'email_status', label: 'Email Availability', options: ['Has Email (Available)', 'No Email (Missing)'] }
  ]
};

export default function EmailCampaignStudio({
  templates = [],
  smtpAccounts = [],
  branches = [],
  tenantId = null,
  companyOrTenantId = '',
  onRefreshLogs = null
}) {
  const [campaignsList, setCampaignsList] = useState([]);
  const [loadingCampaigns, setLoadingCampaigns] = useState(true);
  const [campaignSearchTerm, setCampaignSearchTerm] = useState('');
  const [campaignStatusFilter, setCampaignStatusFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingCampaignId, setEditingCampaignId] = useState(null);
  const [wizardStage, setWizardStage] = useState(1);

  const [campaignName, setCampaignName] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('All');
  const [selectedAudience, setSelectedAudience] = useState('leads');
  const [recipientPriority, setRecipientPriority] = useState('lead_business_email');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [selectedSmtpAccountId, setSelectedSmtpAccountId] = useState('');
  const [showAllEmailTemplates, setShowAllEmailTemplates] = useState(false);
  const [templateSearchTerm, setTemplateSearchTerm] = useState('');

  const [filterRules, setFilterRules] = useState([
    { id: 'erule_1', field: 'email_status', condition: 'IN', values: ['Has Email (Available)'] }
  ]);
  const [activeDropdownRuleId, setActiveDropdownRuleId] = useState(null);
  const [ruleSearchTerms, setRuleSearchTerms] = useState({});
  const [syncedDepartments, setSyncedDepartments] = useState([]);
  const [syncedUserOptions, setSyncedUserOptions] = useState({});

  const [sendMode, setSendMode] = useState('immediate');
  const [scheduledAt, setScheduledAt] = useState('');
  const [throttleSpeed, setThrottleSpeed] = useState('safe');

  const [stats, setStats] = useState({ partyCount: 0, leadCount: 0, customerCount: 0, userCount: 0 });
  const [loadingStats, setLoadingStats] = useState(true);
  const [samplePreviewRecords, setSamplePreviewRecords] = useState([]);
  const [loadingPreviews, setLoadingPreviews] = useState(false);
  const [previewPage, setPreviewPage] = useState(1);
  const [previewPageSize, setPreviewPageSize] = useState(25);

  const [testEmailAddr, setTestEmailAddr] = useState('');
  const [sendingTest, setSendingTest] = useState(false);
  const [testResult, setTestResult] = useState(null);

  const [savingDraft, setSavingDraft] = useState(false);
  const [draftNotice, setDraftNotice] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [launchProgress, setLaunchProgress] = useState(null);
  const [campaignResult, setCampaignResult] = useState(null);
  const [runningQueue, setRunningQueue] = useState(false);
  const [queueNotice, setQueueNotice] = useState(null);

  const branchOptions = useMemo(() => {
    const names = (branches || []).map(b => b.branch_name || b.name || b.branch_code).filter(Boolean);
    return Array.from(new Set(names));
  }, [branches]);

  useEffect(() => {
    if (!selectedSmtpAccountId && smtpAccounts.length > 0) {
      const def = smtpAccounts.find(a => a.is_default) || smtpAccounts[0];
      setSelectedSmtpAccountId(def?.id || '');
    }
  }, [smtpAccounts, selectedSmtpAccountId]);

  const refreshCampaigns = async () => {
    setLoadingCampaigns(true);
    try {
      const list = await getEmailBroadcastCampaignsList({ tenantId, companyOrTenantId });
      setCampaignsList(list || []);
    } catch (err) {
      console.error('Failed to load email campaigns:', err);
    } finally {
      setLoadingCampaigns(false);
    }
  };

  useEffect(() => {
    refreshCampaigns();
  }, [tenantId, companyOrTenantId]);

  useEffect(() => {
    let mounted = true;
    async function loadOpts() {
      try {
        const [depts, uOpts] = await Promise.all([
          getEmailSyncedDepartmentsList(),
          getEmailSyncedUserFilterOptions({ tenantId })
        ]);
        if (mounted) {
          if (depts?.length) setSyncedDepartments(depts);
          if (uOpts && typeof uOpts === 'object') setSyncedUserOptions(uOpts);
        }
      } catch {}
    }
    loadOpts();
    return () => { mounted = false; };
  }, [tenantId]);

  useEffect(() => {
    const closeOutside = (e) => {
      if (activeDropdownRuleId && !e.target.closest('[data-email-filter-popover="true"]')) {
        setActiveDropdownRuleId(null);
      }
    };
    document.addEventListener('mousedown', closeOutside);
    return () => document.removeEventListener('mousedown', closeOutside);
  }, [activeDropdownRuleId]);

  useEffect(() => {
    let mounted = true;
    async function loadStatsAndPreview() {
      setLoadingStats(true);
      setLoadingPreviews(true);
      try {
        const [sRes, pRes] = await Promise.all([
          getEmailCampaignAudienceStats({ tenantId, branchFilter: selectedBranch, audienceType: selectedAudience, subFilter: filterRules }),
          getEmailCampaignAudiencePreview({ tenantId, audienceType: selectedAudience, branchFilter: selectedBranch, subFilter: filterRules, limit: 200 })
        ]);
        if (mounted) {
          setStats(sRes || { partyCount: 0, leadCount: 0, customerCount: 0, userCount: 0 });
          setSamplePreviewRecords(pRes || []);
          setPreviewPage(1);
        }
      } catch (err) {
        console.error('Email audience load error:', err);
      } finally {
        if (mounted) {
          setLoadingStats(false);
          setLoadingPreviews(false);
        }
      }
    }
    loadStatsAndPreview();
    return () => { mounted = false; };
  }, [tenantId, selectedBranch, selectedAudience, filterRules]);

  const handleSelectAudience = (audId) => {
    setSelectedAudience(audId);
    const audObj = EMAIL_AUDIENCE_TYPES.find(a => a.id === audId);
    if (audObj) setRecipientPriority(audObj.defaultRecipient);
    const fields = EMAIL_AUDIENCE_FILTER_FIELDS[audId] || [];
    setFilterRules([{ id: `erule_${Date.now()}`, field: fields[0]?.id || 'status', condition: 'IN', values: [] }]);
    setActiveDropdownRuleId(null);
    setPreviewPage(1);
  };

  const handleAddRule = () => {
    const fields = EMAIL_AUDIENCE_FILTER_FIELDS[selectedAudience] || [];
    setFilterRules(prev => [...prev, { id: `erule_${Date.now()}_${Math.random()}`, field: fields[0]?.id || 'status', condition: 'IN', values: [] }]);
  };

  const handleRemoveRule = (ruleId) => {
    setFilterRules(prev => {
      if (prev.length <= 1) {
        const fields = EMAIL_AUDIENCE_FILTER_FIELDS[selectedAudience] || [];
        return [{ id: `erule_${Date.now()}`, field: fields[0]?.id || 'status', condition: 'IN', values: [] }];
      }
      return prev.filter(r => r.id !== ruleId);
    });
    if (activeDropdownRuleId === ruleId) setActiveDropdownRuleId(null);
  };

  const handleRuleChange = (ruleId, key, val) => {
    setFilterRules(prev => prev.map(r => r.id !== ruleId ? r : (key === 'field' ? { ...r, field: val, values: [] } : { ...r, [key]: val })));
  };

  const handleToggleRuleValue = (ruleId, optionVal) => {
    setFilterRules(prev => prev.map(r => {
      if (r.id !== ruleId) return r;
      const exists = r.values.includes(optionVal);
      return { ...r, values: exists ? r.values.filter(v => v !== optionVal) : [...r.values, optionVal] };
    }));
  };

  const filteredTemplatesList = useMemo(() => {
    let list = templates || [];
    if (!showAllEmailTemplates) {
      const matched = list.filter(t => {
        const mod = String(t.module_category || '').toLowerCase();
        const cat = String(t.category || '').toLowerCase();
        const pipe = String(t.target_pipeline || '').toLowerCase();
        if (selectedAudience === 'party') return mod === 'party' || mod === 'general' || mod === 'leads' || cat.includes('party') || cat.includes('sales') || !mod;
        if (selectedAudience === 'leads') return mod === 'leads' || mod === 'general' || pipe === 'sales' || cat.includes('sales') || !mod;
        if (selectedAudience === 'end_customers') return mod === 'end_customers' || mod === 'general' || cat.includes('end customer') || cat.includes('service');
        if (selectedAudience === 'users') return mod === 'attendance' || mod === 'leaves' || mod === 'delegation' || mod === 'general' || pipe === 'recruiter' || cat.includes('hr');
        return true;
      });
      if (matched.length > 0) list = matched;
    }
    if (templateSearchTerm.trim()) {
      const q = templateSearchTerm.toLowerCase().trim();
      list = list.filter(t =>
        (t.template_name || '').toLowerCase().includes(q) ||
        (t.subject || '').toLowerCase().includes(q) ||
        (t.category || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [templates, selectedAudience, showAllEmailTemplates, templateSearchTerm]);

  useEffect(() => {
    if (!selectedTemplateId && filteredTemplatesList.length > 0) {
      setSelectedTemplateId(filteredTemplatesList[0].id);
    }
  }, [filteredTemplatesList, selectedTemplateId]);

  const activeTemplate = useMemo(() => {
    return (templates || []).find(t => t.id === selectedTemplateId) || filteredTemplatesList[0] || null;
  }, [templates, selectedTemplateId, filteredTemplatesList]);

  const livePreviewCompiled = useMemo(() => {
    if (!activeTemplate) return null;
    const sample = samplePreviewRecords[0] || { name: 'Shiva Auto Parts', subName: 'Ramesh Kumar', email: 'partner@example.com' };
    return compileEmailTemplateHtml({
      template: activeTemplate,
      data: {
        name: sample.subName || sample.name || 'Valued Partner',
        company: sample.name || 'New Swan Partner',
        email: sample.email || 'partner@example.com',
        phone: '+91 98765 43210',
        lead_ref_id: 'CRM-1024'
      },
      companyName: companyOrTenantId || 'New Swan Group',
      senderName: (smtpAccounts.find(a => a.id === selectedSmtpAccountId)?.from_name) || 'CRM Messaging Hub'
    });
  }, [activeTemplate, samplePreviewRecords, companyOrTenantId, smtpAccounts, selectedSmtpAccountId]);

  const currentTargetCount = useMemo(() => {
    if (selectedAudience === 'party') return stats.partyCount;
    if (selectedAudience === 'leads') return stats.leadCount;
    if (selectedAudience === 'end_customers') return stats.customerCount;
    if (selectedAudience === 'users') return stats.userCount;
    return 0;
  }, [selectedAudience, stats]);

  const handleRunScheduledQueue = async () => {
    setRunningQueue(true);
    setQueueNotice(null);
    try {
      const res = await processScheduledEmailQueue({ maxPerRun: 50 });
      if (res?.success) {
        const s = res.stats || {};
        setQueueNotice(`Queue processed: ${s.scheduledExecuted || 0} scheduled (${s.scheduledSent || 0} sent), ${s.retriesResolved || 0} retries resolved, ${s.recurringSent || 0} recurring rules sent.`);
        await refreshCampaigns();
        if (onRefreshLogs) onRefreshLogs();
      } else {
        setQueueNotice(`Queue error: ${res?.error || 'Failed to process email queue'}`);
      }
    } catch (err) {
      setQueueNotice(`Queue error: ${err.message}`);
    } finally {
      setRunningQueue(false);
    }
  };

  const handleSendTestEmail = async () => {
    if (!selectedTemplateId) return alert('Please select an Email Template first.');
    if (!testEmailAddr || !testEmailAddr.includes('@')) return alert('Please enter a valid test email address.');
    setSendingTest(true);
    setTestResult(null);
    try {
      const res = await launchEmailBroadcastCampaign({
        tenantId,
        companyOrTenantId,
        campaignName: campaignName || 'Test Email Broadcast',
        audienceType: selectedAudience,
        branchFilter: selectedBranch,
        templateId: selectedTemplateId,
        smtpAccountId: selectedSmtpAccountId || null,
        testEmail: testEmailAddr.trim()
      });
      setTestResult(res);
      if (res.success && onRefreshLogs) onRefreshLogs();
    } catch (err) {
      setTestResult({ success: false, error: err.message });
    } finally {
      setSendingTest(false);
    }
  };

  const handleSaveDraft = async () => {
    setSavingDraft(true);
    setDraftNotice(null);
    try {
      const res = await saveEmailCampaignDraft({
        campaignId: editingCampaignId,
        tenantId,
        companyOrTenantId,
        campaignName: campaignName.trim() || `Draft Email ${new Date().toLocaleDateString('en-IN')}`,
        audienceType: selectedAudience,
        branchFilter: selectedBranch,
        subFilter: filterRules,
        templateId: selectedTemplateId || null,
        smtpAccountId: selectedSmtpAccountId || null,
        recipientPriority,
        sendMode,
        scheduledAt,
        throttleSpeed
      });
      if (res.success) {
        setDraftNotice(`✅ ${res.message}`);
        if (res.id) setEditingCampaignId(res.id);
        await refreshCampaigns();
        setTimeout(() => {
          setIsCreateModalOpen(false);
          setDraftNotice(null);
        }, 1000);
      } else {
        setDraftNotice(`❌ ${res.error}`);
      }
    } catch (err) {
      setDraftNotice(`❌ ${err.message}`);
    } finally {
      setSavingDraft(false);
    }
  };

  const handleLaunchCampaign = async () => {
    if (!selectedTemplateId) return alert('Please select an Email Template.');
    if (sendMode === 'scheduled' && !scheduledAt) return alert('Please select scheduled date & time.');
    setShowConfirmModal(false);
    setLaunching(true);
    setCampaignResult(null);
    setLaunchProgress(sendMode === 'scheduled'
      ? `Scheduling email campaign for ${scheduledAt} IST...`
      : `Dispatching throttled emails across ${Number(currentTargetCount || 0).toLocaleString()} contacts with tracking enabled...`);
    try {
      const res = await launchEmailBroadcastCampaign({
        campaignId: editingCampaignId,
        tenantId,
        companyOrTenantId,
        campaignName: campaignName.trim() || `Email Broadcast ${new Date().toLocaleDateString('en-IN')}`,
        audienceType: selectedAudience,
        branchFilter: selectedBranch,
        subFilter: filterRules,
        templateId: selectedTemplateId,
        smtpAccountId: selectedSmtpAccountId || null,
        recipientPriority,
        sendMode,
        scheduledAt,
        throttleSpeed
      });
      setCampaignResult(res);
      await refreshCampaigns();
      if (onRefreshLogs) onRefreshLogs();
      if (res.success) {
        setEditingCampaignId(null);
        setTimeout(() => setIsCreateModalOpen(false), 2200);
      }
    } catch (err) {
      setCampaignResult({ success: false, error: err.message });
    } finally {
      setLaunching(false);
      setLaunchProgress(null);
    }
  };

  const handleCancelScheduledCampaign = async (camp) => {
    if (!confirm(`Cancel scheduled email campaign "${camp.campaignName}"?`)) return;
    try {
      const res = await cancelScheduledEmailCampaign({ campaignId: camp.id, companyOrTenantId });
      if (res?.success) {
        setQueueNotice(res.message || 'Scheduled campaign cancelled.');
        await refreshCampaigns();
      } else {
        setQueueNotice(`Queue error: ${res?.error || 'Could not cancel campaign'}`);
      }
    } catch (err) {
      setQueueNotice(`Queue error: ${err.message}`);
    }
  };

  const handleDeleteCampaignEntry = async (camp) => {
    if (!confirm(`Delete campaign record "${camp.campaignName}"?`)) return;
    try {
      const res = await deleteEmailCampaignRecord({ campaignId: camp.id, companyOrTenantId });
      if (res?.success) {
        await refreshCampaigns();
      } else {
        setQueueNotice(`Queue error: ${res?.error || 'Could not delete campaign'}`);
      }
    } catch (err) {
      setQueueNotice(`Queue error: ${err.message}`);
    }
  };

  const handleOpenCreateModal = (draft = null) => {
    if (draft) {
      setEditingCampaignId(draft.status === 'Draft' ? draft.id : null);
      setCampaignName(draft.campaignName || '');
      setSelectedAudience(draft.audienceType || 'leads');
      setSelectedBranch(draft.branchFilter || 'All');
      setSelectedTemplateId(draft.templateId || '');
      setSelectedSmtpAccountId(draft.smtpAccountId || '');
      if (draft.recipientPriority) setRecipientPriority(draft.recipientPriority);
      setSendMode(draft.sendMode || 'immediate');
      setScheduledAt(draft.scheduledAt || '');
      setThrottleSpeed(draft.throttleSpeed || 'safe');
      if (Array.isArray(draft.subFilters) && draft.subFilters.length > 0 && typeof draft.subFilters[0] === 'object') {
        setFilterRules(draft.subFilters);
      }
    } else {
      setEditingCampaignId(null);
      setCampaignName('');
      setSelectedAudience('leads');
      setRecipientPriority('lead_business_email');
      setFilterRules([{ id: `erule_${Date.now()}`, field: 'email_status', condition: 'IN', values: ['Has Email (Available)'] }]);
      setWizardStage(1);
    }
    setDraftNotice(null);
    setCampaignResult(null);
    setTestResult(null);
    setIsCreateModalOpen(true);
  };

  const filteredCampaigns = useMemo(() => {
    let list = campaignsList || [];
    if (campaignSearchTerm.trim()) {
      const q = campaignSearchTerm.toLowerCase().trim();
      list = list.filter(c =>
        (c.campaignName || '').toLowerCase().includes(q) ||
        (c.templateName || '').toLowerCase().includes(q) ||
        (c.branchFilter || '').toLowerCase().includes(q) ||
        (c.audienceType || '').toLowerCase().includes(q)
      );
    }
    if (campaignStatusFilter !== 'ALL') {
      list = list.filter(c => (c.status || '').toLowerCase() === campaignStatusFilter.toLowerCase());
    }
    return list;
  }, [campaignsList, campaignSearchTerm, campaignStatusFilter]);

  const paginatedCampaigns = useMemo(() => {
    if (pageSize === 100000) return filteredCampaigns;
    const start = (currentPage - 1) * pageSize;
    return filteredCampaigns.slice(start, start + pageSize);
  }, [filteredCampaigns, currentPage, pageSize]);

  const paginatedPreview = useMemo(() => {
    if (previewPageSize === 'All') return samplePreviewRecords;
    const size = Number(previewPageSize) || 25;
    return samplePreviewRecords.slice((previewPage - 1) * size, previewPage * size);
  }, [samplePreviewRecords, previewPage, previewPageSize]);

  const totalPreviewPages = useMemo(() => {
    if (previewPageSize === 'All' || !samplePreviewRecords.length) return 1;
    return Math.ceil(samplePreviewRecords.length / (Number(previewPageSize) || 25)) || 1;
  }, [samplePreviewRecords, previewPageSize]);

  const activeSubFiltersText = useMemo(() => {
    const active = filterRules.filter(r => r.values && r.values.length > 0);
    if (active.length === 0) return 'All Records (Entire Segment)';
    const fields = EMAIL_AUDIENCE_FILTER_FIELDS[selectedAudience] || [];
    return active.map(r => {
      const f = fields.find(x => x.id === r.field);
      return `${f ? f.label : r.field} ${r.condition} [${r.values.join(', ')}]`;
    }).join(' • ');
  }, [filterRules, selectedAudience]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Hero Banner */}
      <div style={{
        background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(59, 130, 246, 0.06) 100%)',
        border: '1px solid var(--border-light)',
        borderRadius: '12px',
        padding: '1.25rem 1.5rem',
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '1rem'
      }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.25rem' }}>
            <span style={{ fontSize: '1.35rem' }}>📢</span>
            <h2 style={{ margin: 0, fontSize: '1.22rem', fontWeight: 800, color: 'var(--text-primary)' }}>
              Email Broadcast Campaigns
            </h2>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '0.15rem 0.55rem', borderRadius: '999px', backgroundColor: 'rgba(16, 185, 129, 0.12)', color: '#059669' }}>
              Multi-SMTP Studio
            </span>
          </div>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
            Bulk, scheduled & tracked email broadcasts to Party Master, Leads, End Customers, or Staff with daily anti-spam throttling.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleRunScheduledQueue}
            disabled={runningQueue}
            className={crmStyles.button}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.58rem 0.95rem', fontSize: '0.82rem',
              fontWeight: 700, borderRadius: '8px', backgroundColor: 'var(--bg-surface)', border: '1px solid rgba(139, 92, 246, 0.35)', color: '#7c3aed', cursor: runningQueue ? 'not-allowed' : 'pointer'
            }}
          >
            <Clock size={14} className={runningQueue ? 'animate-spin' : ''} />
            {runningQueue ? 'Running Queue...' : 'Run Scheduled Queue'}
          </button>

          <button
            type="button"
            onClick={refreshCampaigns}
            disabled={loadingCampaigns}
            className={crmStyles.button}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.58rem 0.95rem', fontSize: '0.82rem',
              fontWeight: 700, borderRadius: '8px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', color: 'var(--text-primary)', cursor: 'pointer'
            }}
          >
            <RefreshCw size={14} className={loadingCampaigns ? 'animate-spin' : ''} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => handleOpenCreateModal()}
            style={{
              display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.62rem 1.3rem', fontSize: '0.86rem',
              fontWeight: 800, borderRadius: '8px', background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)', color: '#fff', border: 'none', cursor: 'pointer', boxShadow: '0 4px 12px rgba(37, 99, 235, 0.3)'
            }}
          >
            <Plus size={16} strokeWidth={3} />
            Add Email Campaign
          </button>
        </div>
      </div>

      {queueNotice && (
        <div style={{
          padding: '0.7rem 1rem', borderRadius: '8px',
          backgroundColor: queueNotice.startsWith('Queue error') ? 'rgba(239, 68, 68, 0.08)' : 'rgba(16, 185, 129, 0.08)',
          border: queueNotice.startsWith('Queue error') ? '1px solid rgba(239, 68, 68, 0.25)' : '1px solid rgba(16, 185, 129, 0.25)',
          color: queueNotice.startsWith('Queue error') ? '#b91c1c' : '#047857',
          fontSize: '0.82rem', fontWeight: 600, display: 'flex', alignItems: 'center', justifyContent: 'space-between'
        }}>
          <span>{queueNotice}</span>
          <button type="button" onClick={() => setQueueNotice(null)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}><X size={14} /></button>
        </div>
      )}

      {/* Quick Stats */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.85rem' }}>
        <div style={{ padding: '0.9rem 1.15rem', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'rgba(37, 99, 235, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem' }}>📧</div>
          <div>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Total Email Campaigns</div>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: 'var(--text-primary)' }}>{campaignsList.length}</div>
          </div>
        </div>
        <div style={{ padding: '0.9rem 1.15rem', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'rgba(16, 185, 129, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem' }}>✅</div>
          <div>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Emails Dispatched</div>
            <div style={{ fontSize: '1.15rem', fontWeight: 800, color: '#059669' }}>{campaignsList.reduce((acc, c) => acc + (c.sentCount || 0), 0).toLocaleString()}</div>
          </div>
        </div>
        <div style={{ padding: '0.9rem 1.15rem', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'rgba(245, 158, 11, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem' }}>🛡️</div>
          <div>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Daily Anti-Spam Cap</div>
            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--text-primary)' }}>Max 3 emails/day per address</div>
          </div>
        </div>
        <div style={{ padding: '0.9rem 1.15rem', borderRadius: '10px', backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '8px', backgroundColor: 'rgba(139, 92, 246, 0.1)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.2rem' }}>🔄</div>
          <div>
            <div style={{ fontSize: '0.74rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Smart Auto-Retry</div>
            <div style={{ fontSize: '0.86rem', fontWeight: 800, color: 'var(--text-primary)' }}>3 Attempts over 3 Days</div>
          </div>
        </div>
      </div>

      {/* Filters & History Table */}
      <div style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '12px', border: '1px solid var(--border-light)', overflow: 'hidden' }}>
        <div style={{ padding: '0.95rem 1.25rem', borderBottom: '1px solid var(--border-light)', display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem' }}>
          <div style={{ position: 'relative', flex: '1 1 260px', maxWidth: '380px' }}>
            <Search size={15} style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
            <input
              type="text"
              placeholder="Search email campaign, template, audience..."
              value={campaignSearchTerm}
              onChange={(e) => { setCampaignSearchTerm(e.target.value); setCurrentPage(1); }}
              style={{ width: '100%', padding: '0.5rem 0.75rem 0.5rem 2.2rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.84rem' }}
            />
          </div>
          <select
            value={campaignStatusFilter}
            onChange={(e) => { setCampaignStatusFilter(e.target.value); setCurrentPage(1); }}
            style={{ padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.84rem', fontWeight: 600 }}
          >
            <option value="ALL">All Statuses</option>
            <option value="Completed">Completed</option>
            <option value="Scheduled">Scheduled</option>
            <option value="Draft">Drafts</option>
            <option value="Cancelled">Cancelled</option>
            <option value="Failed">Failed</option>
          </select>
        </div>

        <div style={{ overflow: 'auto', maxHeight: 'calc(100vh - 340px)', minHeight: '260px' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.84rem', textAlign: 'left' }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 10, backgroundColor: 'var(--bg-surface)', boxShadow: 'inset 0 -1px 0 var(--border-light)' }}>
              <tr>
                <th style={{ padding: '0.85rem 1rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Campaign Name</th>
                <th style={{ padding: '0.85rem 1rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Audience / Branch</th>
                <th style={{ padding: '0.85rem 1rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Template</th>
                <th style={{ padding: '0.85rem 1rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Delivery Stats</th>
                <th style={{ padding: '0.85rem 1rem', fontWeight: 700, color: 'var(--text-secondary)' }}>Status / Schedule</th>
                <th style={{ padding: '0.85rem 1rem', fontWeight: 700, color: 'var(--text-secondary)', textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {paginatedCampaigns.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ padding: '3rem 1rem', textAlign: 'center', color: 'var(--text-secondary)' }}>
                    <Mail size={28} style={{ opacity: 0.3, margin: '0 auto 0.5rem auto' }} />
                    <div style={{ fontWeight: 600 }}>No email broadcast campaigns found yet. Click "+ Add Email Campaign" to launch one.</div>
                  </td>
                </tr>
              ) : (
                paginatedCampaigns.map(c => {
                  const statusTone = c.status === 'Completed' ? { bg: '#dcfce7', fg: '#166534' }
                    : c.status === 'Scheduled' ? { bg: '#dbeafe', fg: '#1e40af' }
                    : c.status === 'Draft' ? { bg: '#fef3c7', fg: '#92400e' }
                    : c.status === 'Cancelled' ? { bg: '#f1f5f9', fg: '#475569' }
                    : { bg: '#fee2e2', fg: '#991b1b' };
                  return (
                    <tr key={c.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                      <td style={{ padding: '0.85rem 1rem', fontWeight: 700 }}>
                        <div>{c.campaignName}</div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                          {c.sentAt ? new Date(c.sentAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                        </div>
                      </td>
                      <td style={{ padding: '0.85rem 1rem' }}>
                        <div style={{ fontWeight: 600, textTransform: 'capitalize' }}>{(c.audienceType || '').replace('_', ' ')}</div>
                        <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{c.branchFilter || 'All'}</div>
                      </td>
                      <td style={{ padding: '0.85rem 1rem' }}>{c.templateName || 'Not Selected'}</td>
                      <td style={{ padding: '0.85rem 1rem' }}>
                        <span style={{ color: '#059669', fontWeight: 700 }}>{c.sentCount || 0} sent</span>
                        <span style={{ color: 'var(--text-secondary)' }}> / {c.totalTargeted || 0}</span>
                        {c.failedCount > 0 && <div style={{ fontSize: '0.72rem', color: '#dc2626' }}>{c.failedCount} failed</div>}
                      </td>
                      <td style={{ padding: '0.85rem 1rem' }}>
                        <span style={{ padding: '0.2rem 0.55rem', borderRadius: '999px', fontSize: '0.74rem', fontWeight: 700, backgroundColor: statusTone.bg, color: statusTone.fg }}>
                          {c.status || 'Completed'}
                        </span>
                        {c.scheduledAt && c.status === 'Scheduled' && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.2rem' }}>{c.scheduledAt} IST</div>
                        )}
                      </td>
                      <td style={{ padding: '0.85rem 1rem', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                          <button
                            type="button"
                            onClick={() => handleOpenCreateModal(c)}
                            style={{ padding: '0.32rem 0.65rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer' }}
                          >
                            {c.status === 'Draft' ? 'Resume Draft' : 'Clone / Reuse'}
                          </button>
                          {c.status === 'Scheduled' && (
                            <button
                              type="button"
                              onClick={() => handleCancelScheduledCampaign(c)}
                              style={{ padding: '0.32rem 0.6rem', borderRadius: '6px', border: '1px solid #fecaca', backgroundColor: '#fef2f2', color: '#b91c1c', fontSize: '0.74rem', fontWeight: 600, cursor: 'pointer' }}
                              title="Cancel Scheduled Campaign"
                            >
                              Cancel
                            </button>
                          )}
                          {['Draft', 'Cancelled', 'Failed'].includes(c.status) && (
                            <button
                              type="button"
                              onClick={() => handleDeleteCampaignEntry(c)}
                              style={{ padding: '0.32rem 0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: '#dc2626', cursor: 'pointer', display: 'inline-flex', alignItems: 'center' }}
                              title="Delete Campaign Record"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <StandardTablePagination
          currentPage={currentPage}
          totalRecords={filteredCampaigns.length}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={(sz) => { setPageSize(sz); setCurrentPage(1); }}
        />
      </div>

      {/* CREATE / EDIT EMAIL BROADCAST MODAL */}
      {isCreateModalOpen && (
        <div
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15, 23, 42, 0.7)', backdropFilter: 'blur(4px)', zIndex: 99999, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          onClick={() => setIsCreateModalOpen(false)}
        >
          <div
            style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '14px', width: '100%', maxWidth: '1060px', maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', border: '1px solid var(--border-light)', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)' }}
            onClick={e => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{ padding: '1.1rem 1.5rem', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', backgroundColor: 'var(--bg-primary)', flexWrap: 'wrap', gap: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                <span style={{ fontSize: '1.35rem' }}>📧</span>
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800 }}>Create Email Broadcast Campaign</h3>
                  <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--text-secondary)' }}>Multi-Branch Audience Filtering, Real HTML Preview & SMTP Throttling</p>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {[1, 2, 3].map(st => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setWizardStage(st)}
                    style={{
                      padding: '0.4rem 0.75rem', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer',
                      border: wizardStage === st ? '1.5px solid #2563eb' : '1px solid var(--border-light)',
                      backgroundColor: wizardStage === st ? '#eff6ff' : 'var(--bg-surface)',
                      color: wizardStage === st ? '#1d4ed8' : 'var(--text-secondary)'
                    }}
                  >
                    {st === 1 ? '1. Audience & Filter' : st === 2 ? '2. Template & Priority' : '3. SMTP & Schedule'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  disabled={savingDraft}
                  style={{ padding: '0.4rem 0.75rem', borderRadius: '8px', fontSize: '0.78rem', fontWeight: 700, cursor: 'pointer', border: '1px solid #f59e0b', backgroundColor: '#fffbeb', color: '#b45309', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                >
                  <Save size={13} /> {savingDraft ? 'Saving...' : 'Save Draft'}
                </button>
                <button type="button" onClick={() => setIsCreateModalOpen(false)} style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}><X size={18} /></button>
              </div>
            </div>

            {draftNotice && (
              <div style={{ padding: '0.6rem 1.5rem', backgroundColor: '#fffbeb', borderBottom: '1px solid #fde68a', fontSize: '0.82rem', fontWeight: 600 }}>{draftNotice}</div>
            )}

            {/* Modal Body */}
            <div style={{ padding: '1.35rem 1.5rem', overflowY: 'auto', flex: 1 }}>
              {wizardStage === 1 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1.4fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '0.35rem' }}>Campaign Name:</label>
                      <input
                        type="text"
                        placeholder="e.g. Monthly Dealer Scheme Newsletter"
                        value={campaignName}
                        onChange={e => setCampaignName(e.target.value)}
                        style={{ width: '100%', padding: '0.55rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}
                      />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.8rem', fontWeight: 700, display: 'block', marginBottom: '0.35rem' }}>Target Branch Filter:</label>
                      <select
                        value={selectedBranch}
                        onChange={e => setSelectedBranch(e.target.value)}
                        style={{ width: '100%', padding: '0.55rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}
                      >
                        <option value="All">🌐 All Branches (Universal)</option>
                        {branchOptions.map(b => <option key={b} value={b}>{b}</option>)}
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '0.75rem' }}>
                    {EMAIL_AUDIENCE_TYPES.map(aud => {
                      const isSel = selectedAudience === aud.id;
                      const cnt = stats[aud.countKey] || 0;
                      return (
                        <div
                          key={aud.id}
                          onClick={() => handleSelectAudience(aud.id)}
                          style={{
                            padding: '0.9rem 1rem', borderRadius: '10px', cursor: 'pointer',
                            border: isSel ? `2px solid ${aud.color}` : '1px solid var(--border-light)',
                            backgroundColor: isSel ? `${aud.color}10` : 'var(--bg-primary)'
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '1.35rem' }}>{aud.icon}</span>
                            <span style={{ fontSize: '0.82rem', fontWeight: 800, color: aud.color }}>
                              {loadingStats ? '...' : `${cnt.toLocaleString()} Total`}
                            </span>
                          </div>
                          <div style={{ fontWeight: 800, fontSize: '0.92rem', marginTop: '0.3rem' }}>{aud.label}</div>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>{aud.subtitle}</div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Dynamic Filter Builder */}
                  <div style={{ padding: '1rem', borderRadius: '10px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                        <span style={{ fontSize: '0.84rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                          <Filter size={14} color="#2563eb" /> Dynamic Filter Builder
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const fields = EMAIL_AUDIENCE_FILTER_FIELDS[selectedAudience] || [];
                            setFilterRules([{ id: `erule_${Date.now()}`, field: fields[0]?.id || 'status', condition: 'IN', values: [] }]);
                            setActiveDropdownRuleId(null);
                          }}
                          style={{ padding: '0.2rem 0.55rem', borderRadius: '999px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: 'var(--text-secondary)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                        >
                          Clear All Filters
                        </button>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                          Active: <strong style={{ color: '#2563eb' }}>{activeSubFiltersText}</strong>
                        </span>
                        <button type="button" onClick={handleAddRule} style={{ padding: '0.25rem 0.65rem', borderRadius: '6px', border: '1px solid #2563eb', backgroundColor: '#eff6ff', color: '#1d4ed8', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}>+ Add Rule</button>
                      </div>
                    </div>

                    {filterRules.map(rule => {
                      const fields = EMAIL_AUDIENCE_FILTER_FIELDS[selectedAudience] || [];
                      const fieldObj = fields.find(f => f.id === rule.field) || fields[0];
                      const opts = (selectedAudience === 'users' && syncedUserOptions[rule.field]?.length > 0)
                        ? syncedUserOptions[rule.field]
                        : (rule.field === 'department' && syncedDepartments.length > 0)
                          ? syncedDepartments
                          : (fieldObj?.options || []);
                      const isOpen = activeDropdownRuleId === rule.id;
                      const q = (ruleSearchTerms[rule.id] || '').toLowerCase();
                      const visOpts = opts.filter(o => String(o).toLowerCase().includes(q));

                      return (
                        <div key={rule.id} style={{ display: 'grid', gridTemplateColumns: '180px 120px 1fr 36px', gap: '0.6rem', alignItems: 'start' }}>
                          <select value={rule.field} onChange={e => handleRuleChange(rule.id, 'field', e.target.value)} style={{ padding: '0.48rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.8rem' }}>
                            {fields.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
                          </select>
                          <select value={rule.condition} onChange={e => handleRuleChange(rule.id, 'condition', e.target.value)} style={{ padding: '0.48rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.8rem' }}>
                            <option value="IN">IN</option>
                            <option value="NOT_IN">NOT IN</option>
                            <option value="EQUALS">EQUALS</option>
                          </select>
                          <div style={{ position: 'relative' }} data-email-filter-popover="true">
                            <button
                              type="button"
                              onClick={() => setActiveDropdownRuleId(isOpen ? null : rule.id)}
                              style={{ width: '100%', textAlign: 'left', padding: '0.48rem 0.7rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontSize: '0.8rem', cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                            >
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {rule.values?.length ? `${rule.values.length} selected (${rule.values.slice(0, 2).join(', ')})` : 'Select values (optional = all)'}
                              </span>
                              <ChevronDown size={14} />
                            </button>
                            {isOpen && (
                              <div style={{ position: 'absolute', top: '105%', left: 0, right: 0, maxHeight: '210px', overflowY: 'auto', zIndex: 50, backgroundColor: 'var(--bg-surface)', border: '1px solid var(--border-light)', borderRadius: '8px', boxShadow: '0 10px 25px rgba(0,0,0,0.15)', padding: '0.5rem' }}>
                                <input
                                  type="text"
                                  placeholder="Search..."
                                  value={ruleSearchTerms[rule.id] || ''}
                                  onChange={e => setRuleSearchTerms(prev => ({ ...prev, [rule.id]: e.target.value }))}
                                  style={{ width: '100%', padding: '0.35rem 0.5rem', marginBottom: '0.4rem', borderRadius: '4px', border: '1px solid var(--border-light)', fontSize: '0.78rem' }}
                                />
                                {visOpts.map(opt => (
                                  <label key={opt} style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', padding: '0.28rem 0.35rem', fontSize: '0.78rem', cursor: 'pointer' }}>
                                    <input type="checkbox" checked={rule.values.includes(opt)} onChange={() => handleToggleRuleValue(rule.id, opt)} />
                                    <span>{opt}</span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </div>
                          <button type="button" onClick={() => handleRemoveRule(rule.id)} style={{ padding: '0.45rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: '#dc2626', cursor: 'pointer' }}><Trash2 size={14} /></button>
                        </div>
                      );
                    })}
                  </div>

                  {/* Recipients Preview */}
                  <div style={{ borderRadius: '10px', border: '1px solid var(--border-light)', overflow: 'hidden' }}>
                    <div style={{ padding: '0.65rem 1rem', backgroundColor: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.8rem', fontWeight: 700 }}>
                      <span>Targeted Recipients Full Preview ({samplePreviewRecords.filter(r => r.email && r.email !== 'N/A').length} with email out of {samplePreviewRecords.length} loaded)</span>
                      <select value={previewPageSize} onChange={e => { setPreviewPageSize(e.target.value); setPreviewPage(1); }} style={{ fontSize: '0.76rem', padding: '0.2rem 0.45rem', borderRadius: '4px', border: '1px solid var(--border-light)' }}>
                        <option value={25}>25 rows</option>
                        <option value={50}>50 rows</option>
                        <option value="All">All</option>
                      </select>
                    </div>
                    <div style={{ maxHeight: '220px', overflowY: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                        <thead style={{ position: 'sticky', top: 0, backgroundColor: 'var(--bg-surface)', borderBottom: '1px solid var(--border-light)' }}>
                          <tr>
                            <th style={{ padding: '0.5rem 0.75rem', textAlign: 'left' }}>Recipient / Firm</th>
                            <th style={{ padding: '0.5rem 0.75rem', textAlign: 'left' }}>Contact Person</th>
                            <th style={{ padding: '0.5rem 0.75rem', textAlign: 'left' }}>Email Address</th>
                            <th style={{ padding: '0.5rem 0.75rem', textAlign: 'left' }}>Tag / Branch</th>
                          </tr>
                        </thead>
                        <tbody>
                          {loadingPreviews ? (
                            <tr><td colSpan={4} style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>Loading matching email recipients...</td></tr>
                          ) : paginatedPreview.length === 0 ? (
                            <tr><td colSpan={4} style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-secondary)' }}>No matching contacts found.</td></tr>
                          ) : paginatedPreview.map(rec => (
                            <tr key={rec.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                              <td style={{ padding: '0.45rem 0.75rem', fontWeight: 600 }}>{rec.name}</td>
                              <td style={{ padding: '0.45rem 0.75rem', color: 'var(--text-secondary)' }}>{rec.subName}</td>
                              <td style={{ padding: '0.45rem 0.75rem', color: rec.email === 'N/A' ? '#dc2626' : '#059669', fontWeight: 600 }}>{rec.email}</td>
                              <td style={{ padding: '0.45rem 0.75rem', color: 'var(--text-secondary)' }}>{rec.tag}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    {samplePreviewRecords.length > 0 && (
                      <div style={{ padding: '0.5rem 1rem', backgroundColor: 'var(--bg-primary)', borderTop: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.76rem' }}>
                        <span style={{ color: 'var(--text-secondary)' }}>
                          Page <strong>{previewPage}</strong> of <strong>{totalPreviewPages}</strong> ({samplePreviewRecords.length} loaded)
                        </span>
                        <div style={{ display: 'flex', gap: '0.4rem' }}>
                          <button
                            type="button"
                            onClick={() => setPreviewPage(p => Math.max(1, p - 1))}
                            disabled={previewPage <= 1}
                            style={{ padding: '0.25rem 0.6rem', borderRadius: '5px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: previewPage <= 1 ? 'var(--text-secondary)' : 'var(--text-primary)', cursor: previewPage <= 1 ? 'not-allowed' : 'pointer', fontWeight: 600 }}
                          >
                            &lt; Prev
                          </button>
                          <button
                            type="button"
                            onClick={() => setPreviewPage(p => Math.min(totalPreviewPages, p + 1))}
                            disabled={previewPage >= totalPreviewPages}
                            style={{ padding: '0.25rem 0.6rem', borderRadius: '5px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', color: previewPage >= totalPreviewPages ? 'var(--text-secondary)' : 'var(--text-primary)', cursor: previewPage >= totalPreviewPages ? 'not-allowed' : 'pointer', fontWeight: 600 }}
                          >
                            Next &gt;
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {wizardStage === 2 && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.15fr', gap: '1.25rem' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    <div>
                      <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '0.35rem' }}>Recipient Email Priority:</label>
                      <select
                        value={recipientPriority}
                        onChange={e => setRecipientPriority(e.target.value)}
                        style={{ width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem' }}
                      >
                        {(EMAIL_RECIPIENT_PRIORITIES[selectedAudience] || []).map(p => (
                          <option key={p.id} value={p.id}>{p.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.35rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                        <label style={{ fontSize: '0.82rem', fontWeight: 700, margin: 0 }}>Search Visual / HTML Email Template ({filteredTemplatesList.length}):</label>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.74rem', color: 'var(--text-secondary)', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={showAllEmailTemplates}
                            onChange={e => setShowAllEmailTemplates(e.target.checked)}
                          />
                          <span>Show templates from all 10 categories</span>
                        </label>
                      </div>
                      <input
                        type="text"
                        placeholder="Search email template..."
                        value={templateSearchTerm}
                        onChange={e => setTemplateSearchTerm(e.target.value)}
                        style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', fontSize: '0.82rem' }}
                      />
                    </div>
                    <div style={{ maxHeight: '340px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.45rem', paddingRight: '0.25rem' }}>
                      {filteredTemplatesList.map(tpl => {
                        const isSel = selectedTemplateId === tpl.id;
                        return (
                          <div
                            key={tpl.id}
                            onClick={() => setSelectedTemplateId(tpl.id)}
                            style={{
                              padding: '0.7rem 0.85rem', borderRadius: '8px', cursor: 'pointer',
                              border: isSel ? '1.5px solid #2563eb' : '1px solid var(--border-light)',
                              backgroundColor: isSel ? '#eff6ff' : 'var(--bg-primary)'
                            }}
                          >
                            <div style={{ fontWeight: 700, fontSize: '0.84rem', color: 'var(--text-primary)' }}>{tpl.template_name}</div>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', marginTop: '0.15rem' }}>{tpl.subject}</div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div style={{ border: '1px solid var(--border-light)', borderRadius: '10px', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                    <div style={{ padding: '0.65rem 1rem', backgroundColor: 'var(--bg-primary)', borderBottom: '1px solid var(--border-light)', fontSize: '0.8rem', fontWeight: 700 }}>
                      Live Compiled HTML Preview {livePreviewCompiled?.subject ? `— Subject: ${livePreviewCompiled.subject}` : ''}
                    </div>
                    <iframe
                      title="Email Broadcast Live Preview"
                      srcDoc={livePreviewCompiled?.html || '<div style="padding:2rem;color:#64748b;font-family:sans-serif">Select a template to preview.</div>'}
                      style={{ width: '100%', height: '420px', border: 'none', backgroundColor: '#ffffff' }}
                    />
                  </div>
                </div>
              )}

              {wizardStage === 3 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1.15rem' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div>
                      <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '0.35rem' }}>Outbound SMTP Server Account:</label>
                      <select
                        value={selectedSmtpAccountId}
                        onChange={e => setSelectedSmtpAccountId(e.target.value)}
                        style={{ width: '100%', padding: '0.58rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}
                      >
                        <option value="">Workspace Default SMTP</option>
                        {smtpAccounts.map(acc => (
                          <option key={acc.id} value={acc.id}>{acc.account_name} ({acc.from_email || acc.username || acc.host})</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '0.35rem' }}>Throttle Speed (Anti-Spam Safeguard):</label>
                      <select
                        value={throttleSpeed}
                        onChange={e => setThrottleSpeed(e.target.value)}
                        style={{ width: '100%', padding: '0.58rem 0.75rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}
                      >
                        <option value="safe">Safe (1.2s delay / ~50 emails/min - Recommended)</option>
                        <option value="standard">Standard (0.7s delay / ~85 emails/min)</option>
                        <option value="fast">Fast (0.25s delay - High-Quota SES/SendGrid)</option>
                      </select>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                    <div style={{ padding: '1rem', borderRadius: '10px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
                      <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '0.5rem' }}>Send Mode (IST):</label>
                      <div style={{ display: 'flex', gap: '0.6rem', marginBottom: '0.75rem' }}>
                        <button type="button" onClick={() => setSendMode('immediate')} style={{ flex: 1, padding: '0.5rem', borderRadius: '8px', border: sendMode === 'immediate' ? '1.5px solid #2563eb' : '1px solid var(--border-light)', backgroundColor: sendMode === 'immediate' ? '#eff6ff' : 'var(--bg-surface)', fontWeight: 700, cursor: 'pointer' }}>🚀 Send Immediately</button>
                        <button type="button" onClick={() => setSendMode('scheduled')} style={{ flex: 1, padding: '0.5rem', borderRadius: '8px', border: sendMode === 'scheduled' ? '1.5px solid #2563eb' : '1px solid var(--border-light)', backgroundColor: sendMode === 'scheduled' ? '#eff6ff' : 'var(--bg-surface)', fontWeight: 700, cursor: 'pointer' }}>🕒 Schedule (IST)</button>
                      </div>
                      {sendMode === 'scheduled' && (
                        <input
                          type="datetime-local"
                          value={scheduledAt}
                          onChange={e => setScheduledAt(e.target.value)}
                          style={{ width: '100%', padding: '0.5rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}
                        />
                      )}
                    </div>

                    <div style={{ padding: '1rem', borderRadius: '10px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)' }}>
                      <label style={{ fontSize: '0.82rem', fontWeight: 700, display: 'block', marginBottom: '0.5rem' }}>Send Single Test Email Before Broadcast:</label>
                      <div style={{ display: 'flex', gap: '0.5rem' }}>
                        <input
                          type="email"
                          placeholder="yourname@company.com"
                          value={testEmailAddr}
                          onChange={e => setTestEmailAddr(e.target.value)}
                          style={{ flex: 1, padding: '0.5rem 0.75rem', borderRadius: '6px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)' }}
                        />
                        <button type="button" onClick={handleSendTestEmail} disabled={sendingTest} style={{ padding: '0.5rem 0.9rem', borderRadius: '6px', border: 'none', backgroundColor: '#10b981', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                          {sendingTest ? 'Sending...' : 'Test Send'}
                        </button>
                      </div>
                      {testResult && (
                        <div style={{ marginTop: '0.5rem', fontSize: '0.78rem', fontWeight: 600, color: testResult.success ? '#059669' : '#dc2626' }}>
                          {testResult.message || testResult.error}
                        </div>
                      )}
                    </div>
                  </div>

                  {launching && launchProgress && (
                    <div style={{ padding: '0.8rem 1rem', borderRadius: '8px', backgroundColor: '#eff6ff', border: '1px solid #bfdbfe', color: '#1d4ed8', fontWeight: 600, fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                      <RefreshCw size={15} className="animate-spin" />
                      <span>{launchProgress}</span>
                    </div>
                  )}

                  {campaignResult && (
                    <div style={{ padding: '0.85rem 1rem', borderRadius: '8px', backgroundColor: campaignResult.success ? '#dcfce7' : '#fee2e2', color: campaignResult.success ? '#166534' : '#991b1b', fontWeight: 600, fontSize: '0.84rem' }}>
                      {campaignResult.message || campaignResult.error}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div style={{ padding: '0.95rem 1.5rem', borderTop: '1px solid var(--border-light)', backgroundColor: 'var(--bg-primary)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Selected Segment: <strong style={{ color: 'var(--text-primary)' }}>{currentTargetCount.toLocaleString()} contacts</strong> • Open & Click Tracking Enabled
              </div>
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                {wizardStage > 1 && (
                  <button type="button" onClick={() => setWizardStage(s => s - 1)} style={{ padding: '0.55rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)', backgroundColor: 'var(--bg-surface)', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    <ChevronLeft size={15} /> Back
                  </button>
                )}
                {wizardStage < 3 ? (
                  <button type="button" onClick={() => setWizardStage(s => s + 1)} style={{ padding: '0.55rem 1.15rem', borderRadius: '8px', border: 'none', backgroundColor: '#2563eb', color: '#fff', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                    Next Step <ChevronRight size={15} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowConfirmModal(true)}
                    disabled={launching}
                    style={{ padding: '0.55rem 1.35rem', borderRadius: '8px', border: 'none', backgroundColor: '#16a34a', color: '#fff', fontWeight: 800, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
                  >
                    <Send size={15} /> {launching ? 'Processing...' : (sendMode === 'scheduled' ? 'Schedule Email Broadcast' : 'Launch Email Broadcast')}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation Modal */}
      {showConfirmModal && (
        <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(15,23,42,0.75)', zIndex: 100000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
          <div style={{ backgroundColor: 'var(--bg-surface)', borderRadius: '12px', padding: '1.5rem', maxWidth: '460px', width: '100%', border: '1px solid var(--border-light)' }}>
            <h3 style={{ margin: '0 0 0.5rem 0', fontSize: '1.05rem', fontWeight: 800 }}>Confirm Email Broadcast Launch</h3>
            <p style={{ margin: '0 0 1rem 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
              {sendMode === 'scheduled'
                ? `Schedule campaign "${campaignName || 'Email Broadcast'}" for ${scheduledAt} IST across ${currentTargetCount} contacts?`
                : `Send "${campaignName || 'Email Broadcast'}" now to ${currentTargetCount} matching contacts (max 3/day anti-spam cap applies)?`}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.6rem' }}>
              <button type="button" onClick={() => setShowConfirmModal(false)} style={{ padding: '0.5rem 1rem', borderRadius: '6px', border: '1px solid var(--border-light)', background: 'transparent', cursor: 'pointer' }}>Cancel</button>
              <button type="button" onClick={handleLaunchCampaign} style={{ padding: '0.5rem 1.25rem', borderRadius: '6px', border: 'none', background: '#16a34a', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>Confirm & Proceed</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
