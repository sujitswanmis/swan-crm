import React, { useState, useEffect } from 'react';
import { BookOpen, Upload, FileText, Link as LinkIcon, Trash2, Edit3, Plus, Search, File, Database, Check, Loader2, Globe, Eye, Building2, ShieldAlert, PhoneCall, Tag, Package, Power } from 'lucide-react';
import { PremiumProgressLoader } from '../PremiumProgressLoader';
import { getTenantBranches } from '@/app/actions/tenantBranches';
import { getTenantProducts } from '@/app/actions/tenantProducts';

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

export default function AIKnowledgeBaseModule({ userCompany, tenantId, isMasterAdmin, userRole, userId }) {
  const [documents, setDocuments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [branches, setBranches] = useState([]);
  const [selectedBranch, setSelectedBranch] = useState('all');
  const [activeBranchFilter, setActiveBranchFilter] = useState('all');
  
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
  const [savingDoc, setSavingDoc] = useState(false);

  useEffect(() => {
    fetchDocuments();
  }, [tenantId, userCompany]);

  useEffect(() => {
    let active = true;
    async function loadBranchesAndProducts() {
      try {
        const [brRes, prodRes] = await Promise.all([
          getTenantBranches(userCompany || 'New Swan Group'),
          getTenantProducts(tenantId || userCompany || 'Default', 'ALL')
        ]);
        if (active && brRes && brRes.success && Array.isArray(brRes.branches)) {
          setBranches(brRes.branches);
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

  const fetchDocuments = async () => {
    setLoading(true);
    try {
      const q = new URLSearchParams();
      if (tenantId) q.set('tenantId', tenantId);
      if (userCompany) q.set('company', userCompany);
      const url = `/api/ai/knowledge${q.toString() ? `?${q.toString()}` : ''}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setDocuments(data.documents || []);
      }
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  };

  const handleSaveDocument = async () => {
    if (!docTitle) return alert('Please enter a title');
    
    if (docType === 'text' && !docContent) return alert('Please enter some text');
    if (docType === 'url' && !docUrl) return alert('Please enter a valid URL');
    if (docType === 'pdf' && !docFile) return alert('Please select a PDF file');
    
    setSavingDoc(true);
    try {
      let content = docContent;
      
      // Extract text from PDF in the browser
      if (docType === 'pdf') {
        try {
          content = await extractTextFromPdf(docFile);
          if (!content) {
            throw new Error("Extracted text is empty. PDF might be scanned/image-only.");
          }
        } catch (err) {
          console.warn("Client-side PDF extraction failed, will fallback to server-side parser:", err);
        }
      }

      if (viewingDoc && viewingDoc.id) {
        const patchRes = await fetch('/api/ai/knowledge', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: viewingDoc.id,
            title: docTitle,
            visibility: docVisibility,
            branch: selectedBranch,
            category: docCategory,
            productIds: docProductIds,
            allowedChannels: docAllowedChannels,
            externalVoiceApproved: docVisibility === 'public' ? docExternalVoiceApproved : false,
            isActive: docIsActive,
            content: content || docContent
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
        setSavingDoc(false);
        return;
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
    }
    setSavingDoc(false);
  };

  const handleDelete = async (id) => {
    if(!confirm("Are you sure you want to delete this document? The AI will no longer be able to use it.")) return;
    try {
      const res = await fetch(`/api/ai/knowledge?id=${id}`, { method: 'DELETE' });
      if (res.ok) {
        setDocuments(prev => prev.filter(d => d.id !== id));
      }
    } catch (e) {
      console.error(e);
    }
  };

  const fetchFullDocument = async (id) => {
    // Current GET returns only title, id, created_at. We need full content to edit.
    // However, if the API doesn't return content, we might need to fetch it from Supabase directly here for viewing.
    // For now, let's fetch directly from Supabase for View/Edit since we just need the text.
    return fetch(`/api/ai/knowledge/content?id=${id}`).then(res => res.json()); // Will create this endpoint next
  };

  const openViewModal = async (doc) => {
    setViewingDoc(doc);
    setIsViewModalOpen(true);
    // Fetch content if missing
    if (!doc.content) {
      const data = await fetchFullDocument(doc.id);
      setViewingDoc({ ...doc, content: data.content });
    }
  };

  const openEditModal = async (doc) => {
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
    
    if (!doc.content) {
      const data = await fetchFullDocument(doc.id);
      setDocContent(data.content || '');
      setViewingDoc({ ...doc, content: data.content });
    } else {
      setDocContent(doc.content);
      setViewingDoc(doc);
    }
  };

  const resetForm = () => {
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
    const matchesSearch = doc.title.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesType = activeFilterTab === 'all' || doc.type === activeFilterTab;
    const docBranchUpper = (doc.branch || 'ALL').toUpperCase();
    const filterBranchUpper = activeBranchFilter.toUpperCase();
    const matchesBranch = filterBranchUpper === 'ALL' || docBranchUpper === filterBranchUpper;
    const matchesChannel =
      channelFilter === 'all' ||
      (channelFilter === 'voice_approved'
        ? Boolean(doc.externalVoiceApproved && doc.visibility === 'public')
        : Array.isArray(doc.allowedChannels) && doc.allowedChannels.includes(channelFilter));
    return matchesSearch && matchesType && matchesBranch && matchesChannel;
  });

  return (
    <div className="p-4 sm:p-6 lg:p-8 w-full">
      <style>{`
        .kb-stat-card {
          background: var(--bg-surface);
          border: 1px solid var(--border-light);
          border-radius: 14px;
          padding: 1.25rem;
          display: flex;
          align-items: center;
          gap: 1rem;
          transition: all 0.25s ease;
          box-shadow: 0 1px 2px rgba(0, 0, 0, 0.02);
        }
        .kb-stat-card:hover {
          border-color: var(--accent-color);
          box-shadow: 0 4px 16px rgba(0, 0, 0, 0.04);
          transform: translateY(-2px);
        }
        .kb-stat-icon {
          padding: 0.65rem;
          border-radius: 10px;
          display: flex;
          align-items: center;
          justify-content: center;
        }
        .kb-card {
          background: var(--bg-surface);
          border: 1px solid var(--border-light);
          border-radius: 16px;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
          box-shadow: 0 1px 3px rgba(0,0,0,0.02), 0 1px 2px rgba(0,0,0,0.04);
        }
        .kb-card:hover {
          transform: translateY(-4px);
          box-shadow: 0 16px 32px rgba(0,0,0,0.08), 0 4px 12px rgba(0,0,0,0.04);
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
          background: rgba(37, 99, 235, 0.08);
          color: #2563eb;
        }
        .kb-icon-container.url {
          background: rgba(6, 182, 212, 0.08);
          color: #06b6d4;
        }
        .kb-icon-container.pdf {
          background: rgba(139, 92, 246, 0.08);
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
          background: rgba(37, 99, 235, 0.08);
          color: #2563eb;
        }
        .kb-badge.url {
          background: rgba(6, 182, 212, 0.08);
          color: #06b6d4;
        }
        .kb-badge.pdf {
          background: rgba(139, 92, 246, 0.08);
          color: #8b5cf6;
        }
        .kb-pulse-dot {
          width: 8px;
          height: 8px;
          background-color: #10b981;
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
          background-color: #10b981;
          animation: kb-pulse 2s infinite ease-in-out;
        }
        @keyframes kb-pulse {
          0% { transform: scale(1); opacity: 1; }
          100% { transform: scale(2.5); opacity: 0; }
        }
        .kb-filter-tab {
          background: none;
          border: none;
          padding: 0.5rem 1rem;
          border-radius: 6px;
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
          background: rgba(37, 99, 235, 0.05);
        }
        .kb-action-btn.edit:hover {
          color: #ffffff;
          background: #2563eb;
        }
        .kb-action-btn.delete {
          color: #ef4444;
          background: rgba(239, 68, 68, 0.05);
          padding: 0.45rem 0.65rem;
        }
        .kb-action-btn.delete:hover {
          color: #ffffff;
          background: #ef4444;
        }
        .kb-modal-overlay {
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          bottom: 0;
          background-color: rgba(15, 23, 42, 0.6);
          backdrop-filter: blur(6px);
          display: flex;
          align-items: center;
          justify-content: center;
          z-index: 1000;
          padding: 2rem;
          animation: kb-fadeIn 0.2s ease-out;
        }
        .kb-modal-content {
          background: var(--bg-surface);
          border: 1px solid var(--border-light);
          border-radius: 16px;
          box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04);
          padding: 2rem;
          width: 100%;
          animation: kb-slideUp 0.25s cubic-bezier(0.16, 1, 0.3, 1);
        }
        .kb-selector-card {
          border: 1.5px solid var(--border-light);
          border-radius: 12px;
          padding: 1rem;
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
          cursor: pointer;
          transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
          background: var(--bg-surface);
        }
        .kb-selector-card:hover {
          border-color: var(--accent-color);
          background: rgba(0, 0, 0, 0.01);
          transform: translateY(-2px);
        }
        .kb-selector-card.active {
          border-color: var(--accent-color);
          background: rgba(37, 99, 235, 0.03);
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
      `}</style>

      {/* Header Panel */}
      <div className="flex flex-wrap justify-between items-center gap-4 mb-8">
        <div className="min-w-0">
          <h1 className="m-0 flex items-center gap-3 text-2xl sm:text-3xl font-bold text-ink">
            <BookOpen size={30} style={{ color: 'var(--accent-color)' }} className="shrink-0" />
            <span>AI Knowledge Base (RAG)</span>
          </h1>
          <p className="mt-1.5 mb-0 text-muted text-sm sm:text-base">
            Upload documents, rules, and data that the Swan AI assistant should learn from.
          </p>
          {(userCompany || tenantId) && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-500/10 text-accent text-xs font-semibold mt-2 border border-blue-500/20">
              <Building2 size={13} className="shrink-0" />
              <span>Workspace: {userCompany || 'Default Workspace'}</span>
            </div>
          )}
        </div>
        
        <button 
          type="button"
          onClick={() => { resetForm(); setIsModalOpen(true); }}
          className="btn-primary flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold shadow-sm shrink-0 cursor-pointer"
        >
          <Plus size={18} /> <span>Add Knowledge</span>
        </button>
      </div>

      {/* Stats Dashboard */}
      {!loading && documents.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="kb-stat-card">
            <div className="kb-stat-icon bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <Database size={24} />
            </div>
            <div>
              <div className="text-2xl font-bold text-ink leading-tight tabular-nums">{totalCount}</div>
              <div className="text-xs text-muted">Total Documents</div>
            </div>
          </div>

          <div className="kb-stat-card">
            <div className="kb-stat-icon bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <FileText size={24} />
            </div>
            <div>
              <div className="text-2xl font-bold text-ink leading-tight tabular-nums">{textCount}</div>
              <div className="text-xs text-muted">Manual Text Blocks</div>
            </div>
          </div>

          <div className="kb-stat-card">
            <div className="kb-stat-icon bg-cyan-500/10 text-cyan-600 dark:text-cyan-400">
              <Globe size={24} />
            </div>
            <div>
              <div className="text-2xl font-bold text-ink leading-tight tabular-nums">{urlCount}</div>
              <div className="text-xs text-muted">Website Links</div>
            </div>
          </div>

          <div className="kb-stat-card">
            <div className="kb-stat-icon bg-violet-500/10 text-violet-600 dark:text-violet-400">
              <File size={24} />
            </div>
            <div>
              <div className="text-2xl font-bold text-ink leading-tight tabular-nums">{pdfCount}</div>
              <div className="text-xs text-muted">PDF Documents</div>
            </div>
          </div>
        </div>
      )}

      {/* Toolbar: Search and Filter */}
      {!loading && documents.length > 0 && (
        <div className="flex flex-wrap gap-4 justify-between items-center mb-8">
          <div className="flex items-center gap-3 flex-wrap w-full sm:w-auto">
            <div className="relative w-full sm:min-w-[260px] sm:max-w-[340px]">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted flex items-center pointer-events-none">
                <Search size={17} />
              </span>
              <input 
                type="text"
                placeholder="Search documents by title..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full py-2.5 pr-4 pl-10 rounded-xl text-sm border border-line bg-surface text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 transition"
              />
            </div>

            {branches.length > 0 && (
              <div className="flex items-center gap-1.5">
                <Building2 size={16} className="text-muted shrink-0" />
                <select
                  value={activeBranchFilter}
                  onChange={(e) => setActiveBranchFilter(e.target.value)}
                  className="px-3.5 py-2 rounded-xl border border-line bg-surface text-ink text-[13px] font-semibold outline-none focus:border-accent cursor-pointer"
                  title="Filter by Branch / Plant"
                >
                  <option value="all">All Branches ({documents.length})</option>
                  {branches.map(br => {
                    const bVal = br.legacy_code || br.custom_code || br.branch_code;
                    const bCount = documents.filter(d => (d.branch || '').toUpperCase() === (bVal || '').toUpperCase()).length;
                    const bLabel = br.legacy_code ? `${br.legacy_code} (${br.branch_code})` : br.branch_name;
                    return (
                      <option key={br.id || br.branch_code} value={bVal}>
                        {bLabel} ({bCount})
                      </option>
                    );
                  })}
                </select>
              </div>
            )}

            <select
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-line bg-surface text-ink text-[13px] font-semibold outline-none focus:border-accent cursor-pointer"
              title="Filter by Channel Permission"
            >
              <option value="all">All Channels</option>
              <option value="voice_approved">External Voice Approved ({documents.filter(d => d.externalVoiceApproved).length})</option>
              {CHANNEL_OPTIONS.map(ch => (
                <option key={ch.id} value={ch.id}>{ch.label}</option>
              ))}
            </select>
          </div>

          <div className="flex gap-1 bg-surface p-1 rounded-xl border border-line overflow-x-auto max-w-full">
            <button 
              onClick={() => setActiveFilterTab('all')}
              className={`kb-filter-tab ${activeFilterTab === 'all' ? 'active' : ''}`}
            >
              All
            </button>
            <button 
              onClick={() => setActiveFilterTab('text')}
              className={`kb-filter-tab ${activeFilterTab === 'text' ? 'active' : ''}`}
            >
              Manual Text
            </button>
            <button 
              onClick={() => setActiveFilterTab('url')}
              className={`kb-filter-tab ${activeFilterTab === 'url' ? 'active' : ''}`}
            >
              Links
            </button>
            <button 
              onClick={() => setActiveFilterTab('pdf')}
              className={`kb-filter-tab ${activeFilterTab === 'pdf' ? 'active' : ''}`}
            >
              PDFs
            </button>
          </div>
        </div>
      )}

      {/* Documents Grid / Main Section */}
      {loading ? (
        <PremiumProgressLoader message="Loading Knowledge Base" active={loading} />
      ) : documents.length === 0 ? (
        <div style={{ background: 'var(--bg-surface)', padding: '5rem 2rem', textAlign: 'center', borderRadius: '16px', border: '2px dashed var(--border-light)' }}>
          <div style={{ background: 'rgba(37, 99, 235, 0.05)', width: '80px', height: '80px', borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 1.5rem', color: 'var(--accent-color)' }}>
            <Database size={40} />
          </div>
          <h3 style={{ margin: '0 0 0.5rem 0', color: 'var(--text-primary)', fontSize: '1.4rem', fontWeight: 600 }}>Knowledge Base is Empty</h3>
          <p style={{ color: 'var(--text-secondary)', marginBottom: '2rem', maxWidth: '460px', margin: '0 auto 2rem', fontSize: '0.95rem', lineHeight: 1.5 }}>
            Add PDFs, manuals, text rules, or website URLs to train your AI assistant on your business data.
          </p>
          <button 
            onClick={() => { resetForm(); setIsModalOpen(true); }}
            className="btn-primary" 
            style={{ padding: '0.65rem 1.5rem', borderRadius: '8px', margin: '0 auto' }}
          >
            Add First Document
          </button>
        </div>
      ) : filteredDocuments.length === 0 ? (
        <div style={{ background: 'var(--bg-surface)', padding: '4rem 2rem', textAlign: 'center', borderRadius: '16px', border: '1px solid var(--border-light)' }}>
          <Search size={36} color="var(--text-secondary)" style={{ marginBottom: '1rem' }} />
          <h4 style={{ color: 'var(--text-primary)', margin: '0 0 0.25rem 0' }}>No results found</h4>
          <p style={{ color: 'var(--text-secondary)', margin: 0, fontSize: '0.9rem' }}>We couldn't find any documents matching your criteria.</p>
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1.5rem' }}>
          {filteredDocuments.map(doc => (
            <div key={doc.id} className="kb-card">
              <div style={{ padding: '1.25rem', display: 'flex', alignItems: 'flex-start', gap: '1rem' }}>
                <div className={`kb-icon-container ${doc.type}`}>
                  {doc.type === 'url' ? <Globe size={20} /> : doc.type === 'pdf' ? <File size={20} /> : <FileText size={20} />}
                </div>
                <div style={{ flex: 1, overflow: 'hidden' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem', marginBottom: '0.35rem' }}>
                    <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                      <span className={`kb-badge ${doc.type}`}>
                        {doc.type === 'url' ? 'Link' : doc.type === 'pdf' ? 'PDF' : 'Text'}
                      </span>
                      <span className={`kb-badge`} style={{ 
                        background: doc.visibility === 'public' ? 'rgba(16, 185, 129, 0.08)' : 'rgba(107, 114, 128, 0.08)',
                        color: doc.visibility === 'public' ? '#10b981' : '#6b7280'
                      }}>
                        {doc.visibility === 'public' ? 'Public' : 'Internal'}
                      </span>
                      <span className={`kb-badge`} style={{ 
                        background: (doc.branch && doc.branch.toLowerCase() !== 'all') ? 'rgba(37, 99, 235, 0.08)' : 'rgba(107, 114, 128, 0.08)',
                        color: (doc.branch && doc.branch.toLowerCase() !== 'all') ? '#2563eb' : 'var(--text-secondary)',
                        fontWeight: 600
                      }}>
                        {doc.branch && doc.branch.toLowerCase() !== 'all' ? `🏢 ${doc.branch}` : '🌐 All Units'}
                      </span>
                    </div>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      {new Date(doc.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>
                  </div>
                  <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 600, color: 'var(--text-primary)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={doc.title}>
                    {doc.title}
                  </h4>
                </div>
              </div>
              
              <div style={{ padding: '0 1.25rem 1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem', flex: 1 }}>
                <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', margin: 0, lineHeight: 1.45 }}>
                  {doc.type === 'url' 
                    ? "Scraped web page content. Useful for product info, company history, and online FAQs." 
                    : doc.type === 'pdf' 
                      ? "Extracted PDF text document. Ideal for manuals, catalogs, and extensive company brochures." 
                      : "Contains manual instructions & custom rules defined by admin."}
                </p>
                
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '0.18rem 0.5rem', borderRadius: '6px', background: 'rgba(99, 102, 241, 0.08)', color: '#4f46e5', textTransform: 'uppercase' }}>
                    {doc.category || 'general'}
                  </span>
                  {doc.externalVoiceApproved && doc.visibility === 'public' ? (
                    <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '0.18rem 0.5rem', borderRadius: '6px', background: 'rgba(16, 185, 129, 0.12)', color: '#047857', display: 'inline-flex', alignItems: 'center', gap: '0.25rem' }}>
                      <PhoneCall size={11} /> Voice Approved
                    </span>
                  ) : (
                    <span style={{ fontSize: '0.7rem', fontWeight: 600, padding: '0.18rem 0.5rem', borderRadius: '6px', background: 'rgba(100, 116, 139, 0.08)', color: '#64748b' }}>
                      Voice Blocked
                    </span>
                  )}
                  {(doc.allowedChannels || []).map((ch) => (
                    <span key={ch} style={{ fontSize: '0.68rem', padding: '0.14rem 0.42rem', borderRadius: '5px', border: '1px solid var(--border-light)', color: 'var(--text-secondary)' }}>
                      {CHANNEL_OPTIONS.find(o => o.id === ch)?.label || ch}
                    </span>
                  ))}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 'auto', paddingTop: '0.75rem', borderTop: '1px solid rgba(0,0,0,0.02)' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.8rem', color: doc.isActive !== false ? '#10b981' : '#ef4444', fontWeight: 500 }}>
                    <span className="kb-pulse-dot" style={{ backgroundColor: doc.isActive !== false ? '#10b981' : '#ef4444' }}></span>
                    {doc.isActive !== false ? `${doc.indexingStatus === 'pending' ? 'Pending Index' : 'Indexed & Active'}` : 'Inactive'}
                  </div>
                </div>
              </div>

              <div style={{ padding: '0.85rem 1.25rem', borderTop: '1px solid var(--border-light)', display: 'flex', justifyContent: 'flex-end', gap: '0.5rem', background: 'rgba(0,0,0,0.01)' }}>
                <button 
                  onClick={() => openViewModal(doc)}
                  className="kb-action-btn view"
                  title="View Content"
                >
                  <Eye size={14} /> View
                </button>
                <button 
                  onClick={() => openEditModal(doc)}
                  className="kb-action-btn edit"
                  title="Edit"
                >
                  <Edit3 size={14} /> Edit
                </button>
                <button 
                  onClick={() => handleDelete(doc.id)}
                  className="kb-action-btn delete"
                  title="Delete"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* View Modal */}
      {isViewModalOpen && viewingDoc && (
        <div className="kb-modal-overlay">
          <div className="kb-modal-content" style={{ maxWidth: '800px', maxHeight: '90vh', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <div className={`kb-icon-container ${viewingDoc.type}`} style={{ padding: '0.5rem' }}>
                  {viewingDoc.type === 'url' ? <Globe size={18} /> : viewingDoc.type === 'pdf' ? <File size={18} /> : <FileText size={18} />}
                </div>
                <h3 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 600, color: 'var(--text-primary)' }}>{viewingDoc.title}</h3>
              </div>
              <button onClick={() => setIsViewModalOpen(false)} style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>×</button>
            </div>
            
            <div style={{ overflowY: 'auto', flex: 1, padding: '1.25rem', background: 'var(--bg-primary)', borderRadius: '10px', border: '1px solid var(--border-light)', whiteSpace: 'pre-wrap', fontFamily: 'inherit', fontSize: '0.9rem', lineHeight: '1.55', color: 'var(--text-primary)' }}>
              {viewingDoc.content ? viewingDoc.content : <div style={{display: 'flex', alignItems: 'center', gap: '0.5rem', color: 'var(--text-secondary)'}}><Loader2 size={16} className="spin"/> Loading content...</div>}
            </div>

            <div style={{ marginTop: '1.5rem', display: 'flex', justifyContent: 'flex-end', gap: '1rem', paddingTop: '1.25rem', borderTop: '1px solid var(--border-light)' }}>
              <button 
                onClick={() => setIsViewModalOpen(false)} 
                style={{ padding: '0.5rem 1.25rem', background: 'transparent', border: '1px solid var(--border-light)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-primary)' }}
              >
                Close
              </button>
              <button 
                onClick={() => { setIsViewModalOpen(false); openEditModal(viewingDoc); }} 
                className="btn-primary" 
                style={{ padding: '0.5rem 1.5rem', borderRadius: '8px', fontSize: '0.9rem' }}
              >
                Edit Content
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add/Edit Modal */}
      {isModalOpen && (
        <div className="kb-modal-overlay">
          <div className="kb-modal-content" style={{ maxWidth: '600px', maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', pb: '1rem', borderBottom: '1px solid var(--border-light)' }}>
              <h3 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 600, color: 'var(--text-primary)' }}>
                {viewingDoc ? 'Edit Document' : 'Add Knowledge Document'}
              </h3>
              <button onClick={() => { setIsModalOpen(false); resetForm(); }} style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-secondary)' }}>×</button>
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Document Title</label>
                <input 
                  type="text" 
                  value={docTitle} 
                  onChange={e => setDocTitle(e.target.value)}
                  placeholder="e.g. Sales Script 2026, Company Policy"
                  style={{ width: '100%', padding: '0.65rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)', outline: 'none', fontSize: '0.9rem' }} 
                />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>
                  Target Company / Branch
                </label>
                <select 
                  value={selectedBranch} 
                  onChange={e => setSelectedBranch(e.target.value)}
                  style={{ width: '100%', padding: '0.65rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)', outline: 'none', fontSize: '0.9rem', background: 'var(--bg-surface)', color: 'var(--text-primary)', cursor: 'pointer' }}
                >
                  <option value="all">🌐 All Branches / Entire Group (Common Policy/Catalog)</option>
                  {branches.map(br => {
                    const branchCode = br.branch_code || br.id || '';
                    const customCode = br.legacy_code || br.custom_code || '';
                    const label = customCode 
                      ? `${customCode} (${branchCode}) - ${br.branch_name}`
                      : `${br.branch_name} (${branchCode})`;
                    const val = customCode || branchCode;
                    return (
                      <option key={br.id || branchCode} value={val}>
                        🏢 {label}
                      </option>
                    );
                  })}
                </select>
                <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginTop: '0.35rem', marginBottom: 0 }}>
                  Select whether this knowledge applies across all units (e.g. New Swan Group general) or specifically to a unit like NSMLR, NSTLP, etc.
                </p>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Document Visibility</label>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                  <div 
                    onClick={() => handleVisibilityChange('internal')}
                    className={`kb-selector-card ${docVisibility === 'internal' ? 'active' : ''}`}
                    style={{ padding: '0.75rem', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.5rem', justifyContent: 'center' }}
                  >
                    <Eye size={18} style={{ color: 'var(--text-secondary)' }} />
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>Internal</div>
                  </div>
                  <div 
                    onClick={() => handleVisibilityChange('public')}
                    className={`kb-selector-card ${docVisibility === 'public' ? 'active' : ''}`}
                    style={{ padding: '0.75rem', display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.5rem', justifyContent: 'center' }}
                  >
                    <Globe size={18} style={{ color: '#10b981' }} />
                    <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>Public</div>
                  </div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.4rem', color: 'var(--text-primary)' }}>
                    <Tag size={13} style={{ display: 'inline', marginRight: '0.3rem' }} /> Knowledge Category
                  </label>
                  <select
                    value={docCategory}
                    onChange={e => setDocCategory(e.target.value)}
                    style={{ width: '100%', padding: '0.6rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-light)', background: 'var(--bg-surface)', color: 'var(--text-primary)', fontSize: '0.85rem' }}
                  >
                    {CATEGORY_OPTIONS.map(cat => (
                      <option key={cat.id} value={cat.id}>{cat.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.4rem', color: 'var(--text-primary)' }}>
                    <Power size={13} style={{ display: 'inline', marginRight: '0.3rem' }} /> Retrieval Status
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.58rem 0.8rem', borderRadius: '8px', border: '1px solid var(--border-light)', cursor: 'pointer', fontSize: '0.85rem' }}>
                    <input type="checkbox" checked={docIsActive} onChange={e => setDocIsActive(e.target.checked)} />
                    <span>{docIsActive ? 'Active for Retrieval' : 'Disabled / Paused'}</span>
                  </label>
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.45rem', color: 'var(--text-primary)' }}>
                  Allowed AI Channels
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '0.5rem' }}>
                  {CHANNEL_OPTIONS.map(ch => {
                    const disabled = docVisibility !== 'public' && ch.id !== 'ai_assistant_chat';
                    const checked = docAllowedChannels.includes(ch.id);
                    return (
                      <label
                        key={ch.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.45rem',
                          padding: '0.5rem 0.65rem',
                          borderRadius: '8px',
                          border: `1px solid ${checked ? 'var(--accent-color)' : 'var(--border-light)'}`,
                          background: disabled ? 'rgba(148, 163, 184, 0.08)' : checked ? 'rgba(37, 99, 235, 0.06)' : 'var(--bg-surface)',
                          opacity: disabled ? 0.55 : 1,
                          cursor: disabled ? 'not-allowed' : 'pointer',
                          fontSize: '0.8rem',
                          fontWeight: 500
                        }}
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
                  <p style={{ fontSize: '0.74rem', color: '#b45309', marginTop: '0.35rem', marginBottom: 0 }}>
                    Internal documents are restricted to internal AI Assistant Chat only and cannot be exposed to external callers or public chatbots.
                  </p>
                )}
              </div>

              <div style={{ padding: '0.75rem 0.9rem', borderRadius: '10px', border: '1px solid var(--border-light)', background: docExternalVoiceApproved && docVisibility === 'public' ? 'rgba(16, 185, 129, 0.06)' : 'rgba(245, 158, 11, 0.06)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', cursor: docVisibility === 'public' ? 'pointer' : 'not-allowed', fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>
                  <input
                    type="checkbox"
                    checked={docVisibility === 'public' && docExternalVoiceApproved}
                    disabled={docVisibility !== 'public'}
                    onChange={e => setDocExternalVoiceApproved(e.target.checked)}
                  />
                  <ShieldAlert size={16} color={docExternalVoiceApproved && docVisibility === 'public' ? '#047857' : '#d97706'} />
                  <span>Explicitly Approve for External AI Voice Calls</span>
                </label>
                <p style={{ fontSize: '0.74rem', color: 'var(--text-secondary)', margin: '0.3rem 0 0 1.55rem' }}>
                  Required before AI Incoming Calls, AI Outgoing Calls, or AI Campaigns can speak answers from this document.
                </p>
              </div>

              {tenantProducts.length > 0 && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.4rem', color: 'var(--text-primary)' }}>
                    <Package size={13} style={{ display: 'inline', marginRight: '0.3rem' }} /> Linked Products (Optional — for Product-Specific Voice Agents)
                  </label>
                  <div style={{ maxHeight: '110px', overflowY: 'auto', border: '1px solid var(--border-light)', borderRadius: '8px', padding: '0.45rem', display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                    {tenantProducts.slice(0, 80).map(prod => {
                      const pid = String(prod.id);
                      const active = docProductIds.includes(pid);
                      return (
                        <button
                          key={pid}
                          type="button"
                          onClick={() => setDocProductIds(prev => prev.includes(pid) ? prev.filter(x => x !== pid) : [...prev, pid])}
                          style={{
                            fontSize: '0.74rem',
                            padding: '0.25rem 0.55rem',
                            borderRadius: '6px',
                            border: `1px solid ${active ? 'var(--accent-color)' : 'var(--border-light)'}`,
                            background: active ? 'rgba(37, 99, 235, 0.1)' : 'var(--bg-surface)',
                            color: active ? 'var(--accent-color)' : 'var(--text-secondary)',
                            cursor: 'pointer'
                          }}
                        >
                          {prod.name}{prod.sku ? ` (${prod.sku})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {!viewingDoc && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.75rem', color: 'var(--text-primary)' }}>Source Type</label>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem' }}>
                    <div 
                      onClick={() => setDocType('text')}
                      className={`kb-selector-card ${docType === 'text' ? 'active' : ''}`}
                    >
                      <FileText size={24} style={{ color: '#2563eb', marginBottom: '0.5rem' }} />
                      <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>Manual Text</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>Paste rules directly</div>
                    </div>
                    <div 
                      onClick={() => setDocType('url')}
                      className={`kb-selector-card ${docType === 'url' ? 'active' : ''}`}
                    >
                      <Globe size={24} style={{ color: '#06b6d4', marginBottom: '0.5rem' }} />
                      <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>Website URL</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>Scrape web content</div>
                    </div>
                    <div 
                      onClick={() => setDocType('pdf')}
                      className={`kb-selector-card ${docType === 'pdf' ? 'active' : ''}`}
                    >
                      <File size={24} style={{ color: '#8b5cf6', marginBottom: '0.5rem' }} />
                      <div style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-primary)' }}>PDF Upload</div>
                      <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '0.25rem' }}>Extract PDF content</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Notice when editing documents */}
              {viewingDoc && (
                <div style={{ padding: '0.75rem 1rem', background: 'var(--bg-primary)', border: '1px solid var(--border-light)', borderRadius: '8px', fontSize: '0.8rem', color: 'var(--text-secondary)', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Database size={16} />
                  <span>
                    Editing <strong>{docType.toUpperCase()}</strong> type document. Edit the title and actual text contents below.
                  </span>
                </div>
              )}

              {/* Type specific fields */}
              {(docType === 'text' || viewingDoc) && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Knowledge Text / Rules</label>
                  <textarea 
                    value={docContent} 
                    onChange={e => setDocContent(e.target.value)}
                    placeholder="Paste your text content here. The AI will read this to answer queries..."
                    style={{ width: '100%', padding: '0.75rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)', minHeight: '200px', resize: 'vertical', fontFamily: 'inherit', fontSize: '0.9rem', lineHeight: 1.5, outline: 'none' }} 
                  />
                </div>
              )}

              {!viewingDoc && docType === 'url' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Website URL</label>
                  <input 
                    type="url" 
                    value={docUrl} 
                    onChange={e => setDocUrl(e.target.value)}
                    placeholder="https://example.com/about-us"
                    style={{ width: '100%', padding: '0.65rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)', outline: 'none', fontSize: '0.9rem' }} 
                  />
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.5rem', lineHeight: 1.3 }}>The system will automatically scrape text from this URL and index it for your AI assistant.</p>
                </div>
              )}

              {!viewingDoc && docType === 'pdf' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.5rem', color: 'var(--text-primary)' }}>Upload PDF File</label>
                  <div style={{ position: 'relative' }}>
                    <input 
                      type="file" 
                      accept=".pdf"
                      onChange={e => setDocFile(e.target.files[0])}
                      style={{ width: '100%', padding: '0.65rem 1rem', borderRadius: '8px', border: '1px solid var(--border-light)', outline: 'none', fontSize: '0.9rem' }} 
                    />
                  </div>
                  <p style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: '0.5rem', lineHeight: 1.3 }}>Upload a PDF containing your company rules, catalog descriptions or pamphlets.</p>
                </div>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '2rem', paddingTop: '1.5rem', borderTop: '1px solid var(--border-light)' }}>
              <button 
                onClick={() => { setIsModalOpen(false); resetForm(); }}
                disabled={savingDoc}
                style={{ padding: '0.55rem 1.25rem', background: 'transparent', border: '1px solid var(--border-light)', borderRadius: '8px', cursor: 'pointer', fontSize: '0.9rem', color: 'var(--text-primary)' }}
              >
                Cancel
              </button>
              <button 
                onClick={handleSaveDocument}
                disabled={savingDoc}
                className="btn-primary"
                style={{ padding: '0.55rem 1.5rem', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem' }}
              >
                {savingDoc ? <><Loader2 size={16} className="spin"/> Saving...</> : viewingDoc ? 'Update Knowledge' : 'Save Knowledge'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

