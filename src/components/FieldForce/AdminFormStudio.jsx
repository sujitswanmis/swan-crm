'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Plus, Edit2, Trash2, Check, X, ArrowLeft, Download, Eye, FileText,
  MapPin, Camera, PenTool, List, Type, Hash, Calendar, CheckSquare, Layers,
  Save, RefreshCw, Settings, Layout, Search, Clock, Tag, User, Users,
  Building, Shield, Phone, Mail, FileCheck, CheckCircle2, AlertTriangle,
  Move, Copy, Sliders, ChevronDown, ChevronRight, Bell, Filter, GitBranch, History
} from 'lucide-react';
import { getTenantCustomForms, saveCustomForm, getFormSubmissions } from '@/app/actions/fieldFormStudio';
import { getTeamMembers } from '@/app/actions/team';
import { ColumnResizer, useTableColumnResize } from '@/utils/tableColumnResize';
import StandardTablePagination from '@/components/common/StandardTablePagination';
import { ExportSplitButton, useDataPowers } from '@/components/common/TableDataActions';
import { downloadExcelRows, downloadCsvRows } from '@/utils/excelTemplateBuilder';

// Complete 36 Predefined Custom Field Types (Identical to TrackWick Specification)
export const PREDEFINED_FIELD_TYPES = [
  { type: 'barcode', label: 'Barcode', icon: '║▌' },
  { type: 'boolean', label: 'Boolean', icon: '⚯' },
  { type: 'city', label: 'City', icon: '🏙️' },
  { type: 'country', label: 'Country', icon: '🌐' },
  { type: 'custom_entity', label: 'Custom Entity', icon: '📦' },
  { type: 'customer', label: 'Customer', icon: '👥' },
  { type: 'customer_user', label: 'Customer User', icon: '👤' },
  { type: 'date', label: 'Date', icon: '📅' },
  { type: 'date_range', label: 'Date Range', icon: '↔️' },
  { type: 'date_time', label: 'Date Time', icon: '🕒' },
  { type: 'day', label: 'Day', icon: '🗓️' },
  { type: 'distance', label: 'Distance', icon: '📏' },
  { type: 'district', label: 'District', icon: '📍' },
  { type: 'doc', label: 'Doc', icon: '📄' },
  { type: 'duration', label: 'Duration', icon: '⏱️' },
  { type: 'email', label: 'Email', icon: '✉️' },
  { type: 'employee', label: 'Employee', icon: '👔' },
  { type: 'employee_entity', label: 'Employee Entity', icon: '🏷️' },
  { type: 'form', label: 'Form', icon: '📋' },
  { type: 'form_table', label: 'Form Table', icon: '▦' },
  { type: 'geo', label: 'Geo', icon: '📍' },
  { type: 'list', label: 'List', icon: '☰' },
  { type: 'mobile', label: 'Mobile', icon: '📱' },
  { type: 'multiple_selection', label: 'Multiple Selection', icon: '☑️' },
  { type: 'number', label: 'Number', icon: '123' },
  { type: 'picture', label: 'Picture', icon: '🖼️' },
  { type: 'picture_geo', label: 'Picture with Geo', icon: '📷' },
  { type: 'pictures', label: 'Pictures', icon: '🖼️🖼️' },
  { type: 'pictures_geo', label: 'Pictures with Geo', icon: '📷📷' },
  { type: 'product', label: 'Product', icon: '⚙️' },
  { type: 'rating', label: 'Rating', icon: '⭐' },
  { type: 'signature', label: 'Signature', icon: '✍️' },
  { type: 'sound', label: 'Sound', icon: '🔊' },
  { type: 'state', label: 'State', icon: '🗺️' },
  { type: 'text', label: 'Text', icon: 'T' },
  { type: 'textarea', label: 'Textarea', icon: '¶' },
  { type: 'time', label: 'Time', icon: '⏰' },
  { type: 'url', label: 'Url', icon: '🔗' },
  { type: 'label', label: 'label', icon: '🏷️' },
  { type: 'field_area', label: 'Field Area', icon: '📐' }
];

const STUDIO_TABLES = {
  forms: {
    label: 'Custom forms',
    columns: [
      ['title', 'Form Title', 220], ['code', 'Code', 145], ['target', 'Target Data Type', 155],
      ['fields', 'Total Fields', 105], ['status', 'Status', 110], ['actions', 'Actions', 200]
    ]
  },
  history: {
    label: 'Form audit history',
    columns: [
      ['action', 'Action', 135], ['old', 'Old Value', 160], ['new', 'New Value', 160],
      ['by', 'Action by', 145], ['date', 'Date / Time (IST)', 165]
    ]
  },
  submissions: {
    label: 'Form submissions',
    columns: [
      ['date', 'Date (IST)', 175], ['party', 'Party / Client', 205], ['mode', 'Connectivity Mode', 155],
      ['geofence', 'Geofence', 120], ['gps', 'GPS Lat / Lng', 165]
    ]
  }
};

function StudioTable({ name, rows, children }) {
  const { label, columns } = STUDIO_TABLES[name];
  const widths = Object.fromEntries(columns.map(([key, , width]) => [key, width]));
  const { colWidths, resizingCol, handleResizeStart, resetColWidth, getTotalTableWidth } =
    useTableColumnResize('field_studio_' + name + '_widths_v1', widths);
  const [currentPage, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('crmPageNavSettings') || '{}').defaultPageSize;
      return saved === 'All' ? 100000 : Math.max(1, parseInt(saved, 10) || 25);
    } catch { return 25; }
  });
  const page = Math.min(currentPage, Math.max(1, Math.ceil(rows.length / pageSize)));
  const start = (page - 1) * pageSize;

  return (
    <div className="crm-saas-card min-w-0 max-md:overflow-visible overflow-hidden bg-surface border border-solid border-line">
      <div className="overflow-auto max-h-[clamp(16rem,60dvh,56rem)]">
        <table
          aria-label={label}
          data-column-resize-managed="true"
          className="w-full table-fixed text-left text-[13px] border-collapse [overflow-wrap:anywhere]"
          style={{ minWidth: getTotalTableWidth() }}
        >
          <thead className="sticky top-0 z-10">
            <tr>
              {columns.map(([key, title], index) => {
                const last = index === columns.length - 1;
                return (
                  <th
                    key={key}
                    className={`sticky top-0 z-10 box-border min-w-[70px] p-2 bg-raised text-ink font-bold border-b border-solid border-line ${
                      key === 'actions' ? 'text-right' : 'text-left'
                    }`}
                    style={last ? undefined : { width: colWidths[key] }}
                  >
                    {title}
                    {!last && <ColumnResizer colKey={key} isResizing={resizingCol === key}
                      onResizeStart={handleResizeStart} onReset={resetColWidth} />}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.slice(start, start + pageSize).map((item, index) => children(item, start + index))}
            {!rows.length && <tr><td colSpan={columns.length} className="py-5 text-center text-muted">No records yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {rows.length > 0 && <StandardTablePagination
        currentPage={page} pageSize={pageSize} totalRecords={rows.length}
        onPageChange={setPage}
        onPageSizeChange={size => { setPageSize(size); setPage(1); }}
      />}
    </div>
  );
}

export default function AdminFormStudio({ company = 'TNT00001', branchCode = null }) {
  const { canExport: canExportPower } = useDataPowers();
  // Navigation Views
  const [viewMode, setViewMode] = useState('list'); // 'list', 'designer', 'data_table'
  const [activeForm, setActiveForm] = useState(null);
  const [forms, setForms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saveLoading, setSaveLoading] = useState(false);
  const [teamMembers, setTeamMembers] = useState([]);

  // Submissions Data Table
  const [submissions, setSubmissions] = useState([]);
  const [loadingSubs, setLoadingSubs] = useState(false);

  // Top Studio Mode: 'setting' vs 'designer'
  const [topStudioMode, setTopStudioMode] = useState('designer'); // 'setting', 'designer'

  // Designer Stages: 'complete', 'start', 'assignee'
  const [designerStage, setDesignerStage] = useState('complete'); // 'complete', 'start', 'assignee'

  // Setting Sub-Nav: 'details', 'reminders', 'filters', 'workflow', 'audit_history'
  const [settingTab, setSettingTab] = useState('details');

  // Palette Search
  const [paletteSearch, setPaletteSearch] = useState('');

  // Drag-and-drop state
  const [draggingIdx, setDraggingIdx] = useState(null);
  const [dragOverIdx, setDragOverIdx] = useState(null);

  // Selected Field Index in the active stage
  const [selectedFieldIdx, setSelectedFieldIdx] = useState(null);

  // Form Metadata & Settings State
  const [formTitle, setFormTitle] = useState('');
  const [dataType, setDataType] = useState('CUSTOMER'); // 'CUSTOMER', 'LEAD', 'NONE'
  const [labelColor, setLabelColor] = useState('#036DCE');
  const [formComment, setFormComment] = useState('');
  const [formStatus, setFormStatus] = useState('PUBLISHED'); // 'PUBLISHED', 'DRAFT', 'ARCHIVED'

  // Form Features (Exact TrackWick 12 Checkboxes)
  const [formFeatures, setFormFeatures] = useState({
    create: false,
    follow_up: false,
    task_start_restriction: false,
    self_create: true,
    form_table: true,
    contact: false,
    start: true,
    task_title: false,
    restrict_assign_by_manager: false,
    start_geo: true,
    only_mobile_app: false,
    in_progress_reassign: false
  });

  // Reminders Configuration
  const [reminders, setReminders] = useState({
    appliesTo: 'ALL_TASKS', // 'ALL_TASKS', 'FOLLOW_UP_ONLY'
    frequencyMins: 0,
    repeatCount: 0,
    audience: '',
    channelPush: true,
    channelEmail: false,
    priority: 'MEDIUM'
  });

  // Filters / Assignee Assignment Rules
  const [filtersConfig, setFiltersConfig] = useState({
    designations: [],
    departments: [],
    workLocations: [],
    employmentTypes: [],
    selectedEmployees: []
  });

  // Workflow Link
  const [workflowId, setWorkflowId] = useState('');

  // Audit History Log
  const [auditHistory, setAuditHistory] = useState([]);

  // Separate Field Arrays for each of the 3 Stages
  const [completeFields, setCompleteFields] = useState([]);
  const [startFields, setStartFields] = useState([]);
  const [assigneeFields, setAssigneeFields] = useState([]);

  // Load Forms & Team on Mount
  useEffect(() => {
    loadForms();
    loadTeam();
  }, [company]);

  const loadForms = async () => {
    setLoading(true);
    try {
      const data = await getTenantCustomForms(company);
      setForms(data || []);
    } catch (err) {
      console.error('Failed to load forms:', err);
    } finally {
      setLoading(false);
    }
  };

  const loadTeam = async () => {
    try {
      const staff = await getTeamMembers(company);
      setTeamMembers(staff || []);
    } catch (err) {
      console.error('Failed to load staff:', err);
    }
  };

  // Helper to open Designer for New or Existing Form
  const handleOpenDesigner = (form = null) => {
    if (form) {
      setActiveForm(form);
      setFormTitle(form.title || '');
      setDataType(form.data_type || 'CUSTOMER');
      setLabelColor(form.stages_config?.label_color || '#036DCE');
      setFormComment(form.description || '');
      setFormStatus(form.status || 'PUBLISHED');

      // Hydrate features
      if (form.stages_config?.features) {
        setFormFeatures(form.stages_config.features);
      }

      // Hydrate Reminders
      if (form.stages_config?.reminders) {
        setReminders(form.stages_config.reminders);
      }

      // Hydrate Filters
      if (form.stages_config?.filters) {
        setFiltersConfig(form.stages_config.filters);
      }

      // Hydrate Fields per stage
      const allFields = form.fields || [];
      const stageComplete = allFields.filter(f => f.stage === 'complete' || !f.stage);
      const stageStart = allFields.filter(f => f.stage === 'start');
      const stageAssignee = allFields.filter(f => f.stage === 'assignee');

      setCompleteFields(stageComplete.length > 0 ? stageComplete : getDefaultCompleteFields());
      setStartFields(stageStart.length > 0 ? stageStart : getDefaultStartFields());
      setAssigneeFields(stageAssignee.length > 0 ? stageAssignee : getDefaultAssigneeFields());

      setAuditHistory(form.stages_config?.audit_history || [
        { action: 'Form Created', oldValue: '-', newValue: form.title, by: 'Admin', date: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) }
      ]);
    } else {
      setActiveForm(null);
      setFormTitle('');
      setDataType('CUSTOMER');
      setLabelColor('#036DCE');
      setFormComment('');
      setFormStatus('PUBLISHED');
      setFormFeatures({
        create: false,
        follow_up: false,
        task_start_restriction: false,
        self_create: true,
        form_table: true,
        contact: false,
        start: true,
        task_title: false,
        restrict_assign_by_manager: false,
        start_geo: true,
        only_mobile_app: false,
        in_progress_reassign: false
      });
      setCompleteFields(getDefaultCompleteFields());
      setStartFields(getDefaultStartFields());
      setAssigneeFields(getDefaultAssigneeFields());
      setAuditHistory([
        { action: 'Draft Created', oldValue: '-', newValue: 'Untitled Form', by: 'Admin', date: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) }
      ]);
    }

    setTopStudioMode('designer');
    setDesignerStage('complete');
    setSelectedFieldIdx(0);
    setViewMode('designer');
  };

  const getDefaultCompleteFields = () => [
    { id: 'location', label: 'Location*', placeholder: 'Please select geo', type: 'geo', required: true, stage: 'complete' },
    { id: 'status', label: 'Material Status*', placeholder: 'Please select list', type: 'list', options: ['Open', 'In-Progress', 'Resolved', 'Closed'], required: true, stage: 'complete' },
    { id: 'solved_proof', label: 'Material Picture', placeholder: 'Please select picture', type: 'picture_geo', required: false, stage: 'complete' },
    { id: 'received_qty', label: 'Received Quantity*', placeholder: 'Please enter Number', type: 'number', required: true, stage: 'complete', conditional: true },
    { id: 'comment', label: 'Comment*', placeholder: 'Please enter Text', type: 'text', required: true, stage: 'complete', conditional: true }
  ];

  const getDefaultStartFields = () => [
    { id: 'start_geo', label: 'Start Location (GPS)*', placeholder: 'Acquiring GPS coordinates...', type: 'geo', required: true, stage: 'start' },
    { id: 'start_photo', label: 'Initial Site / Meter Photo', placeholder: 'Watermarked photo capture', type: 'picture_geo', required: false, stage: 'start' },
    { id: 'start_notes', label: 'Opening Remarks', placeholder: 'Enter initial notes on arrival', type: 'text', required: false, stage: 'start' }
  ];

  const getDefaultAssigneeFields = () => [
    { id: 'material_check', label: 'Material Check & Receive*', placeholder: 'Please select list', type: 'list', options: ['Checking', 'Receiving'], required: true, stage: 'assignee' },
    { id: 'variant_type', label: 'Type of variants*', placeholder: 'Please select list', type: 'list', options: ['Regular Stock', 'Urgent Batch'], required: true, stage: 'assignee' },
    { id: 'po_number', label: 'PO NUMBER*', placeholder: 'Please enter Number', type: 'number', required: true, stage: 'assignee' },
    { id: 'total_qty', label: 'Total Quantity*', placeholder: 'Please enter Number', type: 'number', required: true, stage: 'assignee' },
    { id: 'pending_qty', label: 'Pending Quantity*', placeholder: 'Please enter Number', type: 'number', required: false, stage: 'assignee' }
  ];

  // Get and Set active stage fields
  const getActiveStageFields = () => {
    if (designerStage === 'start') return startFields;
    if (designerStage === 'assignee') return assigneeFields;
    return completeFields;
  };

  const setActiveStageFields = (updater) => {
    if (designerStage === 'start') {
      setStartFields(updater);
    } else if (designerStage === 'assignee') {
      setAssigneeFields(updater);
    } else {
      setCompleteFields(updater);
    }
  };

  // Add field to active stage
  const handleAddFieldFromPalette = (fieldDef) => {
    const newField = {
      id: `field_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      label: fieldDef.label,
      placeholder: `Please enter / select ${fieldDef.label}`,
      type: fieldDef.type,
      required: false,
      stage: designerStage,
      options: ['Option 1', 'Option 2'],
      readAccess: true,
      writeAccess: true,
      conditional: false
    };

    setActiveStageFields(prev => {
      const updated = [...prev, newField];
      setSelectedFieldIdx(updated.length - 1);
      return updated;
    });
  };

  // Drag-and-drop from Palette to Canvas
  const handleDropFromPalette = (e) => {
    e.preventDefault();
    try {
      const dataStr = e.dataTransfer.getData('application/json') || e.dataTransfer.getData('text/plain');
      if (!dataStr) return;
      const fieldDef = JSON.parse(dataStr);
      if (fieldDef && fieldDef.type) {
        handleAddFieldFromPalette(fieldDef);
      }
    } catch (_) {}
  };

  // Canvas internal drag-reorder handlers
  const handleDragStartField = (idx) => {
    setDraggingIdx(idx);
  };

  const handleDragOverField = (e, idx) => {
    e.preventDefault();
    setDragOverIdx(idx);
  };

  const handleDropFieldReorder = (dropIdx) => {
    if (draggingIdx === null || draggingIdx === dropIdx) {
      setDraggingIdx(null);
      setDragOverIdx(null);
      return;
    }
    setActiveStageFields(prev => {
      const copy = [...prev];
      const [removed] = copy.splice(draggingIdx, 1);
      copy.splice(dropIdx, 0, removed);
      return copy;
    });
    setSelectedFieldIdx(dropIdx);
    setDraggingIdx(null);
    setDragOverIdx(null);
  };

  // Remove field from active stage
  const handleRemoveField = (idx) => {
    setActiveStageFields(prev => prev.filter((_, i) => i !== idx));
    setSelectedFieldIdx(null);
  };

  // Update properties of selected field
  const handleUpdateSelectedField = (key, value) => {
    if (selectedFieldIdx === null) return;
    setActiveStageFields(prev => {
      const copy = [...prev];
      if (copy[selectedFieldIdx]) {
        copy[selectedFieldIdx] = { ...copy[selectedFieldIdx], [key]: value };
      }
      return copy;
    });
  };

  // Save Form Handler
  const handleSaveForm = async () => {
    if (!formTitle.trim()) {
      alert('Please enter a Form Title');
      return;
    }

    setSaveLoading(true);
    try {
      // Consolidate fields across all 3 stages
      const consolidatedFields = [
        ...assigneeFields.map(f => ({ ...f, stage: 'assignee' })),
        ...startFields.map(f => ({ ...f, stage: 'start' })),
        ...completeFields.map(f => ({ ...f, stage: 'complete' }))
      ];

      const newAuditItem = {
        action: activeForm ? 'Form Updated' : 'Form Created',
        oldValue: activeForm?.title || '-',
        newValue: formTitle,
        by: 'Admin User',
        date: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })
      };

      const stagesConfig = {
        label_color: labelColor,
        features: formFeatures,
        reminders,
        filters: filtersConfig,
        workflow_id: workflowId,
        audit_history: [newAuditItem, ...auditHistory]
      };

      const res = await saveCustomForm({
        id: activeForm?.id,
        company,
        branch_code: branchCode,
        title: formTitle,
        description: formComment,
        data_type: dataType,
        status: formStatus,
        fields: consolidatedFields,
        stages_config: stagesConfig
      });

      if (res.success) {
        alert('Form published & saved successfully!');
        await loadForms();
        setViewMode('list');
      } else {
        alert(res.error || 'Failed to save form');
      }
    } catch (err) {
      alert(err.message || 'Error saving form');
    } finally {
      setSaveLoading(false);
    }
  };

  // Open Dynamic Submissions Table
  const handleOpenDataTable = async (form) => {
    setActiveForm(form);
    setViewMode('data_table');
    setLoadingSubs(true);
    try {
      const data = await getFormSubmissions(form.id);
      setSubmissions(data || []);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingSubs(false);
    }
  };

  // Filtered palette based on search query
  const filteredPalette = PREDEFINED_FIELD_TYPES.filter(p =>
    p.label.toLowerCase().includes(paletteSearch.toLowerCase()) ||
    p.type.toLowerCase().includes(paletteSearch.toLowerCase())
  );

  const activeStageFields = getActiveStageFields();
  const currentSelectedField = selectedFieldIdx !== null ? activeStageFields[selectedFieldIdx] : null;

  return (
    <div data-spc-module-theme className="@container w-full min-w-0 text-ink [&_input]:box-border [&_textarea]:box-border [&_select]:box-border [&_select]:max-w-full [&_h3]:m-0">

      {/* VIEW MODE 1: FORMS CATALOG LIST */}
      {viewMode === 'list' && (
        <div className="min-w-0">
          <div className="crm-saas-card flex flex-wrap justify-between items-center gap-2 mb-2 px-3 py-2">
            <div className="min-w-0">
              <h1 className="text-base md:text-xl font-bold m-0 text-ink flex items-center gap-2">
                <Layers size={22} className="text-blue-500 shrink-0" />
                <span>Custom Form Studio &amp; Dynamic Data Tables</span>
              </h1>
              <p className="mt-1 mb-0 text-[13px] text-muted hidden md:block">
                TrackWick-compatible multi-stage form designer (Assignee, Start, Complete) with 36 predefined field types.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleOpenDesigner(null)}
              className="crm-saas-btn-primary border-0 bg-accent hover:bg-accent-hover text-white px-4 py-2.5 rounded-lg text-[13px] font-semibold cursor-pointer inline-flex items-center justify-center gap-2 shadow-xs transition w-full md:w-auto shrink-0"
            >
              <Plus size={16} /> <span>Create New Form</span>
            </button>
          </div>

          {loading ? (
            <div className="text-center py-6 text-muted">
              <RefreshCw size={24} className="animate-spin inline-block" />
              <div className="mt-2 text-[13px]">Loading custom forms...</div>
            </div>
          ) : forms.length === 0 ? (
            <div className="crm-saas-card bg-surface border border-solid border-line rounded-xl py-6 px-3 text-center">
              <FileText size={48} className="text-muted mx-auto mb-3 opacity-60" />
              <div className="text-base font-semibold text-ink">No Custom Forms Created Yet</div>
              <div className="text-[13px] mt-1 text-muted">
                Design customized field visit inspection, verification, or service checklists.
              </div>
              <button
                type="button"
                onClick={() => handleOpenDesigner(null)}
                className="crm-saas-btn-primary mt-4 border-0 bg-accent hover:bg-accent-hover text-white px-4 py-2 rounded-md text-[13px] font-semibold cursor-pointer transition"
              >
                Create Your First Form
              </button>
            </div>
          ) : (
            <StudioTable name="forms" rows={forms}>
              {form => (
                <tr key={form.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                  <td className="px-2 py-[7px] font-bold text-ink">{form.title}</td>
                  <td className="px-2 py-[7px] text-muted font-mono tabular-nums">{form.form_code}</td>
                  <td className="px-2 py-[7px]">
                    <span className="px-2 py-[3px] rounded-md bg-blue-500/12 text-blue-600 dark:text-blue-300 border border-solid border-blue-500/25 text-[11px] font-semibold inline-block">
                      {form.data_type}
                    </span>
                  </td>
                  <td className="px-2 py-[7px] text-ink tabular-nums">
                    {form.field_count || form.fields?.length || 0} fields
                  </td>
                  <td className="px-2 py-[7px]">
                    <span
                      className={`px-2 py-[3px] rounded-md text-[11px] font-bold border border-solid inline-block ${
                        form.status === 'PUBLISHED'
                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {form.status}
                    </span>
                  </td>
                  <td className="px-2 py-[7px] text-right">
                    <div className="flex gap-1.5 justify-end flex-wrap">
                      <button
                        type="button"
                        onClick={() => handleOpenDataTable(form)}
                        className="crm-saas-btn-secondary px-2.5 py-[5px] bg-raised border border-solid border-line rounded-md text-xs text-ink cursor-pointer flex items-center gap-1"
                      >
                        <FileText size={13} /> Submissions
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenDesigner(form)}
                        className="crm-saas-btn-primary px-2.5 py-[5px] bg-accent hover:bg-accent-hover border-0 rounded-md text-xs text-white cursor-pointer flex items-center gap-1"
                      >
                        <Edit2 size={13} /> Edit Designer
                      </button>
                    </div>
                  </td>
                </tr>
              )}
            </StudioTable>
          )}
        </div>
      )}

      {/* VIEW MODE 2: TRACKWICK IDENTICAL FORM DESIGNER */}
      {viewMode === 'designer' && (
        <div className="flex flex-col gap-2 @min-[960px]:h-[calc(100dvh-150px)] @min-[960px]:min-h-[440px]">

          {/* Top Form Header */}
          <header className="crm-saas-card bg-surface border border-solid border-line px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="min-w-0 flex items-center gap-2 [overflow-wrap:anywhere]">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className="crm-saas-btn-secondary bg-transparent border border-solid border-line rounded-md px-2.5 py-1.5 cursor-pointer flex items-center text-muted hover:text-ink"
                title="Back to Form List"
              >
                <ArrowLeft size={16} />
              </button>

              <div className="flex items-center gap-2">
                <div
                  className="w-8 h-8 rounded-md flex items-center justify-center text-white shrink-0"
                  style={{ background: labelColor || 'var(--accent-color)' }}
                >
                  <FileText size={18} />
                </div>
                <div>
                  <div className="text-[11px] text-muted uppercase tracking-wider">Form</div>
                  <div className="text-base font-bold text-ink leading-tight">
                    {formTitle || 'Untitled Form'}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Controls */}
            <div className="flex items-center flex-wrap gap-2 w-full md:w-auto">
              <select
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value)}
                className="crm-saas-input flex-1 md:flex-none px-2.5 py-1.5 rounded-md border border-solid border-line text-xs font-semibold bg-surface text-ink"
              >
                <option value="PUBLISHED">Status: Published</option>
                <option value="DRAFT">Status: Draft</option>
                <option value="ARCHIVED">Status: Archived</option>
              </select>

              <button
                type="button"
                onClick={handleSaveForm}
                disabled={saveLoading}
                className="bg-emerald-600 hover:bg-emerald-700 text-white border-0 px-4 py-[7px] rounded-md text-[13px] font-semibold cursor-pointer flex items-center gap-1.5 shadow-xs transition-colors disabled:opacity-60 shrink-0"
              >
                <Save size={15} />
                {saveLoading ? 'Saving...' : 'Save & Publish Form'}
              </button>
            </div>
          </header>

          {/* STUDIO BODY (3 Columns in Designer Mode, 2 Columns in Setting Mode) */}
          <div className="flex flex-col gap-2 min-h-0 @min-[960px]:flex-row @min-[960px]:flex-1">

            {/* LEFT COLUMN: PALETTE (DESIGNER) OR SETTINGS MENU */}
            <div className="crm-saas-card overflow-y-auto flex flex-col shrink-0 @min-[960px]:w-[244px]">
              {/* TOP MODE SWITCHER TABS: [⚙️ Setting] | [📐 Designer] */}
              <div className="grid grid-cols-2 border-b border-solid border-line bg-canvas">
                <button
                  type="button"
                  onClick={() => setTopStudioMode('setting')}
                  className={`py-[11px] border-0 border-b-[2.5px] border-solid font-bold text-[13px] cursor-pointer flex items-center justify-center gap-1.5 transition-colors ${
                    topStudioMode === 'setting'
                      ? 'border-b-blue-500 bg-surface text-blue-600 dark:text-blue-400'
                      : 'border-b-transparent bg-transparent text-muted hover:text-ink'
                  }`}
                >
                  <Settings size={15} /> Setting
                </button>

                <button
                  type="button"
                  onClick={() => setTopStudioMode('designer')}
                  className={`py-[11px] border-0 border-b-[2.5px] border-solid font-bold text-[13px] cursor-pointer flex items-center justify-center gap-1.5 transition-colors ${
                    topStudioMode === 'designer'
                      ? 'border-b-blue-500 bg-surface text-blue-600 dark:text-blue-400'
                      : 'border-b-transparent bg-transparent text-muted hover:text-ink'
                  }`}
                >
                  <Layout size={15} /> Designer
                </button>
              </div>

              {/* IF IN SETTING MODE: LEFT NAVIGATION LIST (Details, Reminders, Filters, Workflow, Audit) */}
              {topStudioMode === 'setting' && (
                <div className="flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap gap-1 p-2 @min-[960px]:flex-col">
                  <div className="hidden md:block text-[11px] font-semibold text-muted px-2.5 py-1">
                    FORM TYPE: <b>Task</b>
                  </div>
                  {[
                    { id: 'details', label: 'Details', icon: FileText },
                    { id: 'reminders', label: 'Reminders', icon: Bell },
                    { id: 'filters', label: 'Filters', icon: Filter },
                    { id: 'workflow', label: 'Workflow', icon: GitBranch },
                    { id: 'audit_history', label: 'Form Audit History', icon: History }
                  ].map(tab => {
                    const isSel = settingTab === tab.id;
                    const IconComp = tab.icon;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setSettingTab(tab.id)}
                        className={`flex items-center gap-2.5 px-3 py-2.5 rounded-md border-0 text-[13px] cursor-pointer text-left shrink-0 whitespace-nowrap transition-colors ${
                          isSel
                            ? 'bg-blue-500/12 text-blue-600 dark:text-blue-300 font-bold'
                            : 'bg-transparent text-muted hover:bg-raised hover:text-ink font-medium'
                        }`}
                      >
                        <IconComp size={16} />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* IF IN DESIGNER MODE: 36 PREDEFINED FIELDS PALETTE WITH REALTIME SEARCH */}
              {topStudioMode === 'designer' && (
                <div className="flex flex-col h-[245px] @min-[960px]:h-auto @min-[960px]:flex-1 min-h-0">
                  {/* Search input */}
                  <div className="px-3 py-2.5 border-b border-solid border-line relative">
                    <Search size={14} className="absolute right-5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" />
                    <input
                      type="text"
                      value={paletteSearch}
                      onChange={(e) => setPaletteSearch(e.target.value)}
                      placeholder="Search field here.."
                      className="crm-saas-input w-full py-[7px] pr-7 pl-2.5 rounded-md border border-solid border-line text-xs bg-surface text-ink box-border"
                    />
                  </div>

                  {/* 2-Column Predefined Palette Grid (Draggable & Clickable) */}
                  <div className="flex-1 overflow-y-auto p-2.5 grid grid-cols-2 gap-1.5 content-start">
                    {filteredPalette.map(fieldDef => (
                      <button
                        key={fieldDef.type}
                        type="button"
                        draggable={true}
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/json', JSON.stringify(fieldDef));
                          e.dataTransfer.setData('text/plain', JSON.stringify(fieldDef));
                        }}
                        onClick={() => handleAddFieldFromPalette(fieldDef)}
                        title={`Click or drag to add ${fieldDef.label} to ${designerStage.toUpperCase()} stage`}
                        className="flex items-center gap-1.5 min-h-[34px] px-2 py-[7px] bg-surface hover:bg-blue-500/10 border border-solid border-line hover:border-blue-500/40 rounded-md cursor-grab text-[11px] font-medium text-ink hover:text-blue-600 dark:hover:text-blue-300 text-left transition-colors overflow-hidden text-ellipsis whitespace-nowrap"
                      >
                        <span className="text-[13px] shrink-0">{fieldDef.icon}</span>
                        <span className="overflow-hidden text-ellipsis">{fieldDef.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ================================================================= */}
            {/* CENTER COLUMN: CANVAS (DESIGNER) OR SETTING DETAIL VIEW */}
            {/* ================================================================= */}
            <div className="min-w-0 @min-[960px]:flex-1 @min-[960px]:overflow-y-auto">

              {/* A. DESIGNER MODE */}
              {topStudioMode === 'designer' && (
                <div className="crm-saas-card p-3">

                  {/* 3 STAGE TABS: Complete | Start | Assignee */}
                  <div className="flex items-center gap-2.5 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap border-b border-solid border-line pb-2 mb-4">
                    {[
                      { id: 'complete', label: 'Complete', count: completeFields.length },
                      { id: 'start', label: 'Start', count: startFields.length },
                      { id: 'assignee', label: 'Assignee', count: assigneeFields.length }
                    ].map(st => {
                      const isAct = designerStage === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => {
                            setDesignerStage(st.id);
                            setSelectedFieldIdx(0);
                          }}
                          className={`bg-transparent border-0 border-b-[2.5px] border-solid px-1.5 pt-1 pb-2 cursor-pointer text-[14px] flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors ${
                            isAct
                              ? 'font-bold text-blue-600 dark:text-blue-400 border-b-blue-500'
                              : 'font-medium text-muted hover:text-ink border-b-transparent'
                          }`}
                        >
                          <span>{st.label}</span>
                          <span
                            className={`text-[10px] px-1.5 py-px rounded-[10px] font-bold tabular-nums ${
                              isAct
                                ? 'bg-blue-500/12 text-blue-600 dark:text-blue-300'
                                : 'bg-raised text-muted'
                            }`}
                          >
                            {st.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Drag-and-Drop Target Canvas Dropzone */}
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={handleDropFromPalette}
                    className="min-h-[180px] flex flex-col gap-2.5 py-1"
                  >
                    {activeStageFields.length === 0 ? (
                      <div className="border-2 border-dashed border-line rounded-lg py-6 px-3 text-center text-muted">
                        <Move size={32} className="mx-auto mb-2 opacity-50" />
                        <div className="text-[13px] font-semibold text-muted">
                          Choose a field or drag it here
                        </div>
                        <div className="text-[11px] mt-1">
                          Adding fields for the <b>{designerStage.toUpperCase()}</b> stage.
                        </div>
                      </div>
                    ) : (
                      activeStageFields.map((field, idx) => {
                        const isSelected = selectedFieldIdx === idx;
                        const isDragging = draggingIdx === idx;
                        const isDragOver = dragOverIdx === idx;

                        return (
                          <div
                            key={field.id}
                            draggable={true}
                            onDragStart={() => handleDragStartField(idx)}
                            onDragOver={(e) => handleDragOverField(e, idx)}
                            onDrop={() => handleDropFieldReorder(idx)}
                            onClick={() => setSelectedFieldIdx(idx)}
                            className={`px-3.5 py-2.5 rounded-lg cursor-pointer transition-all ${
                              isSelected
                                ? 'bg-blue-500/10 border border-solid border-blue-500/50 ring-1 ring-blue-500/20 shadow-xs'
                                : isDragOver
                                  ? 'bg-surface border-2 border-dashed border-blue-500'
                                  : 'bg-surface border border-solid border-line hover:border-line-strong'
                            } ${isDragging ? 'opacity-40' : 'opacity-100'}`}
                          >
                            <div className="flex justify-between items-center mb-1">
                              <div className="flex items-center gap-2">
                                <span className="cursor-grab text-muted" title="Drag to re-order">
                                  ⋮⋮
                                </span>
                                <span className="font-semibold text-[13px] text-ink">
                                  {field.label}
                                </span>
                                {field.required && (
                                  <span className="text-red-500 text-xs font-bold">*</span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5">
                                {field.conditional && (
                                  <span className="text-[10px] text-blue-600 dark:text-blue-300 bg-blue-500/12 px-1.5 py-0.5 rounded font-semibold">
                                    Conditional
                                  </span>
                                )}
                                <span className="text-[10px] bg-raised text-muted px-1.5 py-0.5 rounded font-mono">
                                  {field.type}
                                </span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRemoveField(idx);
                                  }}
                                  className="bg-transparent border-0 text-red-500 hover:text-red-600 cursor-pointer p-0.5 rounded transition-colors"
                                  title="Delete Field"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </div>
                            </div>

                            {/* Simulated Field Input Box */}
                            <div className="px-3 py-2 bg-canvas border border-solid border-line rounded-md text-xs text-muted">
                              {field.placeholder || `Please select / enter ${field.label}`}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* B. SETTING MODE PANELS */}
              {topStudioMode === 'setting' && (
                <div className="crm-saas-card p-3">

                  {/* 1. DETAILS PANEL */}
                  {settingTab === 'details' && (
                    <div className="flex flex-col gap-2.5">
                      <h3 className="text-base font-bold m-0 text-ink">Form Details &amp; Features</h3>

                      {/* Title & Status */}
                      <div>
                        <label className="block text-xs font-semibold text-muted mb-1">
                          Form Title*
                        </label>
                        <input
                          type="text"
                          value={formTitle}
                          onChange={(e) => setFormTitle(e.target.value)}
                          placeholder="e.g. Material Checking and Receiving"
                          className="crm-saas-input w-full px-3 py-2 rounded-md border border-solid border-line text-[13px] bg-surface text-ink box-border"
                        />
                      </div>

                      {/* Data Type & Label Color */}
                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2">
                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1">
                            Data Type*
                          </label>
                          <select
                            value={dataType}
                            onChange={(e) => setDataType(e.target.value)}
                            className="crm-saas-input w-full px-3 py-2 rounded-md border border-solid border-line text-[13px] bg-surface text-ink"
                          >
                            <option value="CUSTOMER">Customer / Party Master</option>
                            <option value="LEAD">Lead Data</option>
                            <option value="NONE">None</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1">
                            Label Color
                          </label>
                          <div className="flex gap-2 items-center">
                            <input
                              type="color"
                              value={labelColor}
                              onChange={(e) => setLabelColor(e.target.value)}
                              className="w-9 h-9 border-0 rounded cursor-pointer bg-transparent p-0"
                            />
                            <input
                              type="text"
                              value={labelColor}
                              onChange={(e) => setLabelColor(e.target.value)}
                              className="crm-saas-input flex-1 px-2.5 py-2 rounded-md border border-solid border-line text-xs font-mono bg-surface text-ink"
                            />
                          </div>
                        </div>
                      </div>

                      {/* Comment */}
                      <div>
                        <label className="block text-xs font-semibold text-muted mb-1">
                          Comment / Instructions
                        </label>
                        <textarea
                          value={formComment}
                          onChange={(e) => setFormComment(e.target.value)}
                          rows={3}
                          placeholder="Enter instructions for the executive..."
                          className="crm-saas-input w-full px-3 py-2 rounded-md border border-solid border-line text-[13px] bg-surface text-ink box-border"
                        />
                      </div>

                      {/* Form Features (TrackWick Checkbox Matrix) */}
                      <div className="border-t border-solid border-line pt-4">
                        <div className="text-[13px] font-bold text-ink mb-3">
                          Form Features
                        </div>

                        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,155px),1fr))] gap-2">
                          {[
                            { key: 'create', label: 'Create' },
                            { key: 'follow_up', label: 'Follow Up' },
                            { key: 'task_start_restriction', label: 'Task Start Restriction' },
                            { key: 'self_create', label: 'Self Create' },
                            { key: 'form_table', label: 'Form Table' },
                            { key: 'contact', label: 'Contact' },
                            { key: 'start', label: 'Start' },
                            { key: 'task_title', label: 'Task Title' },
                            { key: 'restrict_assign_by_manager', label: 'Restrict Assign by Manager' },
                            { key: 'start_geo', label: 'Start Geo' },
                            { key: 'only_mobile_app', label: 'Only Mobile App' },
                            { key: 'in_progress_reassign', label: 'In-Progress Re-assign' }
                          ].map(item => (
                            <label key={item.key} className="flex items-center gap-2 text-xs cursor-pointer text-ink">
                              <input
                                type="checkbox"
                                checked={!!formFeatures[item.key]}
                                onChange={(e) => setFormFeatures(prev => ({ ...prev, [item.key]: e.target.checked }))}
                              />
                              <span>{item.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 2. REMINDERS PANEL */}
                  {settingTab === 'reminders' && (
                    <div className="flex flex-col gap-2.5">
                      <h3 className="text-base font-bold m-0 text-ink">Task Reminders</h3>

                      <div className="flex gap-2 flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap">
                        {['ALL_TASKS', 'FOLLOW_UP_ONLY'].map(mode => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setReminders(r => ({ ...r, appliesTo: mode }))}
                            className={`px-3.5 py-1.5 rounded-md text-xs font-semibold cursor-pointer border border-solid shrink-0 whitespace-nowrap transition-colors ${
                              reminders.appliesTo === mode
                                ? 'border-blue-500/50 bg-blue-500/12 text-blue-600 dark:text-blue-300'
                                : 'border-line bg-surface text-muted hover:text-ink hover:bg-raised'
                            }`}
                          >
                            {mode === 'ALL_TASKS' ? 'All Tasks' : 'Follow Up Tasks Only'}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2">
                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1">
                            Frequency in minutes
                          </label>
                          <input
                            type="number"
                            value={reminders.frequencyMins}
                            onChange={(e) => setReminders(r => ({ ...r, frequencyMins: Number(e.target.value) }))}
                            className="crm-saas-input w-full px-2.5 py-2 rounded-md border border-solid border-line text-xs bg-surface text-ink tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1">
                            Repeat Count
                          </label>
                          <input
                            type="number"
                            value={reminders.repeatCount}
                            onChange={(e) => setReminders(r => ({ ...r, repeatCount: Number(e.target.value) }))}
                            className="crm-saas-input w-full px-2.5 py-2 rounded-md border border-solid border-line text-xs bg-surface text-ink tabular-nums"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-muted mb-1">
                            Priority
                          </label>
                          <select
                            value={reminders.priority}
                            onChange={(e) => setReminders(r => ({ ...r, priority: e.target.value }))}
                            className="crm-saas-input w-full px-2.5 py-2 rounded-md border border-solid border-line text-xs bg-surface text-ink"
                          >
                            <option value="URGENT">Urgent</option>
                            <option value="HIGH">High</option>
                            <option value="MEDIUM">Medium</option>
                            <option value="LOW">Low</option>
                          </select>
                        </div>
                      </div>

                      <div className="flex gap-4">
                        <label className="flex items-center gap-1.5 text-xs cursor-pointer text-ink">
                          <input
                            type="checkbox"
                            checked={reminders.channelPush}
                            onChange={(e) => setReminders(r => ({ ...r, channelPush: e.target.checked }))}
                          />
                          <span>🔔 Push Notification</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-xs cursor-pointer text-ink">
                          <input
                            type="checkbox"
                            checked={reminders.channelEmail}
                            onChange={(e) => setReminders(r => ({ ...r, channelEmail: e.target.checked }))}
                          />
                          <span>✉️ Email</span>
                        </label>
                      </div>
                    </div>
                  )}

                  {/* 3. FILTERS (ASSIGNEE & AUDIENCE) PANEL */}
                  {settingTab === 'filters' && (
                    <div className="flex flex-col gap-2.5">
                      <h3 className="text-base font-bold m-0 text-ink">Employee &amp; Customer Filters</h3>

                      {/* Additional Employee Filters */}
                      <div>
                        <div className="text-[13px] font-bold text-ink mb-2">
                          Assignee &amp; Department Access
                        </div>
                        <p className="text-xs text-muted m-0 mb-3">
                          Choose which departments and staff members are authorized to view and execute this form.
                        </p>

                        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,220px),1fr))] gap-2">
                          <div>
                            <label className="block text-xs font-semibold text-muted mb-1">
                              Target Departments
                            </label>
                            <select
                              className="crm-saas-input w-full p-2 rounded-md border border-solid border-line text-xs bg-surface text-ink"
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val && !filtersConfig.departments.includes(val)) {
                                  setFiltersConfig(f => ({ ...f, departments: [...f.departments, val] }));
                                }
                              }}
                            >
                              <option value="">-- Add Department --</option>
                              <option value="Sales">Sales</option>
                              <option value="Field Support">Field Support</option>
                              <option value="Quality Inspection">Quality Inspection</option>
                              <option value="Service & Maintenance">Service &amp; Maintenance</option>
                            </select>

                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {filtersConfig.departments.map(d => (
                                <span key={d} className="text-[11px] bg-blue-500/12 text-blue-600 dark:text-blue-300 border border-solid border-blue-500/25 px-2 py-0.5 rounded flex items-center gap-1">
                                  {d}
                                  <button
                                    type="button"
                                    onClick={() => setFiltersConfig(f => ({ ...f, departments: f.departments.filter(x => x !== d) }))}
                                    className="bg-transparent border-0 cursor-pointer text-red-500 hover:text-red-600 p-0 leading-none"
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                            </div>
                          </div>

                          <div>
                            <label className="block text-xs font-semibold text-muted mb-1">
                              Specific Field Executives
                            </label>
                            <select
                              className="crm-saas-input w-full p-2 rounded-md border border-solid border-line text-xs bg-surface text-ink"
                              onChange={(e) => {
                                const val = e.target.value;
                                if (val && !filtersConfig.selectedEmployees.includes(val)) {
                                  setFiltersConfig(f => ({ ...f, selectedEmployees: [...f.selectedEmployees, val] }));
                                }
                              }}
                            >
                              <option value="">-- Select Employee --</option>
                              {teamMembers.map(m => (
                                <option key={m.id || m.user_id} value={m.name || m.emp_name}>
                                  {m.name || m.emp_name} ({m.role || 'Staff'})
                                </option>
                              ))}
                            </select>

                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {filtersConfig.selectedEmployees.map(emp => (
                                <span key={emp} className="text-[11px] bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-solid border-emerald-500/25 px-2 py-0.5 rounded flex items-center gap-1">
                                  {emp}
                                  <button
                                    type="button"
                                    onClick={() => setFiltersConfig(f => ({ ...f, selectedEmployees: f.selectedEmployees.filter(x => x !== emp) }))}
                                    className="bg-transparent border-0 cursor-pointer text-red-500 hover:text-red-600 p-0 leading-none"
                                  >
                                    ×
                                  </button>
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 4. WORKFLOW PANEL */}
                  {settingTab === 'workflow' && (
                    <div className="flex flex-col gap-2.5">
                      <h3 className="text-base font-bold m-0 text-ink">Attach Workflow</h3>
                      <div>
                        <label className="block text-xs font-semibold text-muted mb-1">
                          Select Linked Workflow
                        </label>
                        <select
                          value={workflowId}
                          onChange={(e) => setWorkflowId(e.target.value)}
                          className="crm-saas-input w-full px-3 py-2 rounded-md border border-solid border-line text-[13px] bg-surface text-ink"
                        >
                          <option value="">-- None / Standalone Task --</option>
                          <option value="LEAD_DATA_CONVERSION">Lead Data Conversion Workflow</option>
                          <option value="ORDER_DELIVERY_DISPATCH">Order to Delivery Dispatch Workflow</option>
                          <option value="COMPLAINT_SLA_RESOLVE">Complaint SLA &amp; Service Workflow</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {/* 5. AUDIT HISTORY PANEL */}
                  {settingTab === 'audit_history' && (
                    <div className="flex flex-col gap-2.5">
                      <h3 className="text-base font-bold m-0 text-ink">Form Audit History</h3>
                      <StudioTable name="history" rows={auditHistory}>
                        {(item, i) => (
                          <tr key={i} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                            <td className="px-2 py-[7px] font-semibold text-ink">{item.action}</td>
                            <td className="px-2 py-[7px] text-muted">{item.oldValue}</td>
                            <td className="px-2 py-[7px] text-ink font-semibold">{item.newValue}</td>
                            <td className="px-2 py-[7px] text-ink">{item.by}</td>
                            <td className="px-2 py-[7px] text-muted tabular-nums">{item.date}</td>
                          </tr>
                        )}
                      </StudioTable>
                    </div>
                  )}

                </div>
              )}

            </div>

            {/* ================================================================= */}
            {/* RIGHT COLUMN: FIELD PROPERTIES SETTER (DESIGNER MODE) */}
            {/* ================================================================= */}
            {topStudioMode === 'designer' && (
              <div className="crm-saas-card shrink-0 overflow-y-auto p-3 @min-[960px]:w-[280px]">
                <div className="text-[14px] font-bold text-ink mb-3.5 flex items-center justify-between">
                  <span>Field Properties</span>
                  <Sliders size={16} className="text-muted" />
                </div>

                {!currentSelectedField ? (
                  <div className="text-center py-10 px-2.5 text-muted text-xs">
                    Select a field to edit its properties.
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">

                    {/* GENERAL SECTION */}
                    <div className="border-b border-solid border-line pb-3">
                      <div className="text-[11px] font-bold text-muted uppercase tracking-wider mb-2">
                        General
                      </div>

                      <div className="mb-2.5">
                        <label className="block text-xs font-semibold text-ink mb-1">
                          Field Name*
                        </label>
                        <input
                          type="text"
                          value={currentSelectedField.label || ''}
                          onChange={(e) => handleUpdateSelectedField('label', e.target.value)}
                          className="crm-saas-input w-full px-2.5 py-[7px] rounded-md border border-solid border-line text-xs bg-surface text-ink box-border"
                        />
                      </div>

                      <div className="mb-2.5">
                        <label className="block text-xs font-semibold text-ink mb-1">
                          Placeholder
                        </label>
                        <input
                          type="text"
                          value={currentSelectedField.placeholder || ''}
                          onChange={(e) => handleUpdateSelectedField('placeholder', e.target.value)}
                          className="crm-saas-input w-full px-2.5 py-[7px] rounded-md border border-solid border-line text-xs bg-surface text-ink box-border"
                        />
                      </div>

                      {/* Permissions */}
                      <div className="mb-2.5">
                        <label className="block text-xs font-semibold text-ink mb-1">
                          Field Permission
                        </label>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleUpdateSelectedField('readAccess', !currentSelectedField.readAccess)}
                            className={`flex-1 px-2 py-[5px] rounded border border-solid text-[11px] font-semibold cursor-pointer transition-colors ${
                              currentSelectedField.readAccess
                                ? 'border-blue-500/40 bg-blue-500/12 text-blue-600 dark:text-blue-300'
                                : 'border-line bg-surface text-muted hover:text-ink hover:bg-raised'
                            }`}
                          >
                            Read Access All
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateSelectedField('writeAccess', !currentSelectedField.writeAccess)}
                            className={`flex-1 px-2 py-[5px] rounded border border-solid text-[11px] font-semibold cursor-pointer transition-colors ${
                              currentSelectedField.writeAccess
                                ? 'border-blue-500/40 bg-blue-500/12 text-blue-600 dark:text-blue-300'
                                : 'border-line bg-surface text-muted hover:text-ink hover:bg-raised'
                            }`}
                          >
                            Write Access All
                          </button>
                        </div>
                      </div>

                      {/* Checkboxes: Required, Disabled, etc. */}
                      <div className="grid grid-cols-2 gap-2 mt-2.5">
                        <label className="flex items-center gap-1.5 text-xs cursor-pointer text-ink">
                          <input
                            type="checkbox"
                            checked={!currentSelectedField.required}
                            onChange={(e) => handleUpdateSelectedField('required', !e.target.checked)}
                          />
                          <span>Optional</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-xs cursor-pointer text-ink">
                          <input
                            type="checkbox"
                            checked={!!currentSelectedField.disabled}
                            onChange={(e) => handleUpdateSelectedField('disabled', e.target.checked)}
                          />
                          <span>Disabled</span>
                        </label>
                      </div>
                    </div>

                    {/* FIELD SPECIFIC (Options / Tags Builder) */}
                    {(currentSelectedField.type === 'list' || currentSelectedField.type === 'dropdown' || currentSelectedField.type === 'multiple_selection') && (
                      <div className="border-b border-solid border-line pb-3">
                        <div className="text-[11px] font-bold text-muted uppercase tracking-wider mb-2">
                          Field Specific (Values / Options)
                        </div>

                        <div className="flex flex-wrap gap-1 mb-2">
                          {(currentSelectedField.options || []).map((opt, i) => (
                            <span key={i} className="text-[11px] bg-raised text-ink px-2 py-[3px] rounded border border-solid border-line flex items-center gap-1">
                              {opt}
                              <button
                                type="button"
                                onClick={() => {
                                  const updated = (currentSelectedField.options || []).filter((_, idx) => idx !== i);
                                  handleUpdateSelectedField('options', updated);
                                }}
                                className="bg-transparent border-0 text-red-500 hover:text-red-600 cursor-pointer p-0 leading-none"
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>

                        {/* Add Option Input */}
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            id="new_opt_input"
                            placeholder="Add value (e.g. Checking)"
                            className="crm-saas-input flex-1 px-2 py-[5px] rounded border border-solid border-line text-[11px] bg-surface text-ink"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const val = e.currentTarget.value.trim();
                                if (val) {
                                  const updated = [...(currentSelectedField.options || []), val];
                                  handleUpdateSelectedField('options', updated);
                                  e.currentTarget.value = '';
                                }
                              }
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const input = document.getElementById('new_opt_input');
                              if (input && input.value.trim()) {
                                const updated = [...(currentSelectedField.options || []), input.value.trim()];
                                handleUpdateSelectedField('options', updated);
                                input.value = '';
                              }
                            }}
                            className="crm-saas-btn-primary px-2.5 py-[5px] bg-accent hover:bg-accent-hover text-white border-0 rounded text-[11px] font-semibold cursor-pointer"
                          >
                            + Add
                          </button>
                        </div>
                      </div>
                    )}

                    {/* APPLY CONDITION */}
                    <div className="border-b border-solid border-line pb-3">
                      <div className="text-[11px] font-bold text-muted uppercase tracking-wider mb-2">
                        Apply Condition
                      </div>
                      <label className="flex items-center gap-1.5 text-xs cursor-pointer text-ink">
                        <input
                          type="checkbox"
                          checked={!!currentSelectedField.conditional}
                          onChange={(e) => handleUpdateSelectedField('conditional', e.target.checked)}
                        />
                        <span>Conditional (Show only on condition)</span>
                      </label>
                    </div>

                    {/* DELETE FIELD */}
                    <button
                      type="button"
                      onClick={() => handleRemoveField(selectedFieldIdx)}
                      className="p-2 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 border border-solid border-red-500/30 rounded-md text-xs font-semibold cursor-pointer flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Trash2 size={14} /> Delete This Field
                    </button>
                  </div>
                )}
              </div>
            )}

          </div>

        </div>
      )}

      {/* VIEW MODE 3: DATA TABLE (SUBMISSIONS & CSV EXPORT) */}
      {viewMode === 'data_table' && (
        <div className="min-w-0">
          <div className="crm-saas-card flex flex-wrap items-center justify-between gap-2 mb-2 px-3 py-2">
            <div className="min-w-0 flex items-center gap-2 [overflow-wrap:anywhere]">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className="crm-saas-btn-secondary bg-transparent border border-solid border-line rounded-md px-2.5 py-1.5 cursor-pointer text-ink"
              >
                <ArrowLeft size={16} />
              </button>
              <div>
                <h1 className="text-base md:text-lg font-bold m-0 text-ink">
                  {activeForm?.title} — Data Table &amp; Audit
                </h1>
                <div className="text-xs text-muted hidden md:block">
                  Live dynamic responses submitted by field executives from ground
                </div>
              </div>
            </div>

            <ExportSplitButton
              onExportExcel={async () => {
                if (!canExportPower) return;
                if (!submissions || submissions.length === 0) {
                  alert('No data to export.');
                  return;
                }
                const headers = ['Date', 'Party', 'Mode', 'Distance (m)', 'Geofence Flag'];
                const rows = submissions.map(s => [
                  new Date(s.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
                  s.party_name || '',
                  s.connectivity_mode || '',
                  s.distance_from_party_meters || 0,
                  s.is_geofence_flagged ? 'FLAGGED' : 'VERIFIED'
                ]);
                await downloadExcelRows({
                  filename: `${activeForm?.title || 'Form'}_Data_${new Date().toISOString().slice(0, 10)}.xlsx`,
                  sheetName: 'Submissions',
                  headers,
                  rows
                });
              }}
              onExportCsv={() => {
                if (!canExportPower) return;
                if (!submissions || submissions.length === 0) {
                  alert('No data to export.');
                  return;
                }
                const headers = ['Date', 'Party', 'Mode', 'Distance (m)', 'Geofence Flag'];
                const rows = submissions.map(s => [
                  new Date(s.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
                  s.party_name || '',
                  s.connectivity_mode || '',
                  s.distance_from_party_meters || 0,
                  s.is_geofence_flagged ? 'FLAGGED' : 'VERIFIED'
                ]);
                downloadCsvRows({
                  filename: `${activeForm?.title || 'Form'}_Data_${new Date().toISOString().slice(0, 10)}.csv`,
                  headers,
                  rows
                });
              }}
              filteredCount={submissions.length}
              label="Export"
              size="xs"
            />
          </div>

          {loadingSubs ? (
            <div className="text-center py-6 text-muted">
              <RefreshCw size={24} className="animate-spin inline-block" />
              <div className="mt-2 text-[13px]">Loading submissions...</div>
            </div>
          ) : submissions.length === 0 ? (
            <div className="crm-saas-card bg-surface p-6 text-center rounded-lg border border-solid border-line text-muted">
              No submissions recorded yet for this form.
            </div>
          ) : (
            <StudioTable name="submissions" rows={submissions}>
              {sub => (
                <tr key={sub.id} className="border-b border-solid border-line hover:bg-raised/60 transition-colors">
                  <td className="px-2 py-[7px] tabular-nums text-ink">
                    {new Date(sub.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                  </td>
                  <td className="px-2 py-[7px] font-semibold text-ink">{sub.party_name}</td>
                  <td className="px-2 py-[7px] text-ink">{sub.connectivity_mode}</td>
                  <td className="px-2 py-[7px]">
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold border border-solid inline-block ${
                        sub.is_geofence_flagged
                          ? 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30'
                          : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      }`}
                    >
                      {sub.is_geofence_flagged ? 'FLAGGED' : 'VERIFIED'}
                    </span>
                  </td>
                  <td className="px-2 py-[7px] font-mono text-muted tabular-nums">
                    {sub.check_in_lat ? `${Number(sub.check_in_lat).toFixed(4)}, ${Number(sub.check_in_lng).toFixed(4)}` : 'N/A'}
                  </td>
                </tr>
              )}
            </StudioTable>
          )}
        </div>
      )}

    </div>
  );
}
