'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, Calendar, Clock, AlertCircle, Sparkles, Tag, CheckSquare, FileText, Check, Search, User, Users, Mic, MicOff } from 'lucide-react';
import { getEmployeesMaster } from '@/app/actions/employee';
import { transliterateToHinglish } from './hinglishUtils';

const PRIORITY_OPTIONS = [
  { id: 'URGENT_IMPORTANT', label: '🔥 Urgent & Important (Do First)', activeClass: 'border-2 border-solid border-[var(--task-danger)] bg-[var(--task-danger-bg)] text-[var(--task-danger)] font-semibold' },
  { id: 'IMPORTANT_NOT_URGENT', label: '⭐ Important, Not Urgent (Schedule)', activeClass: 'border-2 border-solid border-[var(--task-info)] bg-[var(--task-info-bg)] text-[var(--task-info)] font-semibold' },
  { id: 'URGENT_NOT_IMPORTANT', label: '⚡ Urgent, Not Important (Delegate)', activeClass: 'border-2 border-solid border-[var(--task-warning)] bg-[var(--task-warning-bg)] text-[var(--task-warning)] font-semibold' },
  { id: 'LOW', label: '☕ Low Priority (Eliminate / Leisure)', activeClass: 'border-2 border-solid border-line-strong bg-raised text-ink font-semibold' }
];

const REQUEST_CHANNELS = [
  { id: 'VERBAL', label: '🗣️ Verbal (मौखिक)', desc: 'Face-to-face' },
  { id: 'PHONE', label: '📞 Phone Call', desc: 'Over phone' },
  { id: 'WHATSAPP', label: '💬 WhatsApp', desc: 'Message / Chat' },
  { id: 'MEETING', label: '🤝 Meeting', desc: 'In discussion' },
  { id: 'EMAIL', label: '📧 Email', desc: 'Over email' }
];

const TIME_SLOT_OPTIONS = [
  '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
  '12:00', '12:30', '13:00', '13:30', '14:00', '14:30',
  '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
  '18:00', '18:30', '19:00'
];

function formatDurationHuman(mins) {
  const m = parseInt(mins, 10) || 0;
  if (m <= 0) return '0 min';
  if (m < 60) return `${m} mins`;
  const hrs = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${hrs} hr ${rem} mins` : `${hrs} hr${hrs > 1 ? 's' : ''}`;
}

export default function QuickTaskModal({
  plannerView = false,
  isOpen,
  onClose,
  onSave,
  taskToEdit = null,
  initialDate = '',
  initialSlot = '',
  employeeName = '',
  employeeEmail = '',
  tenantId = '00000000-0000-0000-0000-000000000001',
  userCompany = ''
}) {
  // Task Mode: 'SELF' (मेरा अपना काम) vs 'INWARD' (किसी ने काम बताया)
  const [taskMode, setTaskMode] = useState(taskToEdit?.requested_by_name ? 'INWARD' : 'SELF');
  const [employeesList, setEmployeesList] = useState([]);
  const [requesterSearch, setRequesterSearch] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const dropdownRef = useRef(null);

  // Voice Typing State (Speech-to-Text)
  const [listeningField, setListeningField] = useState(null); // 'title' | 'description' | null
  const recognitionRef = useRef(null);
  const voiceBaseTextRef = useRef('');
  const [voiceLang, setVoiceLang] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('task_planner_voice_lang') || 'en-IN';
    }
    return 'en-IN';
  });

  const handleVoiceLangChange = (lang) => {
    setVoiceLang(lang);
    if (typeof window !== 'undefined') {
      localStorage.setItem('task_planner_voice_lang', lang);
    }
  };

  // Custom Duration State
  const [isCustomDuration, setIsCustomDuration] = useState(false);

  const [formData, setFormData] = useState({
    title: '',
    description: '',
    planned_date: '',
    time_slot_start: '',
    time_slot_end: '',
    estimated_minutes: 30,
    priority: 'IMPORTANT_NOT_URGENT',
    status: 'PLANNED',
    requested_by_name: '',
    requested_by_channel: 'VERBAL',
    notes: ''
  });

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // Voice typing handler (Web Speech API)
  const startVoiceTyping = (fieldName) => {
    const SpeechRecognition = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
    if (!SpeechRecognition) {
      setErrorMsg('Voice typing is not supported in this browser. Please use Google Chrome or Microsoft Edge.');
      return;
    }

    if (listeningField === fieldName && recognitionRef.current) {
      recognitionRef.current.stop();
      setListeningField(null);
      return;
    }

    try {
      if (recognitionRef.current) {
        recognitionRef.current.abort();
      }

      // Snapshot existing text so speech appends cleanly without repetition
      voiceBaseTextRef.current = formData[fieldName] || '';

      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = voiceLang || 'en-IN'; // en-IN for English/Hinglish (A-Z), hi-IN for Hindi (अ-क)

      recognition.onstart = () => {
        setListeningField(fieldName);
      };

      recognition.onresult = (event) => {
        let sessionTranscript = '';
        if (event.results) {
          for (let i = 0; i < event.results.length; ++i) {
            if (event.results[i]?.[0]?.transcript) {
              sessionTranscript += event.results[i][0].transcript;
            }
          }
        }
        if (sessionTranscript) {
          const base = (voiceBaseTextRef.current || '').trim();
          let cleanSpeech = sessionTranscript.trim();

          // In Hinglish / English mode, automatically convert any Devanagari Hindi words into clean Roman Hinglish (A-Z)
          if (voiceLang === 'en-IN' || voiceLang === 'en-US') {
            cleanSpeech = transliterateToHinglish(cleanSpeech);
          }

          const fullText = base ? `${base} ${cleanSpeech}` : cleanSpeech;
          setFormData(prev => ({ ...prev, [fieldName]: fullText }));
        }
      };

      recognition.onerror = (event) => {
        console.warn('Speech recognition error:', event.error);
        setListeningField(null);
      };

      recognition.onend = () => {
        setListeningField(null);
      };

      recognition.start();
    } catch (err) {
      console.error('Speech recognition start failed:', err);
      setListeningField(null);
    }
  };

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try { recognitionRef.current.abort(); } catch (e) {}
      }
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    const handleOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Load Company Employees Master
  useEffect(() => {
    let isCancelled = false;
    async function loadEmps() {
      try {
        const emps = await getEmployeesMaster(tenantId, userCompany);
        if (!isCancelled && Array.isArray(emps)) {
          setEmployeesList(emps.filter(e => e.is_approved !== false));
        }
      } catch (err) {
        console.warn('Could not load employees in QuickTaskModal:', err);
      }
    }
    if (isOpen) {
      loadEmps();
    }
    return () => { isCancelled = true; };
  }, [isOpen, tenantId, userCompany]);

  // Filtered employees for combobox
  const filteredEmployees = useMemo(() => {
    const q = (requesterSearch || '').trim().toLowerCase();
    if (!q) return employeesList.slice(0, 25);
    return employeesList.filter(e => {
      const name = (e.name || e.emp_name || '').toLowerCase();
      const email = (e.email || '').toLowerCase();
      const dept = (e.department || '').toLowerCase();
      return name.includes(q) || email.includes(q) || dept.includes(q);
    }).slice(0, 25);
  }, [employeesList, requesterSearch]);

  const handleModeChange = (mode) => {
    setTaskMode(mode);
    if (mode === 'SELF') {
      setFormData(prev => ({ ...prev, requested_by_name: '', requested_by_channel: 'VERBAL' }));
      setRequesterSearch('');
      setIsDropdownOpen(false);
    }
  };

  useEffect(() => {
    if (taskToEdit) {
      const hasRequester = Boolean(taskToEdit.requested_by_name?.trim());
      setTaskMode(hasRequester ? 'INWARD' : 'SELF');
      const dur = taskToEdit.estimated_minutes || 30;
      setIsCustomDuration(![15, 30, 45, 60, 90, 120].includes(dur));
      setFormData({
        title: taskToEdit.title || '',
        description: taskToEdit.description || '',
        planned_date: taskToEdit.planned_date || initialDate || '',
        time_slot_start: taskToEdit.time_slot_start || '',
        time_slot_end: taskToEdit.time_slot_end || '',
        estimated_minutes: dur,
        priority: taskToEdit.priority || 'IMPORTANT_NOT_URGENT',
        status: taskToEdit.status || 'PLANNED',
        requested_by_name: taskToEdit.requested_by_name || '',
        requested_by_channel: taskToEdit.requested_by_channel || 'VERBAL',
        notes: taskToEdit.notes || ''
      });
      setRequesterSearch(taskToEdit.requested_by_name || '');
    } else {
      setTaskMode('SELF');
      setIsCustomDuration(false);
      setFormData({
        title: '',
        description: '',
        planned_date: initialDate || new Date().toISOString().slice(0, 10),
        time_slot_start: initialSlot || '',
        time_slot_end: initialSlot ? getNextSlot(initialSlot) : '',
        estimated_minutes: 30,
        priority: 'IMPORTANT_NOT_URGENT',
        status: 'PLANNED',
        requested_by_name: '',
        requested_by_channel: 'VERBAL',
        notes: ''
      });
      setRequesterSearch('');
    }
    setErrorMsg('');
  }, [taskToEdit, initialDate, initialSlot, isOpen]);

  function getNextSlot(slot) {
    const idx = TIME_SLOT_OPTIONS.indexOf(slot);
    if (idx >= 0 && idx < TIME_SLOT_OPTIONS.length - 1) {
      return TIME_SLOT_OPTIONS[idx + 1];
    }
    return '';
  }

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.title.trim()) {
      setErrorMsg('Please enter a task title.');
      return;
    }
    if (!formData.planned_date) {
      setErrorMsg('Please select a planned date (IST).');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const parsedMin = parseInt(formData.estimated_minutes, 10);
      const safeDuration = isNaN(parsedMin) || parsedMin <= 0 ? 30 : parsedMin;

      const payload = {
        ...formData,
        estimated_minutes: safeDuration,
        requested_by_name: taskMode === 'INWARD' ? (formData.requested_by_name || '').trim() : null,
        requested_by_channel: taskMode === 'INWARD' ? (formData.requested_by_channel || 'VERBAL') : 'VERBAL',
        employee_name: employeeName,
        employee_email: employeeEmail
      };
      await onSave(payload, taskToEdit ? taskToEdit.id : null);
      onClose();
    } catch (err) {
      setErrorMsg(err.message || 'Failed to save task.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="crm-saas-modal-backdrop z-[9999] p-3 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div data-task-dialog={plannerView || undefined} className="crm-saas-modal w-full max-w-[560px] max-h-[90vh] overflow-y-auto flex flex-col">
        {/* Modal Header */}
        <div
          className="bg-[var(--task-accent-bg)] px-5 py-4 border-0 border-b border-solid border-line flex items-center justify-between gap-3 shrink-0"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="bg-[var(--task-action)] w-9 h-9 rounded-xl text-white flex items-center justify-center shrink-0 shadow-xs"
            >
              <Sparkles size={18} />
            </div>
            <div className="min-w-0">
              <h3 className="m-0 text-lg font-semibold text-ink truncate">
                {taskToEdit ? 'Edit Planned Task' : 'Schedule New Daily Task'}
              </h3>
              <p className="m-0 text-xs text-muted truncate">
                Time-blocked planning in Indian Standard Time (IST)
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="p-1.5 rounded-lg border-0 bg-transparent text-muted hover:text-ink hover:bg-surface/60 transition cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body / Form */}
        <form onSubmit={handleSubmit} className="p-4 sm:p-6 flex flex-col gap-5">
          {errorMsg && (
            <div
              className="bg-[var(--task-danger-bg)] text-[var(--task-danger)] border border-solid border-[var(--task-danger-border)] px-4 py-3 rounded-lg text-[13px] flex items-center gap-2"
            >
              <AlertCircle size={16} className="shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Top Segmented Mode Selector: Self vs Inward */}
          <div className="crm-saas-pill-track flex items-center w-full">
            <button
              type="button"
              onClick={() => handleModeChange('SELF')}
              className={`flex-1 py-2 px-3 rounded-lg border-0 text-[13px] flex items-center justify-center gap-1.5 cursor-pointer transition ${
                taskMode === 'SELF'
                  ? 'bg-surface text-ink font-bold shadow-xs'
                  : 'bg-transparent text-muted font-medium hover:text-ink'
              }`}
            >
              <span>मेरा अपना काम (Self Task)</span>
            </button>

            <button
              type="button"
              onClick={() => handleModeChange('INWARD')}
              className={`flex-1 py-2 px-3 rounded-lg border-0 text-[13px] flex items-center justify-center gap-1.5 cursor-pointer transition ${
                taskMode === 'INWARD'
                  ? 'bg-[var(--task-action)] text-white font-bold shadow-sm'
                  : 'bg-transparent text-muted font-medium hover:text-ink'
              }`}
            >
              <span>किसी ने काम बताया (Inward)</span>
            </button>
          </div>

          {/* Inward Requester & Channel Block (Shown only when 'किसी ने काम बताया' selected) */}
          {taskMode === 'INWARD' && (
            <div className="bg-canvas border border-solid border-[var(--task-accent-border)] rounded-xl px-4 py-3.5 flex flex-col gap-3">
              {/* Combobox Search Input */}
              <div ref={dropdownRef} className="relative">
                <div className="flex items-center justify-between mb-1.5 gap-2">
                  <label className="text-[13px] font-semibold text-ink">
                    👤 काम किसने बताया? (Search user or type custom) <span className="text-[var(--task-danger)]">*</span>
                  </label>
                  {requesterSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setRequesterSearch('');
                        setFormData(prev => ({ ...prev, requested_by_name: '' }));
                      }}
                      className="bg-transparent border-0 text-[var(--task-accent)] text-xs cursor-pointer font-medium hover:underline"
                    >
                      Clear
                    </button>
                  )}
                </div>

                <div className="relative">
                  <input
                    type="text"
                    value={requesterSearch}
                    onChange={(e) => {
                      setRequesterSearch(e.target.value);
                      setFormData(prev => ({ ...prev, requested_by_name: e.target.value }));
                      setIsDropdownOpen(true);
                    }}
                    onFocus={() => setIsDropdownOpen(true)}
                    placeholder="Search employee by name/dept, or type custom..."
                    className="crm-saas-input border border-solid border-[var(--task-accent-border)] w-full py-2.5 pr-9 pl-3.5 text-[13.5px] font-medium"
                  />
                  <div className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-muted">
                    <Search size={15} />
                  </div>
                </div>

                {/* Dropdown Menu */}
                {isDropdownOpen && (
                  <div className="absolute top-[calc(100%+4px)] left-0 right-0 bg-surface border border-solid border-line rounded-xl shadow-lg max-h-[220px] overflow-y-auto z-[100] p-1">
                    {/* Top Item: Use Custom Typed Name */}
                    {requesterSearch.trim() && (
                      <div
                        onClick={() => {
                          setFormData(prev => ({ ...prev, requested_by_name: requesterSearch.trim() }));
                          setIsDropdownOpen(false);
                        }}
                        className="px-3 py-2 rounded-lg bg-[var(--task-accent-bg)] text-[var(--task-accent)] text-[13px] font-semibold cursor-pointer mb-1 flex items-center gap-2 hover:opacity-90 transition"
                      >
                        <span>✍️</span>
                        <span>Use custom: <strong>"{requesterSearch.trim()}"</strong></span>
                      </div>
                    )}

                    {/* Filtered Employees List */}
                    {filteredEmployees.length > 0 ? (
                      filteredEmployees.map(emp => {
                        const displayName = emp.name || emp.emp_name || emp.email;
                        const dept = emp.department || emp.role || 'Staff';
                        return (
                          <div
                            key={emp.id || emp.email}
                            onClick={() => {
                              const fullName = dept ? `${displayName} (${dept})` : displayName;
                              setRequesterSearch(fullName);
                              setFormData(prev => ({ ...prev, requested_by_name: fullName }));
                              setIsDropdownOpen(false);
                            }}
                            className="px-3 py-2 rounded-lg cursor-pointer flex items-center justify-between gap-2 text-[13px] bg-transparent hover:bg-raised transition"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-[26px] h-[26px] rounded-full bg-[var(--task-accent-bg)] text-[var(--task-accent)] flex items-center justify-center text-xs font-bold shrink-0">
                                {displayName.charAt(0).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <div className="font-semibold text-ink truncate">{displayName}</div>
                                <div className="text-[11px] text-muted truncate">{emp.email}</div>
                              </div>
                            </div>
                            <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-raised text-muted font-medium shrink-0">
                              {dept}
                            </span>
                          </div>
                        );
                      })
                    ) : (
                      !requesterSearch.trim() && (
                        <div className="p-3 text-center text-muted text-xs">
                          Start typing to search users...
                        </div>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Permanently Visible Request Channel Pills */}
              <div>
                <label className="block text-xs font-semibold text-muted mb-1.5">
                  माध्यम (Request Channel):
                </label>
                <div className="flex gap-1.5 flex-wrap">
                  {REQUEST_CHANNELS.map(ch => {
                    const isSelected = formData.requested_by_channel === ch.id;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, requested_by_channel: ch.id }))}
                        className={`px-2.5 py-1.5 rounded-lg border border-solid text-xs cursor-pointer flex items-center gap-1 transition ${
                          isSelected
                            ? 'border-[var(--task-accent-border)] bg-[var(--task-info-bg)] text-[var(--task-accent)] font-semibold'
                            : 'border-line bg-surface text-muted font-medium hover:text-ink'
                        }`}
                      >
                        <span>{ch.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Voice Typing Language Quick Bar */}
          <div className="flex items-center justify-between bg-raised border border-solid border-line rounded-xl px-3 py-2 gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted">
              <span>🎙️ Voice Language:</span>
            </div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => handleVoiceLangChange('en-IN')}
                className={`px-2.5 py-1 rounded-lg border border-solid text-xs cursor-pointer transition ${
                  voiceLang === 'en-IN'
                    ? 'border-[var(--task-accent)] bg-[var(--task-accent-bg)] text-[var(--task-accent)] font-bold'
                    : 'border-line bg-surface text-muted font-medium hover:text-ink'
                }`}
                title="Speak English or Hinglish -> Writes in clean English Alphabet (A-Z)"
              >
                🔤 Hinglish / English (A-Z)
              </button>

              <button
                type="button"
                onClick={() => handleVoiceLangChange('hi-IN')}
                className={`px-2.5 py-1 rounded-lg border border-solid text-xs cursor-pointer transition ${
                  voiceLang === 'hi-IN'
                    ? 'border-[var(--task-accent)] bg-[var(--task-accent-bg)] text-[var(--task-accent)] font-bold'
                    : 'border-line bg-surface text-muted font-medium hover:text-ink'
                }`}
                title="Speak in Hindi -> Writes in Devanagari Hindi (अ-क)"
              >
                🇮🇳 हिन्दी (अ-क)
              </button>

              <button
                type="button"
                onClick={() => handleVoiceLangChange('en-US')}
                className={`px-2.5 py-1 rounded-lg border border-solid text-xs cursor-pointer transition ${
                  voiceLang === 'en-US'
                    ? 'border-[var(--task-accent)] bg-[var(--task-accent-bg)] text-[var(--task-accent)] font-bold'
                    : 'border-line bg-surface text-muted font-medium hover:text-ink'
                }`}
                title="Speak in English US -> Pure US English"
              >
                🇺🇸 English (US)
              </button>
            </div>
          </div>

          {/* Title */}
          <div>
            <div className="flex items-center justify-between mb-1.5 gap-2">
              <label className="text-[13.5px] font-semibold text-ink">
                Task Title <span className="text-[var(--task-danger)]">*</span>
              </label>
              <button
                type="button"
                onClick={() => startVoiceTyping('title')}
                className={`rounded-lg px-2.5 py-1 border border-solid text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition ${
                  listeningField === 'title'
                    ? 'bg-[var(--task-danger-bg)] border-[var(--task-danger)] text-[var(--task-danger)]'
                    : 'bg-raised border-line text-muted hover:text-ink'
                }`}
                title={voiceLang === 'hi-IN' ? "माइक से बोलकर लिखें (हिन्दी Devanagari)" : "Speak to Type (English / Hinglish)"}
              >
                <span>{listeningField === 'title' ? '🔴' : '🎙️'}</span>
                <span>{listeningField === 'title' ? 'Listening...' : (voiceLang === 'hi-IN' ? 'बोलकर लिखें (हिन्दी)' : 'Speak to Type')}</span>
              </button>
            </div>
            <input
              type="text"
              required
              placeholder="e.g. Daily MIS Report / Client Pricing Review / Call Customer"
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              className={`crm-saas-input border border-solid w-full px-3.5 py-2.5 text-sm ${
                listeningField === 'title' ? 'border-[var(--task-danger)]' : ''
              }`}
            />
          </div>

          {/* Description */}
          <div>
            <div className="flex items-center justify-between mb-1.5 gap-2">
              <label className="text-[13.5px] font-semibold text-ink">
                Description / Action Steps
              </label>
              <button
                type="button"
                onClick={() => startVoiceTyping('description')}
                className={`rounded-lg px-2.5 py-1 border border-solid text-xs font-semibold cursor-pointer flex items-center gap-1.5 transition ${
                  listeningField === 'description'
                    ? 'bg-[var(--task-danger-bg)] border-[var(--task-danger)] text-[var(--task-danger)]'
                    : 'bg-raised border-line text-muted hover:text-ink'
                }`}
                title={voiceLang === 'hi-IN' ? "माइक से बोलकर लिखें (हिन्दी Devanagari)" : "Speak to Type (English / Hinglish)"}
              >
                <span>{listeningField === 'description' ? '🔴' : '🎙️'}</span>
                <span>{listeningField === 'description' ? 'Listening...' : (voiceLang === 'hi-IN' ? 'बोलकर लिखें (हिन्दी)' : 'Speak to Type')}</span>
              </button>
            </div>
            <textarea
              rows={2}
              placeholder="Key notes, links, or deliverables expected..."
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className={`crm-saas-input border border-solid w-full px-3.5 py-2.5 text-[13.5px] resize-y ${
                listeningField === 'description' ? 'border-[var(--task-danger)]' : ''
              }`}
            />
          </div>

          {/* Date & Time Slot Grid */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
            {/* Planned Date */}
            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Planned Date (IST) <span className="text-[var(--task-danger)]">*</span>
              </label>
              <div className="relative">
                <input
                  type="date"
                  required
                  value={formData.planned_date}
                  onChange={(e) => setFormData({ ...formData, planned_date: e.target.value })}
                  className="crm-saas-input border border-solid w-full px-3 py-2.5 text-[13.5px] tabular-nums"
                />
              </div>
            </div>

            {/* Time Slot Start */}
            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                Start Slot
              </label>
              <select
                value={formData.time_slot_start}
                onChange={(e) => {
                  const start = e.target.value;
                  setFormData({
                    ...formData,
                    time_slot_start: start,
                    time_slot_end: start ? getNextSlot(start) : ''
                  });
                }}
                className="crm-saas-input border border-solid w-full px-3 py-2.5 text-[13.5px] tabular-nums cursor-pointer"
              >
                <option value="">Anytime (No Time-Block)</option>
                {TIME_SLOT_OPTIONS.map((slot) => (
                  <option key={slot} value={slot}>{slot}</option>
                ))}
              </select>
            </div>

            {/* Time Slot End */}
            <div>
              <label className="block text-[13.5px] font-semibold text-ink mb-1.5">
                End Slot
              </label>
              <select
                value={formData.time_slot_end}
                onChange={(e) => setFormData({ ...formData, time_slot_end: e.target.value })}
                disabled={!formData.time_slot_start}
                className="crm-saas-input border border-solid w-full px-3 py-2.5 text-[13.5px] tabular-nums cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <option value="">Auto / Flexible</option>
                {TIME_SLOT_OPTIONS.map((slot) => (
                  <option key={slot} value={slot}>{slot}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Priority (Eisenhower Quadrants) */}
          <div>
            <label className="block text-[13.5px] font-semibold text-ink mb-2">
              Priority &amp; Eisenhower Quadrant
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {PRIORITY_OPTIONS.map((opt) => {
                const isSelected = formData.priority === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFormData({ ...formData, priority: opt.id })}
                    className={`text-left px-3 py-2.5 rounded-xl text-xs cursor-pointer flex items-center justify-between gap-2 transition ${
                      isSelected
                        ? opt.activeClass
                        : 'border border-solid border-line bg-surface text-ink font-normal hover:border-line-strong'
                    }`}
                  >
                    <span>{opt.label}</span>
                    {isSelected && <Check size={14} className="shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Estimated Duration */}
          <div>
            <div className="flex items-center justify-between mb-1.5 gap-2">
              <label className="text-[13.5px] font-semibold text-ink">
                Est. Duration (Minutes)
              </label>
              {isCustomDuration && (
                <span className="text-xs font-semibold text-[var(--task-accent)] tabular-nums">
                  ⏱️ {formatDurationHuman(formData.estimated_minutes)}
                </span>
              )}
            </div>
            <select
              value={isCustomDuration ? 'custom' : formData.estimated_minutes}
              onChange={(e) => {
                const val = e.target.value;
                if (val === 'custom') {
                  setIsCustomDuration(true);
                  if ([15, 30, 45, 60, 90, 120].includes(formData.estimated_minutes)) {
                    // keep current or default
                  }
                } else {
                  setIsCustomDuration(false);
                  setFormData({ ...formData, estimated_minutes: parseInt(val, 10) });
                }
              }}
              className="crm-saas-input border border-solid w-full px-3.5 py-2.5 text-[13.5px] cursor-pointer"
            >
              <option value={15}>15 mins (Quick task)</option>
              <option value={30}>30 mins (Standard)</option>
              <option value={45}>45 mins</option>
              <option value={60}>60 mins (1 hour)</option>
              <option value={90}>90 mins (1.5 hours)</option>
              <option value={120}>120 mins (2 hours)</option>
              <option value="custom">✍️ Custom Minutes (मनचाहा समय)...</option>
            </select>

            {/* Custom Minutes Input */}
            {isCustomDuration && (
              <div className="mt-2 px-3.5 py-2.5 bg-canvas border border-dashed border-[var(--task-accent-border)] rounded-xl flex items-center gap-3 flex-wrap">
                <span className="text-xs font-semibold text-muted">
                  Enter Minutes:
                </span>
                <input
                  type="number"
                  min="1"
                  max="1440"
                  step="5"
                  value={formData.estimated_minutes || ''}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setFormData({ ...formData, estimated_minutes: isNaN(parsed) ? '' : parsed });
                  }}
                  placeholder="e.g. 20, 75, 180"
                  className="crm-saas-input border border-solid w-[110px] px-2.5 py-1.5 text-[13.5px] font-bold tabular-nums"
                />
                <span className="text-xs text-muted">minutes</span>
                <div className="ml-auto text-[13px] font-bold text-[var(--task-accent)] tabular-nums">
                  ➔ {formatDurationHuman(formData.estimated_minutes)}
                </div>
              </div>
            )}
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-0 border-t border-solid border-line mt-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="crm-saas-btn-secondary border border-solid px-5 py-2 text-sm cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-6 py-2 rounded-xl border-0 bg-[var(--task-action)] text-white font-semibold text-sm cursor-pointer shadow-sm inline-flex items-center gap-2 hover:opacity-95 transition disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {saving ? 'Saving...' : (taskToEdit ? 'Update Task' : 'Add to Plan')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
