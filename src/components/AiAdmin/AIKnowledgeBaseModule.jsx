import React, { useState, useEffect, useRef, useCallback } from 'react';
import { BookOpen, FileText, Trash2, Edit3, Plus, Search, File, Database, Loader2, Globe, Eye, Building2, ShieldAlert, PhoneCall, Tag, Package, Power } from 'lucide-react';
import { PremiumProgressLoader } from '../PremiumProgressLoader';
import UniversalBranchSelect from '../common/UniversalBranchSelect';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getTenantProducts } from '@/app/actions/tenantProducts';
import { formatBranchStandard } from '@/utils/branchAccess';
import {
  aiCacheKeys,
  readAiCache,
  writeAiCache,
  buildDeltaSinceCursor,
  computeMaxTimestamp,
  mergeRecordsById,
} from '@/utils/aiWorkspaceLocalDb';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

const CHANNEL_OPTIONS = [
  { id: 'ai_assistant_chat', label: 'AI Assistant Chat' },
  { id: 'customer_chatbot', label: 'Customer Chatbot' },
  { id: 'ai_incoming_calls', label: 'AI Incoming Calls' },
  { id: 'ai_outgoing_calls', label: 'AI Outgoing Calls' },
  { id: 'ai_calling_campaigns', label: 'AI Calling Campaigns' },
  { id: 'specific_agents', label: 'Specific AI Agents' }
];

const CATEGORY_OPTIONS = [
  { id: 'general', label: 'General Info' },
  { id: 'product', label: 'Product Specs & Catalog' },
  { id: 'pricing', label: 'Approved Pricing' },
  { id: 'policy', label: 'Company Policy' },
  { id: 'faq', label: 'Customer FAQ' },
  { id: 'service', label: 'Service & Warranty' }
];

const TYPE_OPTIONS = [
  { id: 'all', label: 'All' },
  { id: 'text', label: 'Manual Text' },
  { id: 'url', label: 'Links' },
  { id: 'pdf', label: 'PDFs' }
];
const DOCUMENT_DATE = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric'
});

function branchToken(value) {
  return String(value || '').trim().toUpperCase();
}

function isAllBranches(value) {
  return ['', 'ALL', 'ALL BRANCHES', 'ALL UNITS'].includes(branchToken(value));
}

function resolveBranch(value, branches) {
  const token = branchToken(value);
  return branches.find(branch => [branch.branch_code, branch.custom_code, branch.legacy_code, branch.id]
    .some(code => code && branchToken(code) === token));
}

function branchLabel(value, branches) {
  if (isAllBranches(value)) return 'All Branches';
  const branch = resolveBranch(value, branches);
  if (branch) return formatBranchStandard(branch);
  return /^TNT\d+-B\d+$/i.test(value) ? branchToken(value) : 'Branch unavailable';
}

const loadPdfJs = () => {
  return new Promise((resolve, reject) => {
    const lib = window['pdfjs-dist/build/pdf'] || window.pdfjsLib;
    if (lib) return resolve(lib);
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js';
    script.onload = () => {
      const loadedLib = window['pdfjs-dist/build/pdf'] || window.pdfjsLib;
      if (!loadedLib) return reject(new Error('PDF.js library loaded but global object not found.'));
      loadedLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
      resolve(loadedLib);
    };
    script.onerror = () => reject(new Error('Failed to load PDF processing library from CDN'));
    document.head.appendChild(script);
  });
};

const extractTextFromPdf = async (file) => {
  const pdfjsLib = await loadPdfJs();
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const strings = content.items.map(item => item.str);
    text += strings.join(' ') + '\n';
  }
  return text.trim();
};

function BulkKnowledgeDialog({ documents, branches, tenantId, company, onCancel, onResult }) {
  const [pending, setPending] = useState(documents);
  const [changes, setChanges] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const form = useRef(null);
  const heading = useRef(null);
  const visibility = changes.visibility || '';
  const externalAllowed = visibility === 'public' || (!visibility && pending.every(doc => doc.visibility === 'public'));
  const overwriteChannels = Array.isArray(changes.allowedChannels);
  const restrictedChannelSelected = !externalAllowed && changes.allowedChannels?.some(channel => channel !== 'ai_assistant_chat');
  const incomplete = (overwriteChannels && !changes.allowedChannels.length) || restrictedChannelSelected ||
    (!externalAllowed && changes.externalVoiceApproved === true);
  const docLabel = pending.length === 1 ? 'document' : 'documents';

  useEffect(() => { heading.current?.focus(); }, []);

  const change = (field, value) => {
    setError('');
    setChanges(current => {
      const next = { ...current, [field]: value };
      if (value === undefined) delete next[field];
      if (field === 'visibility' && value === 'internal') {
        delete next.allowedChannels;
        delete next.externalVoiceApproved;
      }
      return next;
    });
  };

  const handleKeys = event => {
    if (!form.current?.contains(event.target)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!saving) onCancel();
    }
    if (event.key !== 'Tab') return;
    const controls = [...form.current.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled)')];
    const first = controls[0];
    const last = controls.at(-1);
    if (event.shiftKey && (event.target === first || event.target === heading.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  const save = async event => {
    event.preventDefault();
    if (saving || incomplete || !Object.keys(changes).length) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/ai/knowledge', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: pending.map(doc => doc.id), changes, tenantId, company })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !Array.isArray(data.updatedIds) || !Array.isArray(data.failed)) {
        throw new Error(data.error || 'The bulk update could not be confirmed. Try again.');
      }
      if (data.failed.length) {
        const failedIds = new Set(data.failed.map(item => item.id));
        setPending(current => current.filter(doc => failedIds.has(doc.id)));
        setError([...new Set(data.failed.map(item => item.message))].join(' ') || 'Some documents could not be updated.');
      }
      await onResult(data);
    } catch (cause) {
      setError(cause.message || 'The bulk update could not be confirmed. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="kb-modal-overlay crm-saas-modal-backdrop z-[1000]">
      <form ref={form} className="crm-saas-modal kb-bulk-modal w-full" role="dialog" aria-modal="true"
        aria-labelledby="kb-bulk-title" aria-busy={saving} onKeyDown={handleKeys} onSubmit={save}>
        <div className="flex shrink-0 items-start justify-between gap-2 border-b border-solid border-line px-3 py-2.5 sm:px-4">
          <div>
            <h2 ref={heading} id="kb-bulk-title" tabIndex={-1} className="m-0 text-lg font-semibold text-ink outline-none">
              Bulk Update
            </h2>
            <p className="mt-0.5 mb-0 text-xs text-muted tabular-nums">{pending.length} {docLabel} selected. Choose the settings to apply.</p>
          </div>
          <button type="button" aria-label="Close bulk update" className="kb-action-btn view" disabled={saving} onClick={onCancel}>×</button>
        </div>

        <div className="kb-bulk-body space-y-3 px-3 py-3 text-sm text-ink sm:px-4">
          <label className="block font-semibold">
            Document Visibility
            <select className="crm-saas-input mt-1 w-full min-h-[38px] px-2.5 py-1.5 text-sm" value={visibility} disabled={saving}
              onChange={event => change('visibility', event.target.value || undefined)}>
              <option value="">Keep current visibility</option>
              <option value="internal">Internal</option>
              <option value="public">Public</option>
            </select>
          </label>

          <fieldset className="m-0 min-w-0 rounded-lg border border-solid border-line p-2.5" disabled={saving || visibility === 'internal'}>
            <legend className="px-1 font-semibold">Allowed AI Channels</legend>
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={overwriteChannels}
                onChange={event => change('allowedChannels', event.target.checked ? ['ai_assistant_chat'] : undefined)} />
              Replace channels for selected documents
            </label>
            {overwriteChannels && (
              <div className="kb-bulk-fields mt-2 gap-1.5">
                {CHANNEL_OPTIONS.map(({ id, label }) => (
                  <label key={id} className="flex items-center gap-1.5 rounded-lg border border-solid border-line px-2 py-1 text-xs cursor-pointer">
                    <input type="checkbox" checked={changes.allowedChannels.includes(id)}
                      disabled={!externalAllowed && id !== 'ai_assistant_chat'}
                      onChange={event => change('allowedChannels', event.target.checked
                        ? [...changes.allowedChannels, id]
                        : changes.allowedChannels.filter(channel => channel !== id))} />
                    {label}
                  </label>
                ))}
              </div>
            )}
            {!externalAllowed && (
              <p className="mt-1.5 mb-0 text-xs text-muted">
                {visibility === 'internal'
                  ? 'Internal visibility sets channels to AI Assistant Chat and blocks external voice.'
                  : 'Choose Public visibility to apply external channels to this selection.'}
              </p>
            )}
          </fieldset>

          <div className="kb-bulk-fields">
            <label className="block font-semibold">
              Knowledge Category
              <select className="crm-saas-input mt-1 w-full min-h-[38px] px-2.5 py-1.5 text-sm" value={changes.category || ''} disabled={saving}
                onChange={event => change('category', event.target.value || undefined)}>
                <option value="">Keep current category</option>
                {CATEGORY_OPTIONS.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
              </select>
            </label>
            <label className="block font-semibold">
              Retrieval Status
              <select className="crm-saas-input mt-1 w-full min-h-[38px] px-2.5 py-1.5 text-sm" value={String(changes.isActive ?? '')} disabled={saving}
                onChange={event => change('isActive', event.target.value ? event.target.value === 'true' : undefined)}>
                <option value="">Keep current status</option>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </label>
            <label className="block font-semibold">
              External Voice Approval
              <select className="crm-saas-input mt-1 w-full min-h-[38px] px-2.5 py-1.5 text-sm" value={String(changes.externalVoiceApproved ?? '')} disabled={saving || visibility === 'internal'}
                onChange={event => change('externalVoiceApproved', event.target.value ? event.target.value === 'true' : undefined)}>
                <option value="">Keep current approval</option>
                <option value="false">Block external voice</option>
                <option value="true" disabled={!externalAllowed}>Approve external voice</option>
              </select>
            </label>
            <div className="min-w-0">
              <div className="flex items-center justify-between gap-2 font-semibold">
                <span>Target Branch</span>
                {changes.branch && (
                  <button type="button" disabled={saving} className="border-0 bg-transparent p-0 text-xs text-accent underline cursor-pointer"
                    onClick={() => change('branch', undefined)}>Keep current</button>
                )}
              </div>
              <div className="mt-1">
                {branches.length ? (
                  <UniversalBranchSelect branches={branches} allowAll allValue="all" title="Target branch"
                    placeholder="Keep current branch" value={changes.branch || 'keep'}
                    onChange={value => change('branch', value)} disabled={saving} />
                ) : (
                  <button type="button" className="crm-saas-input w-full min-h-[38px] px-2.5 py-1.5 text-left text-sm cursor-pointer" disabled={saving}
                    onClick={() => change('branch', changes.branch ? undefined : 'all')}>
                    {changes.branch ? 'All Branches' : 'Keep current branch'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {incomplete && <p role="status" className="m-0 text-xs text-muted">
            {overwriteChannels && !changes.allowedChannels.length
              ? 'Choose at least one channel or clear Replace channels.'
              : 'Choose Public visibility before applying external access.'}
          </p>}
          {error && <p role="alert" className="m-0 rounded-lg border border-solid border-red-500/30 bg-red-500/10 px-2.5 py-2 text-red-700 dark:text-red-400">{error}</p>}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-solid border-line px-3 py-2.5 sm:px-4">
          <button type="button" onClick={onCancel} disabled={saving} className="crm-saas-btn-secondary px-3.5 py-2 text-sm cursor-pointer">Cancel</button>
          <button type="submit" disabled={saving || incomplete || !Object.keys(changes).length}
            className="btn-primary crm-saas-btn-primary flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
            {saving && <Loader2 size={15} className="spin" aria-hidden="true" />}
            {saving ? 'Updating…' : 'Update ' + pending.length + ' ' + docLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

export default function AIKnowledgeBaseModule({ userCompany, tenantId }) {
  return <KnowledgeBaseWorkspace key={JSON.stringify([tenantId, userCompany])} userCompany={userCompany} tenantId={tenantId} />;
}

function KnowledgeBaseWorkspace({ userCompany, tenantId }) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [branches, setBranches] = useState([]);
  const [workspace, setWorkspace] = useState(null);
  const [selectedBranch, setSelectedBranch] = useState('all');
  const [activeBranchFilter, setActiveBranchFilter] = useState('all');
  const [canBulkUpdate, setCanBulkUpdate] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkResult, setBulkResult] = useState('');
  const [loadError, setLoadError] = useState('');
  const bulkButton = useRef(null);
  const searchInput = useRef(null);
  const documentRequest = useRef(0);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  
  const [docType, setDocType] = useState('text'); // text, url, pdf
  const [docTitle, setDocTitle] = useState('');
  const [docContent, setDocContent] = useState('');
  const [docUrl, setDocUrl] = useState('');
  const [docFile, setDocFile] = useState(null);
  const [docVisibility, setDocVisibility] = useState('internal');
  const [docCategory, setDocCategory] = useState('general');
  const [docAllowedChannels, setDocAllowedChannels] = useState(['ai_assistant_chat']);
  const [docExternalVoiceApproved, setDocExternalVoiceApproved] = useState(false);
  const [docIsActive, setDocIsActive] = useState(true);
  const [docProductIds, setDocProductIds] = useState([]);
  const [tenantProducts, setTenantProducts] = useState([]);
  const [channelFilter, setChannelFilter] = useState('all');
  
  const [viewingDoc, setViewingDoc] = useState(null);
  const [editingDoc, setEditingDoc] = useState(null);
  const [editContentState, setEditContentState] = useState('ready');
  const editContentRequest = useRef(null);
  const [savingDoc, setSavingDoc] = useState(false);

  useEffect(() => () => editContentRequest.current?.abort(), []);

  useEffect(() => {
    let active = true;
    async function loadBranchesAndProducts() {
      try {
        const workspaceKey = tenantId || userCompany;
        const [brRes, prodRes] = await Promise.all([
          workspaceKey ? getTenantBranches(workspaceKey) : null,
          getTenantProducts(tenantId || userCompany || 'Default', 'ALL')
        ]);
        const tenant = brRes?.tenant;
        if (active && brRes?.success && tenant?.tenantCode && (!tenantId ||
          [tenant.tenantId, tenant.tenantCode].some(value => branchToken(value) === branchToken(tenantId)))) {
          setWorkspace(tenant);
          const prefix = `${branchToken(tenant.tenantCode)}-B`;
          setBranches((brRes.branches || []).filter(branch => branchToken(branch.branch_code).startsWith(prefix)));
        }
        if (active && prodRes && prodRes.success && Array.isArray(prodRes.products)) {
          setTenantProducts(prodRes.products.filter(p => p.is_active !== false));
        }
      } catch (e) {
        console.warn('Failed to load tenant branches/products for knowledge base:', e);
      }
    }
    loadBranchesAndProducts();
    return () => { active = false; };
  }, [userCompany, tenantId]);

  const fetchDocuments = useCallback(async (signal) => {
    const request = ++documentRequest.current;
    const isCurrent = () => !signal?.aborted && documentRequest.current === request;
    const scopeKey = tenantId || userCompany || 'default';
    const docsCacheKey = aiCacheKeys().knowledgeDocs(scopeKey);
    let cachedDocs = [];
    let cachedCursor = null;
    let paintedFromCache = false;

    try {
      const cached = await readAiCache(docsCacheKey);
      if (cached && Array.isArray(cached.data)) {
        cachedDocs = cached.data;
        cachedCursor = cached.cursor || null;
        if (isCurrent()) {
          paintedFromCache = true;
          setDocuments(cachedDocs);
          if (typeof cached.canBulkUpdate === 'boolean') setCanBulkUpdate(cached.canBulkUpdate);
          setLoading(false);
        }
      }
    } catch {}

    try {
      const q = new URLSearchParams();
      if (tenantId) q.set('tenantId', tenantId);
      if (userCompany) q.set('company', userCompany);
      const sinceIso = paintedFromCache ? buildDeltaSinceCursor(cachedCursor) : null;
      if (sinceIso) q.set('since', sinceIso);

      const url = `/api/ai/knowledge${q.toString() ? `?${q.toString()}` : ''}`;
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error('Knowledge documents could not be loaded.');
      const data = await res.json();
      if (!isCurrent()) return;

      let nextDocs = data.documents || [];
      if (data.isDelta && paintedFromCache) {
        nextDocs = mergeRecordsById(cachedDocs, nextDocs, 'created_at');
        // Lightweight hard-delete reconciliation using IDs-only query
        try {
          const idQ = new URLSearchParams();
          if (tenantId) idQ.set('tenantId', tenantId);
          if (userCompany) idQ.set('company', userCompany);
          idQ.set('idsOnly', 'true');
          const idRes = await fetch(`/api/ai/knowledge?${idQ.toString()}`, { signal });
          if (idRes.ok) {
            const idJson = await idRes.json();
            if (Array.isArray(idJson?.ids)) {
              const liveIds = new Set(idJson.ids.map(String));
              nextDocs = nextDocs.filter(d => liveIds.has(String(d.id)));
            }
          }
        } catch {}
      }

      const nextCursor = data.cursor || computeMaxTimestamp(nextDocs, 'updated_at', cachedCursor);
      setDocuments(nextDocs);
      setCanBulkUpdate(data.canBulkUpdate === true);
      setLoadError('');
      writeAiCache(docsCacheKey, nextDocs, {
        cursor: nextCursor,
        extra: { canBulkUpdate: data.canBulkUpdate === true },
      }).catch(() => {});
    } catch {
      if (isCurrent() && !paintedFromCache) setLoadError('Knowledge documents could not be loaded.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [tenantId, userCompany]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.resolve().then(() => {
      if (!controller.signal.aborted) return fetchDocuments(controller.signal);
    });
    return () => controller.abort();
  }, [fetchDocuments]);

  const handleSaveDocument = async () => {
    if (savingDoc || (editingDoc && editContentState !== 'ready')) return;
    if (!docTitle) return alert('Please enter a title');
    const contentChanged = editingDoc && docContent !== editingDoc.content;
    if ((docType === 'text' || contentChanged) && !docContent.trim()) return alert('Please enter some text');
    if (!editingDoc && docType === 'url' && !docUrl) return alert('Please enter a valid URL');
    if (!editingDoc && docType === 'pdf' && !docFile) return alert('Please select a PDF file');
    
    setSavingDoc(true);
    try {
      if (editingDoc) {
        const patchRes = await fetch('/api/ai/knowledge', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: editingDoc.id,
            title: docTitle,
            visibility: docVisibility,
            branch: selectedBranch,
            category: docCategory,
            productIds: docProductIds,
            allowedChannels: docAllowedChannels,
            externalVoiceApproved: docVisibility === 'public' ? docExternalVoiceApproved : false,
            isActive: docIsActive,
            ...(contentChanged ? { content: docContent } : {})
          })
        });
        if (patchRes.ok) {
          setIsModalOpen(false);
          setIsViewModalOpen(false);
          resetForm();
          fetchDocuments();
        } else {
          const errJson = await patchRes.json().catch(() => ({}));
          alert(errJson.error || 'Failed to update knowledge document');
        }
        return;
      }

      let content = docContent;
      if (docType === 'pdf') {
        try {
          content = await extractTextFromPdf(docFile);
          if (!content) throw new Error('Extracted text is empty. PDF might be scanned or image-only.');
        } catch (err) {
          console.warn('Client-side PDF extraction failed. Falling back to the server-side parser:', err);
        }
      }

      const formData = new FormData();
      formData.append('title', docTitle);
      formData.append('type', docType);
      formData.append('visibility', docVisibility);
      formData.append('branch', selectedBranch);
      formData.append('category', docCategory);
      formData.append('productIds', JSON.stringify(docProductIds));
      formData.append('allowedChannels', JSON.stringify(docAllowedChannels));
      formData.append('externalVoiceApproved', String(docVisibility === 'public' ? docExternalVoiceApproved : false));
      formData.append('isActive', String(docIsActive));
      if (tenantId) formData.append('tenantId', tenantId);
      if (userCompany) formData.append('company', userCompany);
      
      if (docType === 'text') {
        formData.append('content', docContent);
      } else if (docType === 'url') {
        formData.append('url', docUrl);
      } else if (docType === 'pdf') {
        if (content) {
          formData.append('content', content); // Send extracted text directly
        } else {
          formData.append('file', docFile); // Fallback to raw file upload
        }
      }

      const res = await fetch('/api/ai/knowledge', {
        method: 'POST',
        body: formData
      });
      
      if (res.ok) {
        setIsModalOpen(false);
        setIsViewModalOpen(false);
        resetForm();
        fetchDocuments();
      } else {
        let errorMsg = "Failed to save";
        try {
          const data = await res.json();
          errorMsg = data.error || errorMsg;
        } catch (e) {
          const rawText = await res.text();
          if (rawText.includes("Payload Too Large") || rawText.includes("Request Entity Too Large") || res.status === 413) {
            errorMsg = "This PDF file is too large to process. Please optimize the PDF or copy its text content manually.";
          } else {
            errorMsg = rawText || errorMsg;
          }
        }
        alert(errorMsg);
      }
    } catch (e) {
      alert("Error: " + e.message);
    } finally {
      setSavingDoc(false);
    }
  };

  const handleDelete = async (id) => {
    if(!(await crmConfirm("Are you sure you want to delete this document? The AI will no longer be able to use it."))) return;
    try {
      const res = await fetch(`/api/ai/knowledge?id=${id}`, { method: 'DELETE' });
      if (res.ok) {
        setDocuments(prev => {
          const next = prev.filter(d => d.id !== id);
          const docsCacheKey = aiCacheKeys().knowledgeDocs(tenantId || userCompany || 'default');
          writeAiCache(docsCacheKey, next, { cursor: computeMaxTimestamp(next, 'updated_at') }).catch(() => {});
          return next;
        });
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchFullDocument = async (id, signal) => {
    const response = await fetch(`/api/ai/knowledge/content?id=${encodeURIComponent(id)}`, { signal });
    return response.ok ? response.json() : null;
  };

  const openViewModal = async (doc) => {
    setViewingDoc(doc);
    setIsViewModalOpen(true);
    // Fetch content if missing
    if (!doc.content) {
      const data = await fetchFullDocument(doc.id);
      setViewingDoc({ ...doc, content: data?.content });
    }
  };

  const loadEditContent = async (doc) => {
    editContentRequest.current?.abort();
    const request = new AbortController();
    editContentRequest.current = request;
    setEditContentState('loading');
    try {
      const data = await fetchFullDocument(doc.id, request.signal);
      if (request.signal.aborted) return;
      if (typeof data?.content !== 'string') throw new Error('Knowledge text is unavailable');
      setEditingDoc({ ...doc, content: data.content });
      setDocContent(data.content);
      setEditContentState('ready');
    } catch {
      if (!request.signal.aborted) setEditContentState('error');
    }
  };

  const openEditModal = (doc) => {
    editContentRequest.current?.abort();
    setEditingDoc(doc);
    setDocTitle(doc.title);
    setDocType(doc.type || 'text');
    setDocVisibility(doc.visibility || 'internal');
    setSelectedBranch(doc.branch || 'all');
    setDocCategory(doc.category || 'general');
    setDocAllowedChannels(Array.isArray(doc.allowedChannels) && doc.allowedChannels.length > 0 ? doc.allowedChannels : ['ai_assistant_chat']);
    setDocExternalVoiceApproved(Boolean(doc.externalVoiceApproved));
    setDocIsActive(doc.isActive !== false);
    setDocProductIds(Array.isArray(doc.productIds) ? doc.productIds : []);
    setIsModalOpen(true);
    if (doc.content) {
      setDocContent(doc.content);
      setEditContentState('ready');
    } else {
      setDocContent('');
      loadEditContent(doc);
    }
  };

  const resetForm = () => {
    editContentRequest.current?.abort();
    setEditingDoc(null);
    setEditContentState('ready');
    setDocTitle('');
    setDocContent('');
    setDocUrl('');
    setDocFile(null);
    setDocType('text');
    setDocVisibility('internal');
    setSelectedBranch('all');
    setDocCategory('general');
    setDocAllowedChannels(['ai_assistant_chat']);
    setDocExternalVoiceApproved(false);
    setDocIsActive(true);
    setDocProductIds([]);
    setViewingDoc(null);
  };

  const handleVisibilityChange = (nextVis) => {
    setDocVisibility(nextVis);
    if (nextVis === 'internal') {
      setDocExternalVoiceApproved(false);
      setDocAllowedChannels(['ai_assistant_chat']);
    } else if (!docAllowedChannels.includes('customer_chatbot')) {
      setDocAllowedChannels((prev) => Array.from(new Set([...prev, 'customer_chatbot'])));
    }
  };

  const toggleDocChannel = (channelId) => {
    if (docVisibility !== 'public' && channelId !== 'ai_assistant_chat') return;
    setDocAllowedChannels((prev) => {
      const has = prev.includes(channelId);
      const next = has ? prev.filter((c) => c !== channelId) : [...prev, channelId];
      return next.length > 0 ? next : ['ai_assistant_chat'];
    });
  };

  // Modern UI states
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilterTab, setActiveFilterTab] = useState('all');

  // Stats calculation
  const totalCount = documents.length;
  const textCount = documents.filter(d => d.type === 'text').length;
  const urlCount = documents.filter(d => d.type === 'url').length;
  const pdfCount = documents.filter(d => d.type === 'pdf').length;

  // Search & Filter execution (Title, Type, Branch, and Channel)
  const filteredDocuments = documents.filter(doc => {
    const matchesSearch = doc.title.toLowerCase().includes(searchQuery.trim().toLowerCase());
    const matchesType = activeFilterTab === 'all' || doc.type === activeFilterTab;
    const docBranch = resolveBranch(doc.branch, branches);
    const matchesBranch = activeBranchFilter === 'all' ||
      branchToken(docBranch?.branch_code || doc.branch) === branchToken(activeBranchFilter);
    const matchesChannel =
      channelFilter === 'all' ||
      (channelFilter === 'voice_approved'
        ? Boolean(doc.externalVoiceApproved && doc.visibility === 'public')
        : Array.isArray(doc.allowedChannels) && doc.allowedChannels.includes(channelFilter));
    return matchesSearch && matchesType && matchesBranch && matchesChannel;
  });
  const activeBranches = branches.filter(branch => branch.is_active !== false);
  const branchFilterOptions = activeBranches.map(branch => ({ ...branch, custom_code: null, legacy_code: null }));
  const selectedDocuments = filteredDocuments.filter(doc => selectedIds.has(doc.id));
  const allMatchingSelected = selectedDocuments.length > 0 && selectedDocuments.length === filteredDocuments.length;
  const companyName = workspace?.companyName || userCompany || '';
  const workspaceLabel = [workspace?.tenantCode, companyName !== workspace?.tenantCode && !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(companyName) ? companyName : '']
    .filter(Boolean).join(' — ');

  const changeFilter = (setFilter, value) => {
    setFilter(value);
    setSelectedIds(new Set());
    setBulkResult('');
  };

  const toggleDocument = (id, checked) => {
    setSelectedIds(previous => {
      const next = new Set(previous);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
    setBulkResult('');
  };

  const closeBulk = () => {
    setBulkOpen(false);
    requestAnimationFrame(() => {
      const trigger = bulkButton.current;
      (trigger && !trigger.disabled ? trigger : searchInput.current)?.focus();
    });
  };

  const finishBulk = async ({ updatedIds, unchangedIds = [], failed }) => {
    setSelectedIds(new Set(failed.map(item => item.id)));
    const updated = `${updatedIds.length} ${updatedIds.length === 1 ? 'document' : 'documents'} updated.`;
    setBulkResult([
      updated,
      unchangedIds.length ? `${unchangedIds.length} already matched.` : '',
      failed.length ? `${failed.length} could not be updated.` : ''
    ].filter(Boolean).join(' '));
    if (!failed.length) closeBulk();
    if (updatedIds.length) await fetchDocuments();
  };

  return (
    <div className="kb-workspace w-full min-w-0 p-3 sm:p-4 lg:p-5">
      <style>{`
        @layer components {
          .kb-toolbar {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: .5rem;
            padding: .625rem;
            background: var(--bg-surface);
            border: 1px solid var(--border-light);
            border-radius: 14px;
          }
          .kb-toolbar-search { position: relative; flex: 2 1 12rem; min-width: 0; }
          .kb-toolbar-branch, .kb-toolbar-channel { flex: 1 1 11rem; min-width: 0; }
          .kb-input {
            width: 100%;
            min-height: 38px;
            padding: .45rem .625rem;
            border: 1px solid var(--border-light);
            border-radius: 10px;
            background: var(--bg-surface);
            color: var(--text-primary);
            font-size: .85rem;
          }
          .kb-input:focus-visible, .kb-workspace button:focus-visible {
            outline: 2px solid var(--accent-color);
            outline-offset: 2px;
          }
          .kb-workspace input[type='checkbox'] { accent-color: var(--accent-color); }
          .kb-grid, .kb-bulk-fields { display: grid; gap: .75rem; }
          .kb-grid { grid-template-columns: repeat(auto-fill, minmax(min(100%, 21rem), 1fr)); }
          .kb-bulk-fields { grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr)); }
          .kb-card {
            background: var(--bg-surface);
            border: 1px solid var(--border-light);
            border-radius: 16px;
            overflow: hidden;
            display: flex;
            flex-direction: column;
            min-width: 0;
            transition: border-color 0.2s ease, box-shadow 0.2s ease;
            box-shadow: 0 1px 3px rgba(0,0,0,0.02), 0 1px 2px rgba(0,0,0,0.04);
          }
          .kb-card:hover, .kb-card-selected {
            border-color: var(--accent-color);
          }
          .kb-icon-container {
            padding: 0.6rem;
            border-radius: 10px;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .kb-icon-container.text {
            background: rgba(37, 99, 235, 0.1);
            color: #2563eb;
          }
          .kb-icon-container.url {
            background: rgba(6, 182, 212, 0.1);
            color: #06b6d4;
          }
          .kb-icon-container.pdf {
            background: rgba(139, 92, 246, 0.1);
            color: #8b5cf6;
          }
          .kb-badge {
            font-size: 0.7rem;
            font-weight: 600;
            padding: 0.2rem 0.5rem;
            border-radius: 6px;
            text-transform: uppercase;
            letter-spacing: 0.02em;
          }
          .kb-badge.text {
            background: rgba(37, 99, 235, 0.1);
            color: #2563eb;
          }
          .kb-badge.url {
            background: rgba(6, 182, 212, 0.1);
            color: #06b6d4;
          }
          .kb-badge.pdf {
            background: rgba(139, 92, 246, 0.1);
            color: #8b5cf6;
          }
          .kb-pulse-dot {
            width: 8px;
            height: 8px;
            border-radius: 50%;
            display: inline-block;
            position: relative;
          }
          .kb-pulse-dot::after {
            content: '';
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            border-radius: 50%;
            background-color: currentColor;
            animation: kb-pulse 2s infinite ease-in-out;
          }
          @keyframes kb-pulse {
            0% { transform: scale(1); opacity: 0.85; }
            100% { transform: scale(2.5); opacity: 0; }
          }
          .kb-filter-tab {
            background: none;
            border: none;
            padding: .375rem .65rem;
            border-radius: 8px;
            font-size: 0.85rem;
            font-weight: 500;
            color: var(--text-secondary);
            cursor: pointer;
            transition: all 0.2s ease;
          }
          .kb-filter-tab:hover {
            color: var(--text-primary);
          }
          .kb-filter-tab.active {
            background-color: var(--accent-color);
            color: #ffffff !important;
          }
          .kb-action-btn {
            display: flex;
            align-items: center;
            gap: 0.35rem;
            padding: 0.45rem 0.85rem;
            border-radius: 8px;
            font-size: 0.8rem;
            font-weight: 500;
            cursor: pointer;
            border: 1px solid transparent;
            transition: all 0.2s ease;
            background: transparent;
          }
          .kb-action-btn.view {
            color: var(--text-secondary);
            background: var(--bg-surface);
            border-color: var(--border-light);
          }
          .kb-action-btn.view:hover {
            color: var(--text-primary);
            background: var(--bg-primary);
            border-color: var(--text-secondary);
          }
          .kb-action-btn.edit {
            color: #2563eb;
            background: rgba(37, 99, 235, 0.08);
          }
          .kb-action-btn.edit:hover {
            color: #ffffff;
            background: #2563eb;
          }
          .kb-action-btn.delete {
            color: #ef4444;
            background: rgba(239, 68, 68, 0.08);
            padding: 0.45rem 0.65rem;
          }
          .kb-action-btn.delete:hover {
            color: #ffffff;
            background: #ef4444;
          }
          .kb-modal-overlay {
            animation: kb-fadeIn 0.2s ease-out;
          }
          .kb-bulk-modal {
            max-width: 42rem;
            max-height: calc(100dvh - 2rem);
            display: flex;
            flex-direction: column;
            padding: 0;
            overflow: hidden;
            animation: kb-slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1);
          }
          .kb-bulk-body { min-height: 0; overflow-y: auto; }
          .kb-selector-card {
            border: 1.5px solid var(--border-light);
            border-radius: 12px;
            padding: 1rem;
            display: flex;
            flex-direction: column;
            align-items: center;
            text-align: center;
            cursor: pointer;
            transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
            background: var(--bg-surface);
          }
          .kb-selector-card:hover {
            border-color: var(--accent-color);
            background: var(--spc-raised, var(--bg-primary));
            transform: translateY(-1px);
          }
          .kb-selector-card.active {
            border-color: var(--accent-color);
            background: rgba(37, 99, 235, 0.06);
            box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.15);
          }
          @keyframes kb-fadeIn {
            from { opacity: 0; }
            to { opacity: 1; }
          }
          @keyframes kb-slideUp {
            from { transform: translateY(16px); opacity: 0; }
            to { transform: translateY(0); opacity: 1; }
          }
          @media (max-width: 767px) {
            .kb-toolbar-search, .kb-toolbar-branch, .kb-toolbar-channel { flex: 1 1 100%; width: 100%; }
            .kb-badge { font-size: 0.75rem; }
            .kb-selector-card { padding: 0.65rem; }
          }
        }
      `}</style>

      <div inert={bulkOpen}>
        <header className="mb-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-0">
            <h1 className="m-0 flex items-center gap-2 text-base font-bold text-ink sm:text-2xl">
              <BookOpen size={23} className="shrink-0 text-accent" aria-hidden="true" />
              <span>AI Knowledge Base (RAG)</span>
            </h1>
            {workspaceLabel && (
              <p className="mt-1 mb-0 flex items-center gap-1.5 text-xs text-muted">
                <Building2 size={13} className="shrink-0" aria-hidden="true" /> {workspaceLabel}
              </p>
            )}
          </div>
          <button type="button" onClick={() => { resetForm(); setIsModalOpen(true); }}
            className="btn-primary crm-saas-btn-primary flex shrink-0 items-center gap-2 px-3.5 py-2 text-sm font-semibold cursor-pointer">
            <Plus size={16} aria-hidden="true" /> Add Knowledge
          </button>
        </header>

        {!loading && documents.length > 0 && (
          <section aria-label="Document filters" className="mb-3">
            <div className="kb-toolbar crm-saas-card">
              <div className="kb-toolbar-search">
                <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input ref={searchInput} type="search" aria-label="Search documents" placeholder="Search documents"
                  value={searchQuery} onChange={event => changeFilter(setSearchQuery, event.target.value)}
                  className="crm-saas-input w-full min-h-[38px] py-1.5 pr-2.5 pl-9 text-sm" />
              </div>
              {branchFilterOptions.length > 0 && (
                <div className="kb-toolbar-branch">
                  <UniversalBranchSelect branches={branchFilterOptions} mode="filter" value={activeBranchFilter}
                    onChange={value => changeFilter(setActiveBranchFilter, value)}
                    title="Filter by branch" allValue="all" />
                </div>
              )}
              <div className="kb-toolbar-channel">
                <select aria-label="Filter by AI channel" className="crm-saas-input w-full min-h-[38px] px-2.5 py-1.5 text-sm" value={channelFilter}
                  onChange={event => changeFilter(setChannelFilter, event.target.value)}>
                  <option value="all">All Channels</option>
                  <option value="voice_approved">External Voice Approved</option>
                  {CHANNEL_OPTIONS.map(channel => <option key={channel.id} value={channel.id}>{channel.label}</option>)}
                </select>
              </div>
              {canBulkUpdate && (
                <button ref={bulkButton} type="button" disabled={!selectedDocuments.length}
                  onClick={() => setBulkOpen(true)} className="btn-primary crm-saas-btn-primary flex shrink-0 items-center gap-2 px-3.5 py-2 text-sm font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
                  <Edit3 size={15} aria-hidden="true" /> Bulk Update
                </button>
              )}
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
              <div role="group" aria-label="Document type" className="crm-saas-pill-track max-w-full flex flex-nowrap overflow-x-auto whitespace-nowrap no-scrollbar md:flex-wrap">
                {TYPE_OPTIONS.map(({ id, label }, index) => (
                  <button key={id} type="button" aria-pressed={activeFilterTab === id}
                    onClick={() => changeFilter(setActiveFilterTab, id)}
                    className={'kb-filter-tab shrink-0 whitespace-nowrap border-0' + (activeFilterTab === id ? ' active' : '')}>
                    {label} <span className="tabular-nums opacity-80">{[totalCount, textCount, urlCount, pdfCount][index]}</span>
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted tabular-nums">
                {canBulkUpdate && filteredDocuments.length > 0 ? (
                  <>
                    <button type="button" className="border-0 bg-transparent p-0 font-semibold text-accent cursor-pointer disabled:opacity-50 disabled:cursor-default" onClick={() => {
                      setSelectedIds(new Set(filteredDocuments.map(doc => doc.id)));
                      setBulkResult('');
                    }} disabled={allMatchingSelected}>
                      Select all {filteredDocuments.length} matching
                    </button>
                    <span role="status">{selectedDocuments.length} selected</span>
                    {selectedDocuments.length > 0 && (
                      <button type="button" className="border-0 bg-transparent p-0 text-muted hover:text-ink underline cursor-pointer" onClick={() => setSelectedIds(new Set())}>Clear selection</button>
                    )}
                  </>
                ) : <span>{filteredDocuments.length} matching</span>}
              </div>
            </div>
          </section>
        )}

        {bulkResult && <p role="status" className="mt-0 mb-2 text-sm text-ink">{bulkResult}</p>}
        {loadError && (
          <div role="alert" className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-solid border-red-500/30 bg-red-500/10 p-3 text-sm text-ink">
            {loadError}
            <button type="button" className="border-0 bg-transparent p-0 font-semibold text-accent cursor-pointer" onClick={() => fetchDocuments()}>Retry</button>
          </div>
        )}

      {/* Documents Grid / Main Section */}
      {loading ? (
        <PremiumProgressLoader message="Loading Knowledge Base" active={loading} />
      ) : documents.length === 0 ? (
        !loadError && <div className="crm-saas-card border-dashed px-4 py-8 text-center">
          <Database size={24} className="mx-auto mb-2 text-accent" aria-hidden="true" />
          <h2 className="m-0 text-sm font-semibold text-ink">No knowledge documents yet</h2>
          <p className="mt-1 mb-0 text-xs text-muted">Add text, a website link, or a PDF to get started.</p>
        </div>
      ) : filteredDocuments.length === 0 ? (
        <div className="crm-saas-card px-4 py-8 text-center">
          <Search size={24} className="mx-auto mb-2 text-muted" aria-hidden="true" />
          <h2 className="m-0 text-sm font-semibold text-ink">No matching documents</h2>
          <button type="button" className="border-0 bg-transparent p-0 mt-1.5 text-xs font-semibold text-accent cursor-pointer" onClick={() => {
            setSearchQuery('');
            setActiveBranchFilter('all');
            setChannelFilter('all');
            changeFilter(setActiveFilterTab, 'all');
          }}>Clear filters</button>
        </div>
      ) : (
        <div className="kb-grid">
          {filteredDocuments.map(doc => {
            const selected = selectedIds.has(doc.id);
            const date = doc.created_at ? new Date(doc.created_at) : null;
            const voiceApproved = doc.visibility === 'public' && doc.externalVoiceApproved;
            const status = doc.isActive === false ? 'Inactive' : doc.indexingStatus === 'pending' ? 'Pending Index' : 'Indexed & Active';
            const type = doc.type === 'url' ? 'Link' : doc.type === 'pdf' ? 'PDF' : 'Text';
            return (
              <article key={doc.id} className={'kb-card crm-saas-card-interactive' + (selected ? ' kb-card-selected' : '')}>
                <div className="flex items-start gap-2.5 px-3 pt-3">
                  {canBulkUpdate && (
                    <input type="checkbox" aria-label={'Select ' + doc.title}
                      className="mt-1 h-4 w-4 shrink-0 cursor-pointer" checked={selected}
                      onChange={event => toggleDocument(doc.id, event.target.checked)} />
                  )}
                  <div className={'kb-icon-container shrink-0 ' + doc.type}>
                    {doc.type === 'url' ? <Globe size={16} /> : doc.type === 'pdf' ? <File size={16} /> : <FileText size={16} />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="m-0 text-sm font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{doc.title}</h2>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted">
                      <span className={'kb-badge ' + doc.type}>{type}</span>
                      <span className={doc.visibility === 'public' ? 'font-semibold text-emerald-700 dark:text-emerald-400' : 'font-semibold'}>
                        {doc.visibility === 'public' ? 'Public' : 'Internal'}
                      </span>
                      {date && !Number.isNaN(date.getTime()) && <time dateTime={doc.created_at}>{DOCUMENT_DATE.format(date)}</time>}
                    </div>
                  </div>
                </div>

                <div className="flex flex-1 flex-col gap-1.5 px-3 py-2 text-xs">
                  <div className="flex min-w-0 items-start gap-1.5 text-muted">
                    <Building2 size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
                    <span className="[overflow-wrap:anywhere]">{branchLabel(doc.branch, branches)}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="font-medium text-ink">{CATEGORY_OPTIONS.find(category => category.id === doc.category)?.label || 'General Info'}</span>
                    <span className={'inline-flex items-center gap-1 rounded border border-solid border-line px-1.5 py-0.5 ' + (voiceApproved ? 'text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/30' : 'text-muted')}>
                      {voiceApproved && <PhoneCall size={11} aria-hidden="true" />}
                      {voiceApproved ? 'Voice Approved' : 'Voice Blocked'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(doc.allowedChannels || []).map(channel => (
                      <span key={channel} className="rounded border border-solid border-line bg-raised px-1.5 py-0.5 text-muted">
                        {CHANNEL_OPTIONS.find(option => option.id === channel)?.label || channel}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="mt-auto flex flex-wrap items-center justify-between gap-1.5 border-t border-solid border-line px-3 py-2">
                  <span className="flex items-center gap-1.5 text-xs text-muted">
                    <span className={`kb-pulse-dot ${doc.isActive === false ? 'bg-red-600 text-red-600' : status === 'Pending Index' ? 'bg-amber-600 text-amber-600' : 'bg-emerald-600 text-emerald-600'}`} />
                    {status}
                  </span>
                  <div className="ml-auto flex flex-wrap gap-1">
                    <button type="button" onClick={() => openViewModal(doc)} className="kb-action-btn view" title="View Content">
                      <Eye size={14} aria-hidden="true" /> View
                    </button>
                    <button type="button" onClick={() => openEditModal(doc)} className="kb-action-btn edit" title="Edit">
                      <Edit3 size={14} aria-hidden="true" /> Edit
                    </button>
                    <button type="button" onClick={() => handleDelete(doc.id)} className="kb-action-btn delete" aria-label={'Delete ' + doc.title}>
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* View Modal */}
      {isViewModalOpen && viewingDoc && (
        <div className="kb-modal-overlay crm-saas-modal-backdrop z-[1000]">
          <div className="crm-saas-modal w-full max-w-[800px] max-h-[90vh] flex flex-col p-5 sm:p-6">
            <div className="flex justify-between items-center mb-5 gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className={`kb-icon-container shrink-0 p-2 ${viewingDoc.type}`}>
                  {viewingDoc.type === 'url' ? <Globe size={18} /> : viewingDoc.type === 'pdf' ? <File size={18} /> : <FileText size={18} />}
                </div>
                <h3 className="m-0 text-lg font-semibold text-ink truncate">{viewingDoc.title}</h3>
              </div>
              <button type="button" onClick={() => setIsViewModalOpen(false)} className="border-0 bg-transparent text-2xl leading-none cursor-pointer text-muted hover:text-ink p-1">×</button>
            </div>
            
            <div className="overflow-y-auto flex-1 p-5 bg-canvas rounded-xl border border-solid border-line whitespace-pre-wrap font-inherit text-sm leading-relaxed text-ink">
              {viewingDoc.content ? viewingDoc.content : <div className="flex items-center gap-2 text-muted"><Loader2 size={16} className="spin" /> Loading content...</div>}
            </div>

            <div className="mt-5 flex justify-end gap-3 pt-4 border-t border-solid border-line">
              <button 
                type="button"
                onClick={() => setIsViewModalOpen(false)} 
                className="crm-saas-btn-secondary px-4 py-2 text-sm cursor-pointer"
              >
                Close
              </button>
              <button 
                type="button"
                onClick={() => { setIsViewModalOpen(false); openEditModal(viewingDoc); }} 
                className="btn-primary crm-saas-btn-primary px-5 py-2 text-sm cursor-pointer"
              >
                Edit Content
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Modal */}
      {isModalOpen && (
        <div className="kb-modal-overlay crm-saas-modal-backdrop z-[1000]">
          <div className="crm-saas-modal w-full max-w-[600px] max-h-[90vh] overflow-y-auto p-5 sm:p-6">
            <div className="flex justify-between items-center mb-5 pb-3.5 border-b border-solid border-line">
              <h3 className="m-0 text-lg font-semibold text-ink">
                {editingDoc ? 'Edit Document' : 'Add Knowledge Document'}
              </h3>
              <button type="button" onClick={() => { setIsModalOpen(false); resetForm(); }} disabled={savingDoc} className="border-0 bg-transparent text-2xl leading-none cursor-pointer text-muted hover:text-ink p-1 disabled:opacity-50">×</button>
            </div>
            
            <div className="flex flex-col gap-5">
              <div>
                <label className="block text-sm font-semibold mb-2 text-ink">Document Title</label>
                <input 
                  type="text" 
                  value={docTitle} 
                  onChange={e => setDocTitle(e.target.value)}
                  placeholder="e.g. Sales Script 2026, Company Policy"
                  className="crm-saas-input w-full px-3.5 py-2.5 text-sm" 
                />
              </div>

              <div>
                <label className="block text-sm font-semibold mb-2 text-ink">
                  Target Company / Branch
                </label>
                {activeBranches.length ? (
                  <UniversalBranchSelect branches={activeBranches.map(branch => ({ ...branch, custom_code: branch.legacy_code || branch.custom_code }))}
                    allowAll allValue="all" title="Target branch" placeholder="Select a branch"
                    value={isAllBranches(selectedBranch) ? 'all' : resolveBranch(selectedBranch, branches)?.branch_code || selectedBranch}
                    onChange={setSelectedBranch} />
                ) : (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
                    {branchLabel(selectedBranch, branches)}
                    {!isAllBranches(selectedBranch) && (
                      <button type="button" className="border-0 bg-transparent p-0 font-semibold text-accent cursor-pointer" onClick={() => setSelectedBranch('all')}>
                        Use All Branches
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div>
                <label className="block text-sm font-semibold mb-2 text-ink">Document Visibility</label>
                <div className="grid grid-cols-2 gap-3">
                  <div 
                    onClick={() => handleVisibilityChange('internal')}
                    className={`kb-selector-card p-3 flex-row items-center gap-2 justify-center ${docVisibility === 'internal' ? 'active' : ''}`}
                  >
                    <Eye size={18} className="text-muted" />
                    <div className="font-semibold text-sm text-ink">Internal</div>
                  </div>
                  <div 
                    onClick={() => handleVisibilityChange('public')}
                    className={`kb-selector-card p-3 flex-row items-center gap-2 justify-center ${docVisibility === 'public' ? 'active' : ''}`}
                  >
                    <Globe size={18} className="text-emerald-500" />
                    <div className="font-semibold text-sm text-ink">Public</div>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-ink">
                    <Tag size={13} className="inline mr-1 align-middle" /> Knowledge Category
                  </label>
                  <select
                    value={docCategory}
                    onChange={e => setDocCategory(e.target.value)}
                    className="crm-saas-input w-full px-3 py-2 text-sm"
                  >
                    {CATEGORY_OPTIONS.map(cat => (
                      <option key={cat.id} value={cat.id}>{cat.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-ink">
                    <Power size={13} className="inline mr-1 align-middle" /> Retrieval Status
                  </label>
                  <label className="flex items-center gap-2 px-3 py-2 rounded-xl border border-solid border-line bg-surface cursor-pointer text-sm text-ink">
                    <input type="checkbox" checked={docIsActive} onChange={e => setDocIsActive(e.target.checked)} />
                    <span>{docIsActive ? 'Active for Retrieval' : 'Disabled / Paused'}</span>
                  </label>
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold mb-2 text-ink">
                  Allowed AI Channels
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-[repeat(auto-fit,minmax(165px,1fr))] gap-2">
                  {CHANNEL_OPTIONS.map(ch => {
                    const disabled = docVisibility !== 'public' && ch.id !== 'ai_assistant_chat';
                    const checked = docAllowedChannels.includes(ch.id);
                    return (
                      <label
                        key={ch.id}
                        className={`flex items-center gap-2 px-2.5 py-2 rounded-lg border border-solid text-xs font-medium transition ${
                          checked ? 'border-accent' : 'border-line'
                        } ${
                          disabled
                            ? 'bg-raised opacity-55 cursor-not-allowed'
                            : checked
                              ? 'bg-blue-500/10 cursor-pointer'
                              : 'bg-surface cursor-pointer hover:bg-raised'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={disabled}
                          onChange={() => toggleDocChannel(ch.id)}
                        />
                        <span>{ch.label}</span>
                      </label>
                    );
                  })}
                </div>
                {docVisibility !== 'public' && (
                  <p className="text-xs text-amber-700 dark:text-amber-400 mt-1.5 mb-0">
                    Internal documents are restricted to internal AI Assistant Chat only and cannot be exposed to external callers or public chatbots.
                  </p>
                )}
              </div>

              <div className={`px-3.5 py-3 rounded-xl border border-solid ${
                docExternalVoiceApproved && docVisibility === 'public'
                  ? 'border-emerald-500/30 bg-emerald-500/10'
                  : 'border-amber-500/30 bg-amber-500/10'
              }`}>
                <label className={`flex items-center gap-2 font-semibold text-sm text-ink ${docVisibility === 'public' ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                  <input
                    type="checkbox"
                    checked={docVisibility === 'public' && docExternalVoiceApproved}
                    disabled={docVisibility !== 'public'}
                    onChange={e => setDocExternalVoiceApproved(e.target.checked)}
                  />
                  <ShieldAlert size={16} className={docExternalVoiceApproved && docVisibility === 'public' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'} />
                  <span>Explicitly Approve for External AI Voice Calls</span>
                </label>
                <p className="text-xs text-muted mt-1 mb-0 ml-6">
                  Required before AI Incoming Calls, AI Outgoing Calls, or AI Campaigns can speak answers from this document.
                </p>
              </div>

              {tenantProducts.length > 0 && (
                <div>
                  <label className="block text-sm font-semibold mb-1.5 text-ink">
                    <Package size={13} className="inline mr-1 align-middle" /> Linked Products (Optional — for Product-Specific Voice Agents)
                  </label>
                  <div className="max-h-[110px] overflow-y-auto border border-solid border-line rounded-xl p-2 flex flex-wrap gap-1.5 bg-canvas">
                    {tenantProducts.slice(0, 80).map(prod => {
                      const pid = String(prod.id);
                      const active = docProductIds.includes(pid);
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => setDocProductIds(prev => prev.includes(pid) ? prev.filter(x => x !== pid) : [...prev, pid])}
                          className={`text-xs px-2.5 py-1 rounded-md border border-solid cursor-pointer transition ${
                            active
                              ? 'border-accent bg-blue-500/12 text-accent font-semibold'
                              : 'border-line bg-surface text-muted hover:text-ink'
                          }`}
                        >
                          {prod.name}{prod.sku ? ` (${prod.sku})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {!editingDoc && (
                <div>
                  <label className="block text-sm font-semibold mb-2.5 text-ink">Source Type</label>
                  <div className="grid grid-cols-3 gap-2 md:gap-3">
                    <div 
                      onClick={() => setDocType('text')}
                      className={`kb-selector-card ${docType === 'text' ? 'active' : ''}`}
                    >
                      <FileText size={24} className="text-blue-600 dark:text-blue-400 mb-2" />
                      <div className="font-semibold text-sm text-ink">Manual Text</div>
                      <div className="text-[11px] text-muted mt-1">Paste rules directly</div>
                    </div>
                    <div 
                      onClick={() => setDocType('url')}
                      className={`kb-selector-card ${docType === 'url' ? 'active' : ''}`}
                    >
                      <Globe size={24} className="text-cyan-600 dark:text-cyan-400 mb-2" />
                      <div className="font-semibold text-sm text-ink">Website URL</div>
                      <div className="text-[11px] text-muted mt-1">Scrape web content</div>
                    </div>
                    <div 
                      onClick={() => setDocType('pdf')}
                      className={`kb-selector-card ${docType === 'pdf' ? 'active' : ''}`}
                    >
                      <File size={24} className="text-violet-600 dark:text-violet-400 mb-2" />
                      <div className="font-semibold text-sm text-ink">PDF Upload</div>
                      <div className="text-[11px] text-muted mt-1">Extract PDF content</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Notice when editing documents */}
              {editingDoc && (
                <div className="px-3.5 py-3 bg-canvas border border-solid border-line rounded-xl text-xs text-muted flex items-center gap-2">
                  <Database size={16} className="shrink-0" />
                  <span>
                    Editing <strong>{docType.toUpperCase()}</strong> type document. Edit the title and actual text contents below.
                  </span>
                </div>
              )}

              {/* Type specific fields */}
              {(docType === 'text' || editingDoc) && (
                <div>
                  <label htmlFor="kb-document-text" className="block text-sm font-semibold mb-2 text-ink">Knowledge Text / Rules</label>
                  {editContentState === 'loading' && (
                    <p role="status" className="mt-0 mb-2 text-sm text-muted">Loading knowledge text…</p>
                  )}
                  {editContentState === 'error' && (
                    <p role="alert" className="mt-0 mb-2 text-sm text-ink">
                      Could not load the saved knowledge text.{' '}
                      <button type="button" className="border-0 bg-transparent p-0 font-semibold text-accent cursor-pointer" onClick={() => loadEditContent(editingDoc)}>Retry</button>
                    </p>
                  )}
                  <textarea 
                    id="kb-document-text"
                    value={docContent} 
                    disabled={editContentState !== 'ready' || savingDoc}
                    onChange={e => setDocContent(e.target.value)}
                    placeholder="Paste your text content here. The AI will read this to answer queries..."
                    className="crm-saas-input w-full px-3.5 py-3 min-h-[200px] resize-y font-inherit text-sm leading-relaxed" 
                  />
                </div>
              )}

              {!editingDoc && docType === 'url' && (
                <div>
                  <label className="block text-sm font-semibold mb-2 text-ink">Website URL</label>
                  <input 
                    type="url" 
                    value={docUrl} 
                    onChange={e => setDocUrl(e.target.value)}
                    placeholder="https://example.com/about-us"
                    className="crm-saas-input w-full px-3.5 py-2.5 text-sm" 
                  />
                  <p className="text-xs text-muted mt-2 mb-0 leading-snug">The system will automatically scrape text from this URL and index it for your AI assistant.</p>
                </div>
              )}

              {!editingDoc && docType === 'pdf' && (
                <div>
                  <label className="block text-sm font-semibold mb-2 text-ink">Upload PDF File</label>
                  <div className="relative">
                    <input 
                      type="file" 
                      accept=".pdf"
                      onChange={e => setDocFile(e.target.files[0])}
                      className="crm-saas-input w-full px-3.5 py-2.5 text-sm" 
                    />
                  </div>
                  <p className="text-xs text-muted mt-2 mb-0 leading-snug">Upload a PDF containing your company rules, catalog descriptions or pamphlets.</p>
                </div>
              )}
            </div>

            <div className="flex gap-3 justify-end mt-6 pt-5 border-t border-solid border-line">
              <button 
                type="button"
                onClick={() => { setIsModalOpen(false); resetForm(); }}
                disabled={savingDoc}
                className="crm-saas-btn-secondary px-4 py-2 text-sm cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button 
                type="button"
                onClick={handleSaveDocument}
                disabled={savingDoc || (Boolean(editingDoc) && editContentState !== 'ready')}
                className="btn-primary crm-saas-btn-primary px-5 py-2 flex items-center gap-2 text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {savingDoc ? <><Loader2 size={16} className="spin" /> Saving...</> : editingDoc ? 'Update Knowledge' : 'Save Knowledge'}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
      {bulkOpen && (
        <BulkKnowledgeDialog documents={selectedDocuments} branches={branchFilterOptions} tenantId={tenantId} company={userCompany}
          onCancel={closeBulk} onResult={finishBulk} />
      )}
    </div>
  );
}

