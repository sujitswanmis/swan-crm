'use client';

import { useEffect, useMemo, useState } from 'react';
import { Bot, Building2, CalendarCheck, Home, LayoutDashboard, Menu, Users } from 'lucide-react';

const CANDIDATE_TABS = [
  { id: 'home', label: 'Home', icon: Home, always: true },
  { id: 'leads', label: 'Leads', icon: Users },
  { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
  { id: 'party', label: 'Party', icon: Building2 },
  { id: 'dashboard', label: 'Analytics', icon: LayoutDashboard },
  { id: 'ai', label: 'AI', icon: Bot },
];

export default function MobileBottomDock({
  activeTab,
  onNavigate,
  onOpenMenu,
  canShowTab,
}) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    let timer = null;

    const isTextField = (el) => {
      if (!el || !el.tagName) return false;
      const tag = el.tagName.toLowerCase();
      if (tag === 'textarea' || tag === 'select') return true;
      if (tag === 'input') {
        const type = String(el.getAttribute('type') || 'text').toLowerCase();
        return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'color', 'file'].includes(type);
      }
      return Boolean(el.isContentEditable);
    };

    const handleFocusIn = (e) => {
      if (!isTextField(e.target)) return;
      if (timer) window.clearTimeout(timer);
      setKeyboardOpen(true);
    };

    const handleFocusOut = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!isTextField(document.activeElement)) {
          setKeyboardOpen(false);
        }
      }, 120);
    };

    document.addEventListener('focusin', handleFocusIn);
    document.addEventListener('focusout', handleFocusOut);
    return () => {
      if (timer) window.clearTimeout(timer);
      document.removeEventListener('focusin', handleFocusIn);
      document.removeEventListener('focusout', handleFocusOut);
    };
  }, []);

  const items = useMemo(() => {
    const allowed = CANDIDATE_TABS.filter((item) => {
      if (item.always) return true;
      if (typeof canShowTab !== 'function') return true;
      try {
        return Boolean(canShowTab(item.id));
      } catch {
        return false;
      }
    });
    return allowed.slice(0, 4);
  }, [canShowTab]);

  if (keyboardOpen) return null;

  const handleSelect = (id) => {
    if (typeof onNavigate !== 'function') return;
    const run = () => onNavigate(id);
    if (typeof window !== 'undefined' && typeof window.luxStartViewTransition === 'function') {
      window.luxStartViewTransition(run);
    } else {
      run();
    }
  };

  return (
    <nav
      aria-label="Mobile quick navigation"
      className="mobile-bottom-dock md:hidden fixed inset-x-3 bottom-[calc(10px_+_env(safe-area-inset-bottom,0px))] mx-auto max-w-[420px] z-[45] pointer-events-none"
    >
      <div className="lux-dock pointer-events-auto grid grid-cols-5 items-center gap-1 rounded-2xl border border-solid border-line bg-surface/92 px-1.5 py-1.5">
        {items.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`border-0 flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 px-1 min-w-0 cursor-pointer transition-all ${
                isActive
                  ? 'bg-accent/12 text-accent font-bold'
                  : 'bg-transparent text-muted font-medium hover:text-ink'
              }`}
            >
              <Icon size={18} strokeWidth={isActive ? 2.4 : 1.9} aria-hidden="true" />
              <span className="text-[10px] leading-none truncate max-w-full">{item.label}</span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onOpenMenu?.()}
          aria-label="Open full navigation menu"
          className="border-0 flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 px-1 min-w-0 cursor-pointer bg-transparent text-muted font-medium hover:text-ink transition-all"
        >
          <Menu size={18} strokeWidth={1.9} aria-hidden="true" />
          <span className="text-[10px] leading-none truncate max-w-full">More</span>
        </button>
      </div>
    </nav>
  );
}
