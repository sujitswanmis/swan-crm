'use client';

import React, { useState, useMemo, useEffect, useCallback, useId, useRef } from 'react';
import { Phone, Eye, EyeOff, Copy, Check, CircleAlert } from 'lucide-react';

function copySelection(value) {
  const previousFocus = document.activeElement;
  const field = document.createElement('textarea');
  field.value = value;
  field.readOnly = true;
  field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  try {
    document.body.appendChild(field);
    field.focus({ preventScroll: true });
    field.select();
    return document.activeElement === field && document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus?.({ preventScroll: true });
  }
}

async function copyPhoneNumber(value) {
  // SPC Windows can deny clipboard.writeText. Use the click gesture before any await.
  const windowsApp = window.desktopApp?.isDesktop && window.desktopApp.platform === 'win32';
  if (windowsApp && copySelection(value)) return true;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Some clients expose the Clipboard API but reject the write.
  }
  return !windowsApp && copySelection(value);
}

/**
 * Global Exclusive Unmask Store
 * Enforces that strictly AT MOST ONE phone number across the entire CRM screen
 * can be revealed at any one time ("jab 2nd dekhne jaye tab 1st hide ho jaye").
 */
let globalRevealedInstanceId = null;
const globalListeners = new Set();

const broadcastRevealedId = (id) => {
  globalRevealedInstanceId = id;
  globalListeners.forEach(listener => {
    try {
      listener(id);
    } catch (e) {
      console.warn('Listener error in phone unmask:', e);
    }
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('crm:phone-unmask', { detail: { id } }));
  }
};

/**
 * Helper to trigger direct CRM softphone call or dispatch event
 */
export const triggerDirectCall = (rawNumber) => {
  if (typeof window === 'undefined') return;
  const clean = String(rawNumber || '').replace(/[^\d+]/g, '').trim();
  if (!clean) return;

  if (typeof window.__crm_direct_call === 'function') {
    window.__crm_direct_call(clean);
  } else {
    window.dispatchEvent(new CustomEvent('crm:make-call', { detail: { number: clean } }));
    setTimeout(() => {
      if (typeof window.__crm_direct_call !== 'function') {
        window.location.href = `tel:${clean}`;
      }
    }, 400);
  }
};

/**
 * MaskedPhoneDisplay Component
 * Displays: [📞 Call] [xxxxxx4578] [👁️ Eye] [📋 Copy]
 * - By default masks to xxxxxx{last 4 digits}
 * - Eye icon toggles full number visibility
 * - Exclusive Unmasking: Only 1 phone number across the entire screen can be revealed at once.
 *   Clicking eye on any 2nd number immediately hides/re-masks the 1st one.
 * - Copy icon copies the complete phone number
 * - Enforces strictly a SINGLE phone number display per component
 */
export default function MaskedPhoneDisplay({
  phone,
  onCall,
  size = 'md', // 'sm' | 'md'
  style = {},
  className = '',
  textColor = 'var(--text-primary)',
  showBorder = false,
  id: customId
}) {
  const generatedId = useId();
  const instanceId = customId || generatedId;

  const [isRevealed, setIsRevealed] = useState(() => globalRevealedInstanceId === instanceId);
  const [copyStatus, setCopyStatus] = useState('idle');
  const copyTimer = useRef(null);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  // Subscribe to global unmask updates so that revealing another number re-masks this one
  useEffect(() => {
    const handleUpdate = (currentActiveId) => {
      setIsRevealed(currentActiveId === instanceId);
    };
    globalListeners.add(handleUpdate);

    const handleWindowEvent = (e) => {
      setIsRevealed(e.detail?.id === instanceId);
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('crm:phone-unmask', handleWindowEvent);
    }

    return () => {
      globalListeners.delete(handleUpdate);
      if (typeof window !== 'undefined') {
        window.removeEventListener('crm:phone-unmask', handleWindowEvent);
      }
      if (globalRevealedInstanceId === instanceId) {
        broadcastRevealedId(null);
      }
    };
  }, [instanceId]);

  // Extract strictly a single primary number from string, array, or comma/pipe/slash separated numbers
  const singleNumber = useMemo(() => {
    if (!phone) return '';
    let val = phone;
    if (Array.isArray(val)) {
      val = val.find(v => v && String(v).trim()) || '';
    }
    const str = String(val).trim();
    if (!str || str === '-' || str.toLowerCase() === 'null' || str.toLowerCase() === 'undefined') return '';
    
    // Split by comma, pipe, slash, semicolon, or newline and take the first non-empty valid number
    const parts = str.split(/[,|/;\n\r]+/).map(p => p.trim()).filter(Boolean);
    return parts[0] || '';
  }, [phone]);

  if (!singleNumber) {
    return <span className={`text-muted tabular-nums ${size === 'sm' ? 'text-[0.74rem]' : 'text-[0.82rem]'}`}>-</span>;
  }

  // Clean digits
  const cleanDigits = singleNumber.replace(/[^\d+]/g, '');
  const rawDigitsOnly = cleanDigits.replace(/\D/g, '');

  // Masked format: "xxxxxx4578" (only last 4 digits visible)
  let maskedText = singleNumber;
  if (rawDigitsOnly.length >= 4) {
    const last4 = rawDigitsOnly.slice(-4);
    maskedText = `xxxxxx${last4}`;
  }

  const displayText = isRevealed ? singleNumber : maskedText;

  const handleCall = (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (onCall) {
      onCall(cleanDigits || singleNumber);
    } else {
      triggerDirectCall(cleanDigits || singleNumber);
    }
  };

  const handleToggleReveal = (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (globalRevealedInstanceId === instanceId) {
      // Clicking eye on currently revealed number hides it
      broadcastRevealedId(null);
    } else {
      // Revealing this number automatically causes all other numbers on the screen to hide
      broadcastRevealedId(instanceId);
    }
  };

  const handleCopy = async (e) => {
    e.stopPropagation();
    e.preventDefault();
    const success = await copyPhoneNumber(cleanDigits || singleNumber);
    clearTimeout(copyTimer.current);
    setCopyStatus(success ? 'copied' : 'failed');
    copyTimer.current = setTimeout(() => setCopyStatus('idle'), 2000);
  };

  const copied = copyStatus === 'copied';
  const copyFailed = copyStatus === 'failed';
  const copyLabel = copied ? 'Copied to clipboard!' : copyFailed ? 'Copy failed. Try again.' : 'Copy full number';
  const isSmall = size === 'sm';
  const btnSizeClass = isSmall ? 'h-5 w-5' : 'h-[22px] w-[22px]';
  const textSizeClass = isSmall ? 'text-[0.74rem]' : 'text-[0.82rem]';
  const hasCustomTextColor = Boolean(textColor && textColor !== 'var(--text-primary)');

  return (
    <div
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md ${
        showBorder ? 'border border-solid border-line bg-raised px-1.5 py-0.5' : 'border-0 bg-transparent p-0'
      } ${className}`.trim()}
      onClick={e => e.stopPropagation()}
      style={style}
    >
      {/* 1. Calling Icon */}
      <button
        type="button"
        onClick={handleCall}
        title={`Call ${isRevealed ? singleNumber : maskedText} via Softphone`}
        className={`inline-flex shrink-0 items-center justify-center rounded-[5px] border border-solid border-emerald-500 bg-emerald-500/12 p-0 text-emerald-500 transition-all duration-150 hover:scale-[1.08] hover:bg-emerald-500 hover:text-white active:scale-95 cursor-pointer ${btnSizeClass}`}
      >
        <Phone size={isSmall ? 10 : 11} strokeWidth={2.5} />
      </button>

      {/* 2. Number display (xxxxxx4578 or full number) */}
      <span
        className={`font-mono font-semibold tabular-nums select-all ${textSizeClass} ${
          isRevealed ? 'text-ink tracking-normal' : 'text-muted tracking-[0.3px]'
        }`}
        style={isRevealed && hasCustomTextColor ? { color: textColor } : undefined}
        title={isRevealed ? singleNumber : 'Click eye icon to reveal full number'}
      >
        {displayText}
      </span>

      {/* 3. Eye Icon (Toggle visibility - Exclusive single reveal) */}
      <button
        type="button"
        onClick={handleToggleReveal}
        title={isRevealed ? "Hide number" : "Show full number"}
        className={`inline-flex shrink-0 items-center justify-center rounded border border-solid p-0 transition-all duration-150 cursor-pointer ${btnSizeClass} ${
          isRevealed
            ? 'border-sky-400/45 bg-sky-500/15 text-sky-500'
            : 'border-transparent bg-transparent text-muted hover:bg-sky-500/12 hover:text-sky-500'
        }`}
      >
        {isRevealed ? <EyeOff size={isSmall ? 11 : 12} /> : <Eye size={isSmall ? 11 : 12} />}
      </button>

      {/* 4. Copy Icon */}
      <button
        type="button"
        onClick={handleCopy}
        title={copyLabel}
        aria-label={copyLabel}
        className={`inline-flex shrink-0 items-center justify-center rounded border border-solid p-0 transition-all duration-150 cursor-pointer ${btnSizeClass} ${
          copied
            ? 'border-emerald-500/50 bg-emerald-500/20 text-emerald-500'
            : 'border-transparent bg-transparent text-muted hover:bg-emerald-500/12 hover:text-emerald-500'
        }`}
      >
        {copied ? <Check size={isSmall ? 10 : 11} strokeWidth={3} />
          : copyFailed ? <CircleAlert size={isSmall ? 10 : 11} className="text-red-500" />
          : <Copy size={isSmall ? 10 : 11} />}
      </button>
    </div>
  );
}
