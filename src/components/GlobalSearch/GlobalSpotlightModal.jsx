'use client';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { 
  Search, X, FileText, Users, Bot, PhoneCall, Settings, LayoutDashboard, 
  Database, Briefcase, UserPlus, ShoppingCart, Boxes, MessageSquare, 
  CornerDownLeft, Shield, Sparkles, Building2, MapPin, 
  Palette, Phone, User, Tag, BookUser
} from 'lucide-react';
import { createClient } from '@/utils/supabase/client';

export default function GlobalSpotlightModal({
  isOpen,
  onClose,
  leads = [],
  teamMembers = [],
  userRole = '',
  moduleAccess = {},
  onNavigate,
  onAction
}) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [remoteLeads, setRemoteLeads] = useState([]);
  const [isSearchingRemote, setIsSearchingRemote] = useState(false);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const isAdmin = userRole === 'admin' || userRole === 'Admin';

  // Auto-focus input when opened
  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setRemoteLeads([]);
      setSelectedIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
      }, 50);
    }
  }, [isOpen]);

  // Live real-time database search across 50,000+ leads in Supabase
  useEffect(() => {
    const q = query.trim();
    if (!q || q.length < 2 || (!isAdmin && !moduleAccess?.leads?.view)) {
      setRemoteLeads([]);
      setIsSearchingRemote(false);
      return;
    }

    let isMounted = true;
    const timer = setTimeout(async () => {
      try {
        setIsSearchingRemote(true);
        const supabase = createClient();
        const cleanDigits = q.replace(/[^0-9]/g, '');

        const orConditions = [
          `name.ilike.%${q}%`,
          `company.ilike.%${q}%`,
          `lead_ref_id.ilike.%${q}%`,
          `phone.ilike.%${q}%`,
          `business_contact_1.ilike.%${q}%`,
          `business_contact_2.ilike.%${q}%`,
          `cp1_name.ilike.%${q}%`,
          `cp1_mobile_2.ilike.%${q}%`,
          `cp2_name.ilike.%${q}%`,
          `cp2_mobile_1.ilike.%${q}%`,
          `cp3_name.ilike.%${q}%`,
          `cp3_mobile_1.ilike.%${q}%`,
          `city_name.ilike.%${q}%`,
          `district_name.ilike.%${q}%`
        ];

        if (cleanDigits.length >= 4 && cleanDigits !== q) {
          orConditions.push(
            `phone.ilike.%${cleanDigits}%`,
            `business_contact_1.ilike.%${cleanDigits}%`,
            `business_contact_2.ilike.%${cleanDigits}%`,
            `cp1_mobile_2.ilike.%${cleanDigits}%`,
            `cp2_mobile_1.ilike.%${cleanDigits}%`
          );
        }

        const { data, error } = await supabase
          .from('leads')
          .select('id, lead_ref_id, name, company, phone, business_contact_1, business_contact_2, cp1_name, cp1_mobile_2, cp2_name, cp2_mobile_1, city_name, district_name, status')
          .or(orConditions.join(','))
          .limit(15);

        if (isMounted && data) {
          setRemoteLeads(data);
        }
      } catch (err) {
        console.error('Error searching remote leads:', err);
      } finally {
        if (isMounted) setIsSearchingRemote(false);
      }
    }, 120);

    return () => {
      isMounted = false;
      clearTimeout(timer);
    };
  }, [query, isAdmin, moduleAccess]);

  // Define All Available Modules with their permission checks
  const allModules = useMemo(() => {
    const modules = [
      { id: 'dashboard', name: 'Analytics Dashboard', category: 'General', icon: LayoutDashboard, keywords: ['stats', 'analytics', 'overview', 'summary', 'charts'] },
      { id: 'ai', name: 'AI Chatbot Assistant', category: 'General', icon: Bot, keywords: ['ai', 'chat', 'gpt', 'bot', 'assistant', 'ask'] },
      { id: 'callcenter', name: 'Telecalling Softphone (WebRTC)', category: 'General', icon: PhoneCall, keywords: ['calling', 'dialer', 'phone', 'microsip', 'calls'] },
      { id: 'call_contacts', name: 'Contact List', category: 'General', icon: BookUser, keywords: ['contact list', 'call contacts', 'phonebook', 'directory', 'shared groups', 'assigned parties'] },
      { id: 'leads', name: 'Leads Database (All Leads)', category: 'Sales Pipeline', icon: Database, keywords: ['leads', 'customers', 'contacts', 'pipeline', 'sales'] },
      { id: 'orders', name: 'Order Management', category: 'Sales Pipeline', icon: ShoppingCart, keywords: ['orders', 'billing', 'sales orders'] },
      { id: 'mrp', name: 'MRP System', category: 'Production & MRP', icon: Boxes, keywords: ['mrp', 'manufacturing', 'material', 'production'] },
      { id: 'mrp_against', name: 'MRP Against', category: 'Production & MRP', icon: Boxes, keywords: ['mrp against', 'bom'] },
      { id: 'party', name: 'Fully Managed Party Master', category: 'Masters', icon: Building2, keywords: ['parties', 'dealers', 'vendors', 'distributors'] },
      { id: 'location_territory', name: 'Universal Location & Territory Master', category: 'Masters', icon: MapPin, keywords: ['states', 'cities', 'territory', 'zones'] },
      { id: 'recruiter', name: 'Recruiter System & Stages', category: 'HR & Recruitment', icon: Briefcase, keywords: ['recruitment', 'hr', 'jobs', 'hiring', 'candidates', 'recruiter system'] },
      { id: 'joining', name: 'Joining Process', category: 'HR & Recruitment', icon: UserPlus, keywords: ['onboarding', 'joining', 'new employee'] },
      { id: 'registration', name: 'Client Registration', category: 'Clients', icon: FileText, keywords: ['client registration', 'form'] },
      { id: 'report', name: 'Client Registered Report', category: 'Clients', icon: FileText, keywords: ['client report', 'export'] },
      { id: 'team', name: 'Team Management & Permissions', category: 'System Administration', icon: Users, keywords: ['team', 'users', 'roles', 'permissions', 'staff', 'employees'] },
      { id: 'public_users', name: 'Public Candidate Applicants', category: 'HR & Recruitment', icon: Users, keywords: ['applicants', 'resumes', 'job applications'] },
      { id: 'aiadmin', name: 'AI Admin Configuration', category: 'System Administration', icon: Bot, keywords: ['ai config', 'prompts', 'openai', 'models'] },
      { id: 'aiknowledgebase', name: 'AI Knowledge Base Documents', category: 'System Administration', icon: FileText, keywords: ['kb', 'knowledge', 'documents', 'training'] },
      { id: 'calladmin', name: 'Call Admin & Recordings', category: 'System Administration', icon: Phone, keywords: ['call logs', 'recordings', 'plivo', 'sip'] },
      { id: 'aicallcenter', name: 'AI Call Center Agents', category: 'System Administration', icon: Sparkles, keywords: ['ai voice', 'campaigns', 'voice bot'] },
      { id: 'whatsapp_official', name: 'WhatsApp Official (Meta API)', category: 'Messaging Gateway', icon: MessageSquare, keywords: ['whatsapp', 'meta', 'templates', 'waba'] },
      { id: 'whatsapp_unofficial', name: 'WhatsApp Unofficial Gateway', category: 'Messaging Gateway', icon: MessageSquare, keywords: ['wa session', 'instance', 'qr code'] },
      { id: 'sms_config', name: 'SMS Gateway Config (Fast2SMS / DLT)', category: 'Messaging Gateway', icon: MessageSquare, keywords: ['sms', 'dlt', 'fast2sms', 'otp'] },
      { id: 'rcs_config', name: 'RCS Messaging Config', category: 'Messaging Gateway', icon: MessageSquare, keywords: ['rcs', 'rich communication'] },
      { id: 'email_config', name: 'Email Gateway (SMTP Config)', category: 'Messaging Gateway', icon: FileText, keywords: ['smtp', 'mail', 'email template'] },
      { id: 'admin_message_config', name: 'Admin Message & OTP Hub', category: 'System Administration', icon: Shield, keywords: ['admin messages', 'otp settings', 'gateway test'] },
      { id: 'settings', name: 'Enterprise Settings', category: 'System Administration', icon: Settings, keywords: ['settings', 'config', 'company', 'brand'] }
    ];

    // Filter modules according to user permissions
    return modules.filter(mod => {
      if (isAdmin) return true;
      if (['dashboard', 'ai', 'callcenter'].includes(mod.id)) return true;
      return !!moduleAccess[mod.id]?.view;
    });
  }, [isAdmin, moduleAccess]);

  // Lead Stages with permissions
  const leadStages = useMemo(() => {
    const stages = [
      '01 - New Stage',
      '02 - Contact Stage',
      '03 - Qualification Stage',
      '04 - Follow Up Stage',
      '05 - Sales Process Stage',
      '06 - Conversion Stage',
      '07 - Final Stage'
    ];

    const leadsAccess = moduleAccess?.leads || {};
    const isManager = leadsAccess.is_manager;
    const assignedSteps = leadsAccess.assigned_steps || [];

    return stages.filter(stage => {
      if (isAdmin || isManager) return true;
      return assignedSteps.includes(stage);
    });
  }, [isAdmin, moduleAccess]);

  // Recruiter Stages with permissions
  const recruiterStages = useMemo(() => {
    const stages = [
      { id: 'dashboard', label: '📊 Recruiter Dashboard' },
      { id: 'all_stages', label: '🔍 Recruiter All Stages' },
      { id: 'S00', label: 'S00 - Requirements Received' },
      { id: 'S01', label: 'S01 - JDs Prepared & Posted' },
      { id: 'S02', label: 'S02 - Resume Filtered' },
      { id: 'S03', label: 'S03 - Interview Executed' },
      { id: 'S04', label: 'S04 - Test Result Updated' },
      { id: 'S05', label: 'S05 - ED Approval Pending' },
      { id: 'S06', label: 'S06 - Salary Negotiating' },
      { id: 'S07', label: 'S07 - Shortlisted' },
      { id: 'S08', label: 'S08 - LOI Released' },
      { id: 'S09', label: 'S09 - Joined' }
    ];

    const recAccess = moduleAccess?.recruiter || {};
    const isFullAccess = isAdmin || recAccess.is_manager || recAccess.is_full_access;
    const assignedSteps = recAccess.assigned_steps || [];

    return stages.filter(st => {
      if (isFullAccess) return true;
      return assignedSteps.includes(st.id);
    });
  }, [isAdmin, moduleAccess]);

  // Calculate Intelligent Search Results
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    const results = [];

    // 1. Pages & Modules Search
    allModules.forEach(mod => {
      const matchName = mod.name.toLowerCase().includes(q);
      const matchCategory = mod.category.toLowerCase().includes(q);
      const matchKeywords = mod.keywords?.some(k => k.toLowerCase().includes(q));
      
      if (!q || matchName || matchCategory || matchKeywords) {
        results.push({
          type: 'module',
          category: 'Pages & Modules',
          title: mod.name,
          subtitle: mod.category,
          icon: mod.icon,
          action: () => {
            onNavigate(mod.id, null);
            onClose();
          }
        });
      }
    });

    // 2. Lead Stages Search
    if (isAdmin || moduleAccess?.leads?.view) {
      leadStages.forEach(stage => {
        if (!q || stage.toLowerCase().includes(q) || 'lead stage'.includes(q) || 'leads'.includes(q)) {
          results.push({
            type: 'lead_stage',
            category: 'Lead Stages',
            title: `Lead Data: ${stage}`,
            subtitle: 'Jump to specific sales stage filter',
            icon: Tag,
            badge: stage.slice(0, 2),
            action: () => {
              onNavigate('leads', stage);
              onClose();
            }
          });
        }
      });
    }

    // 3. Recruiter Stages Search
    if (isAdmin || moduleAccess?.recruiter?.view) {
      recruiterStages.forEach(st => {
        if (!q || st.label.toLowerCase().includes(q) || 'recruiter candidate hr'.includes(q)) {
          results.push({
            type: 'recruiter_stage',
            category: 'Recruiter Stages',
            title: st.label,
            subtitle: 'HR recruitment pipeline stage',
            icon: Briefcase,
            badge: st.id,
            action: () => {
              onNavigate('recruiter', st.id);
              onClose();
            }
          });
        }
      });
    }

    // 4. Quick Actions
    const quickActions = [
      {
        title: 'Toggle CRM Softphone (WebRTC)',
        subtitle: 'Show / Hide floating softphone widget',
        icon: PhoneCall,
        keywords: ['call', 'phone', 'dialer', 'softphone', 'microsip'],
        action: () => {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('toggle-softphone'));
          }
          onClose();
        }
      },
      {
        title: 'Switch Color Theme',
        subtitle: 'Toggle theme or palette menu',
        icon: Palette,
        keywords: ['theme', 'dark', 'light', 'midnight', 'sunset', 'emerald', 'color'],
        action: () => {
          onAction?.('theme');
          onClose();
        }
      },
      {
        title: 'Upload / Change Profile Photo',
        subtitle: 'Update your avatar picture in profile',
        icon: User,
        keywords: ['profile', 'avatar', 'photo', 'picture', 'upload', 'image'],
        action: () => {
          onAction?.('profile');
          onClose();
        }
      },
      {
        title: 'Sign Out / Logout',
        subtitle: 'End your current workplace session',
        icon: Shield,
        keywords: ['logout', 'signout', 'exit', 'leave'],
        action: () => {
          onAction?.('logout');
          onClose();
        }
      }
    ];

    quickActions.forEach(act => {
      if (!q || act.title.toLowerCase().includes(q) || act.keywords.some(k => k.includes(q))) {
        results.push({
          type: 'action',
          category: 'Quick Actions',
          title: act.title,
          subtitle: act.subtitle,
          icon: act.icon,
          action: act.action
        });
      }
    });

    // 5. Leads & Contacts Search (Database + Memory, all fields covered)
    if (q && (isAdmin || moduleAccess?.leads?.view)) {
      const combinedMap = new Map();
      const cleanDigits = q.replace(/[^0-9]/g, '');

      // Normalize memory leads
      leads.forEach(lead => {
        const name = (lead.name || lead.business_name || lead['Business Name'] || lead.cp1_name || lead.cp_name_in_aio || lead['CP Name in AIO'] || '').toLowerCase();
        const phone = (lead.phone || lead.business_contact_1 || lead.business_contact_in_aio || lead['Business Contact in AIO'] || lead.cp2_mobile_1 || lead.cp_mobile_in_aio || lead['CP Mobile in AIO'] || '').toLowerCase();
        const company = (lead.company || lead['Company'] || '').toLowerCase();
        const refId = (lead.lead_ref_id || lead.lead_id || lead['Lead ID'] || '').toLowerCase();
        const stage = (lead.stage || lead.status || '').toLowerCase();
        const city = (lead.city || lead.city_name || '').toLowerCase();

        const matches = name.includes(q) || phone.includes(q) || company.includes(q) || refId.includes(q) || stage.includes(q) || city.includes(q) ||
          (cleanDigits.length >= 4 && phone.replace(/[^0-9]/g, '').includes(cleanDigits));

        if (matches) {
          const key = lead.id || lead.lead_ref_id || lead.lead_id || name;
          combinedMap.set(key, {
            id: lead.id,
            name: lead.name || lead.business_name || lead['Business Name'] || lead.cp1_name || 'Lead',
            phone: lead.phone || lead.business_contact_1 || lead['Business Contact in AIO'] || lead.cp2_mobile_1 || lead['CP Mobile in AIO'] || '',
            company: lead.company || lead['Company'] || lead.city_name || '',
            lead_ref_id: lead.lead_ref_id || lead.lead_id || lead['Lead ID'] || '',
            stage: lead.stage || lead.status || ''
          });
        }
      });

      // Merge remote database leads
      remoteLeads.forEach(r => {
        const key = r.id || r.lead_ref_id || r.name;
        if (!combinedMap.has(key)) {
          combinedMap.set(key, {
            id: r.id,
            name: r.name || r.company || r.cp1_name || 'Lead',
            phone: r.phone || r.business_contact_1 || r.cp2_mobile_1 || r.business_contact_2 || '',
            company: r.company || r.city_name || r.district_name || '',
            lead_ref_id: r.lead_ref_id || '',
            stage: r.status || ''
          });
        }
      });

      const list = Array.from(combinedMap.values()).slice(0, 15);
      list.forEach(lead => {
        results.push({
          type: 'lead',
          category: 'Leads & Contacts',
          title: lead.name,
          subtitle: `${lead.phone || 'No phone'} • ${lead.company || 'Individual'} • ${lead.stage || 'No stage'}`,
          icon: User,
          badge: lead.lead_ref_id || 'LEAD',
          action: () => {
            onNavigate('leads', lead.stage || null, lead.lead_ref_id || lead.phone || lead.name);
            onClose();
          }
        });
      });
    }

    // 6. Team Members Search (Admins & HR only)
    if (q && (isAdmin || moduleAccess?.team?.view)) {
      const matchingStaff = teamMembers.filter(staff => {
        const name = (staff.name || staff.raw_user_meta_data?.name || staff.email || '').toLowerCase();
        const email = (staff.email || '').toLowerCase();
        const role = (staff.role || '').toLowerCase();
        const empId = (staff.emp_id || '').toLowerCase();

        return name.includes(q) || email.includes(q) || role.includes(q) || empId.includes(q);
      }).slice(0, 8);

      matchingStaff.forEach(staff => {
        results.push({
          type: 'staff',
          category: 'Team Members',
          title: staff.name || staff.raw_user_meta_data?.name || staff.email,
          subtitle: `${staff.email} • Role: ${staff.role || 'Agent'}`,
          icon: Users,
          badge: staff.emp_id || (staff.role || 'USER').toUpperCase(),
          action: () => {
            onNavigate('team', null, staff.email || staff.name);
            onClose();
          }
        });
      });
    }

    return results;
  }, [query, allModules, leadStages, recruiterStages, leads, remoteLeads, teamMembers, isAdmin, moduleAccess, onNavigate, onAction, onClose]);

  // Keyboard navigation inside search results
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (!isOpen) return;

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex(prev => (prev + 1) % (searchResults.length || 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex(prev => (prev - 1 + searchResults.length) % (searchResults.length || 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        if (searchResults[selectedIndex]) {
          searchResults[selectedIndex].action();
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, searchResults, selectedIndex, onClose]);

  // Auto-scroll selected item into view
  useEffect(() => {
    if (listRef.current) {
      const selectedEl = listRef.current.querySelector(`[data-index="${selectedIndex}"]`);
      if (selectedEl) {
        selectedEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [selectedIndex]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[99999] flex items-start justify-center bg-slate-950/70 backdrop-blur-md px-3 sm:px-4 pt-[6vh] sm:pt-[10vh] pb-6"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Global workspace search"
        data-panel-dialog=""
        className="lux-beam w-full max-w-[680px] max-h-[82vh] sm:max-h-[78vh] flex flex-col overflow-hidden rounded-2xl border border-solid border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 px-4 sm:px-5 py-3.5 border-b border-line bg-canvas">
          <Search size={20} className="shrink-0 text-accent" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            placeholder="Search anything (Leads, Modules, Stages, Team, Actions)..."
            className="flex-1 min-w-0 bg-transparent border-0 outline-none shadow-none px-0 py-0 text-sm sm:text-base font-medium text-ink"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => { setQuery(''); inputRef.current?.focus(); }}
              className="bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-1 rounded"
            >
              <X size={16} />
            </button>
          )}
          <kbd className="hidden sm:inline-block text-[11px] px-1.5 py-0.5 rounded-md bg-surface border border-line text-muted font-semibold">
            ESC
          </kbd>
        </div>

        {/* Results List */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2">
          {searchResults.length === 0 ? (
            <div className="py-12 px-4 text-center text-muted">
              <Search size={36} className="opacity-25 mx-auto mb-3" />
              <div className="font-semibold text-sm text-ink">No matching results found</div>
              <div className="text-xs mt-1">Try searching by name, phone, lead ID, stage, or module keyword.</div>
            </div>
          ) : (
            searchResults.map((item, index) => {
              const isSelected = selectedIndex === index;
              const IconComponent = item.icon || FileText;

              return (
                <div
                  key={`${item.type}-${item.title}-${index}`}
                  data-index={index}
                  onClick={item.action}
                  onMouseEnter={() => setSelectedIndex(index)}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer transition-all mb-1 border border-solid ${
                    isSelected
                      ? 'bg-[var(--nav-active-bg)] border-accent/35 shadow-sm'
                      : 'bg-transparent border-transparent hover:bg-raised/60'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div
                      className={`w-8.5 h-8.5 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                        isSelected ? 'bg-accent text-white' : 'bg-canvas text-accent'
                      }`}
                    >
                      <IconComponent size={18} />
                    </div>

                    <div className="flex flex-col min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`text-sm truncate text-ink ${isSelected ? 'font-bold' : 'font-semibold'}`}>
                          {item.title}
                        </span>

                        {item.badge && (
                          <span className="text-[11px] font-bold px-1.5 py-0.5 rounded-md bg-canvas text-accent border border-line whitespace-nowrap shrink-0">
                            {item.badge}
                          </span>
                        )}
                      </div>

                      {item.subtitle && (
                        <span className="text-xs text-muted truncate mt-0.5">
                          {item.subtitle}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 ml-2">
                    <span className="hidden sm:inline text-[11px] text-muted font-medium">
                      {item.category}
                    </span>
                    {isSelected && (
                      <div className="hidden sm:flex items-center gap-1 text-[11px] text-accent font-semibold bg-surface px-1.5 py-0.5 rounded-md border border-line">
                        <span>Open</span>
                        <CornerDownLeft size={12} />
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer Shortcut Hints */}
        <div className="px-4 sm:px-5 py-2.5 border-t border-line bg-canvas flex items-center justify-between text-xs text-muted flex-wrap gap-2">
          <div className="flex items-center gap-4">
            <span className="hidden sm:flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-surface border border-line rounded text-[11px] font-semibold">↑</kbd>
              <kbd className="px-1.5 py-0.5 bg-surface border border-line rounded text-[11px] font-semibold">↓</kbd>
              to navigate
            </span>
            <span className="hidden sm:flex items-center gap-1">
              <kbd className="px-1.5 py-0.5 bg-surface border border-line rounded text-[11px] font-semibold">↵</kbd>
              to select
            </span>
            {isSearchingRemote && (
              <span className="text-accent font-medium">Searching CRM records…</span>
            )}
          </div>

          <div className="flex items-center gap-1 ml-auto">
            <span>Role:</span>
            <span className="font-semibold text-ink capitalize">{userRole}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
