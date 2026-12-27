'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/**
 * MobileCopyId — renders a full untruncated record ID / code with one-tap Copy feedback.
 */
export default function MobileCopyId({ value, prefix = '', className = '' }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  if (!value) return null;
  const text = String(value);

  const handleCopy = (e) => {
    e.stopPropagation();
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1400);
    }).catch(() => {});
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? `Copied ${text}` : `Copy ${prefix}${text}`}
      title={`Tap to copy ${text}`}
      className={`inline-flex items-center gap-1 max-w-full rounded-md border border-solid px-1.5 py-0.5 font-mono text-[12px] font-semibold tabular-nums cursor-pointer break-all text-left transition-colors ${
        copied
          ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
          : 'border-line bg-canvas text-ink hover:border-accent/50'
      } ${className}`.trim()}
    >
      <span>{prefix}{text}</span>
      {copied ? <Check size={12} className="shrink-0" aria-hidden="true" /> : <Copy size={12} className="shrink-0 text-muted" aria-hidden="true" />}
    </button>
  );
}
