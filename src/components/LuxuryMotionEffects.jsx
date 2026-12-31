'use client';

import { useEffect, useState } from 'react';
import { Keyboard, Sparkles, X } from 'lucide-react';

const SPOTLIGHT_SELECTOR = '.card, [data-lux-spotlight]';
const DENSITY_STORAGE_KEY = 'crm-lux-density';

function getISTTimeOfDay() {
  try {
    const hour = parseInt(
      new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        hour: 'numeric',
        hourCycle: 'h23',
      }).format(new Date()),
      10
    );
    if (hour >= 5 && hour < 12) return 'morning';
    if (hour >= 12 && hour < 17) return 'afternoon';
    return 'evening';
  } catch {
    return 'afternoon';
  }
}

const SHORTCUTS = [
  { keys: ['Ctrl', 'K'], label: 'Open Spotlight Global Search' },
  { keys: ['Alt', 'A'], label: 'Quick AI Voice Command & Summary' },
  { keys: ['↑', '↓'], label: 'Navigate Search & Menu Items' },
  { keys: ['Enter'], label: 'Open Selected Item' },
  { keys: ['Esc'], label: 'Close Active Modal / Popover' },
  { keys: ['?'], label: 'Toggle Shortcuts & Display Density' },
];

export default function LuxuryMotionEffects() {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [density, setDensity] = useState('comfortable');

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const root = document.documentElement;
    root.dataset.luxTod = getISTTimeOfDay();
    const todInterval = window.setInterval(() => {
      root.dataset.luxTod = getISTTimeOfDay();
    }, 10 * 60 * 1000);

    try {
      const saved = window.localStorage.getItem(DENSITY_STORAGE_KEY);
      if (saved === 'compact' || saved === 'comfortable') {
        setDensity(saved);
        root.dataset.luxDensity = saved;
      }
    } catch {
      // Storage may be blocked.
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(pointer: fine)');

    let rafId = 0;
    let activeCard = null;
    let nextX = 0;
    let nextY = 0;

    const flushSpotlight = () => {
      rafId = 0;
      if (!activeCard) return;
      const rect = activeCard.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      activeCard.style.setProperty('--lux-mx', `${Math.round(nextX - rect.left)}px`);
      activeCard.style.setProperty('--lux-my', `${Math.round(nextY - rect.top)}px`);
    };

    const handlePointerMove = (event) => {
      if (reducedMotion.matches || !finePointer.matches) return;
      const target = event.target;
      if (!target || typeof target.closest !== 'function') return;
      const card = target.closest(SPOTLIGHT_SELECTOR);
      if (!card) {
        activeCard = null;
        return;
      }
      activeCard = card;
      nextX = event.clientX;
      nextY = event.clientY;
      if (!rafId) rafId = window.requestAnimationFrame(flushSpotlight);
    };

    let lastScrolled = null;
    const handleScroll = (event) => {
      const target = event.target;
      if (!target || typeof target.matches !== 'function') return;

      if (target.matches('.page-content')) {
        const isScrolled = target.scrollTop > 6;
        if (isScrolled !== lastScrolled) {
          lastScrolled = isScrolled;
          const header = document.querySelector('.top-header.spc-header');
          if (header) {
            if (isScrolled) header.setAttribute('data-scrolled', 'true');
            else header.removeAttribute('data-scrolled');
          }
        }
      }

      if (target.scrollWidth > target.clientWidth + 2 && target.querySelector?.('table')) {
        const maxX = target.scrollWidth - target.clientWidth;
        const nextX = target.scrollLeft <= 2
          ? 'start'
          : target.scrollLeft >= maxX - 2
            ? 'end'
            : 'mid';
        if (target.dataset.scrollX !== nextX) {
          target.dataset.scrollX = nextX;
        }
      }
    };

    window.luxStartViewTransition = (callback) => {
      if (typeof callback !== 'function') return;
      if (!reducedMotion.matches && typeof document.startViewTransition === 'function') {
        try {
          document.startViewTransition(callback);
          return;
        } catch {
          // Fallback to instant update.
        }
      }
      callback();
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setShortcutsOpen(false);
        return;
      }
      if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) return;
      const el = event.target;
      const tag = el?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) return;
      event.preventDefault();
      setShortcutsOpen(prev => !prev);
    };

    const isLightTextColor = (colorStr) => {
      const m = String(colorStr || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
      if (!m) return false;
      const r = Number(m[1]);
      const g = Number(m[2]);
      const b = Number(m[3]);
      return (0.299 * r + 0.587 * g + 0.114 * b) > 190;
    };

    const handlePointerDown = (event) => {
      if (reducedMotion.matches) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const target = event.target;
      if (!target || typeof target.closest !== 'function') return;
      if (target.closest('.col-resizer, [data-col-resizer], .leaflet-control')) return;
      const btn = target.closest('button, [role="button"], [role="tab"]');
      if (!btn || btn.disabled || btn.getAttribute('aria-disabled') === 'true') return;

      const rect = btn.getBoundingClientRect();
      if (rect.width < 12 || rect.height < 12 || rect.width > 900 || rect.height > 260) return;

      const computed = window.getComputedStyle(btn);
      const host = document.createElement('span');
      host.className = 'lux-ripple-host';
      host.setAttribute('aria-hidden', 'true');
      host.style.left = `${rect.left}px`;
      host.style.top = `${rect.top}px`;
      host.style.width = `${rect.width}px`;
      host.style.height = `${rect.height}px`;
      host.style.borderRadius = computed.borderRadius || '8px';

      const size = Math.max(rect.width, rect.height) * 2.15;
      const ripple = document.createElement('span');
      ripple.className = 'lux-ripple';
      ripple.style.width = `${size}px`;
      ripple.style.height = `${size}px`;
      ripple.style.left = `${event.clientX - rect.left}px`;
      ripple.style.top = `${event.clientY - rect.top}px`;
      ripple.style.background = isLightTextColor(computed.color)
        ? 'rgba(255, 255, 255, 0.36)'
        : 'color-mix(in srgb, var(--accent-color, #4f46e5) 28%, transparent)';

      host.appendChild(ripple);
      document.body.appendChild(host);

      const cleanup = () => {
        if (host.parentNode) host.parentNode.removeChild(host);
      };
      ripple.addEventListener('animationend', cleanup, { once: true });
      window.setTimeout(cleanup, 650);
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerdown', handlePointerDown, { passive: true, capture: true });
    document.addEventListener('scroll', handleScroll, { passive: true, capture: true });
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearInterval(todInterval);
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      document.removeEventListener('scroll', handleScroll, { capture: true });
      window.removeEventListener('keydown', handleKeyDown);
      if (window.luxStartViewTransition) delete window.luxStartViewTransition;
    };
  }, []);

  function applyDensity(next) {
    setDensity(next);
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.luxDensity = next;
    }
    try {
      window.localStorage.setItem(DENSITY_STORAGE_KEY, next);
    } catch {
      // Storage may be blocked.
    }
  }

  if (!shortcutsOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[100000] flex items-center justify-center bg-slate-950/65 backdrop-blur-md p-4"
      onClick={() => setShortcutsOpen(false)}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard shortcuts and display density"
        data-panel-dialog=""
        className="lux-beam w-full max-w-[460px] rounded-2xl border border-solid border-line bg-surface text-ink shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-0 border-b border-solid border-line bg-raised">
          <div className="flex items-center gap-2">
            <Keyboard size={16} className="text-accent" />
            <h2 className="m-0 text-sm font-bold text-ink">Quick Shortcuts &amp; Display</h2>
          </div>
          <button
            type="button"
            aria-label="Close shortcuts dialog"
            onClick={() => setShortcutsOpen(false)}
            className="w-7 h-7 rounded-lg border-0 bg-transparent text-muted hover:bg-surface hover:text-ink flex items-center justify-center cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-4 flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            {SHORTCUTS.map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-3 py-1.5 px-2 rounded-lg hover:bg-raised">
                <span className="text-xs font-medium text-ink">{item.label}</span>
                <span className="flex items-center gap-1 shrink-0">
                  {item.keys.map((key) => (
                    <kbd key={key} className="px-1.5 py-0.5 rounded-md bg-canvas border border-solid border-line text-[10.5px] font-bold text-muted">
                      {key}
                    </kbd>
                  ))}
                </span>
              </div>
            ))}
          </div>

          <div className="pt-2.5 border-0 border-t border-solid border-line flex items-center justify-between gap-3 flex-wrap">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Sparkles size={13} className="text-accent" />
              Table Density
            </span>
            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-raised border border-solid border-line">
              {['comfortable', 'compact'].map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={density === mode}
                  onClick={() => applyDensity(mode)}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold capitalize border-0 cursor-pointer ${
                    density === mode ? 'bg-accent text-white shadow-sm' : 'bg-transparent text-muted hover:text-ink'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
