'use client';

import React, { useState } from 'react';
import { WifiOff, RefreshCw, ShieldAlert } from 'lucide-react';

export default function OfflineBlockScreen({ moduleName = 'This Module', onRetry }) {
  const [checking, setChecking] = useState(false);

  const handleCheck = () => {
    setChecking(true);
    setTimeout(() => {
      setChecking(false);
      if (onRetry) onRetry();
    }, 1000);
  };

  return (
    <div className="crm-saas-card flex flex-col items-center justify-center flex-1 min-h-[480px] px-6 py-10 m-6 text-center">
      {/* Pulse Icon Container */}
      <div className="relative w-22 h-22 rounded-full bg-red-500/12 border-2 border-solid border-red-500/35 flex items-center justify-center mb-6">
        <WifiOff size={42} className="text-red-500" />
        <span className="absolute top-0 right-0 w-4 h-4 rounded-full bg-red-500 border-[3px] border-solid border-surface" />
      </div>

      {/* Badge */}
      <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/15 border border-solid border-red-500/30 text-xs font-bold text-red-600 dark:text-red-400 mb-4 uppercase tracking-wider">
        <ShieldAlert size={14} />
        <span>Strict Online-Only Policy</span>
      </div>

      {/* Headings */}
      <h2 className="m-0 mb-2 text-2xl font-extrabold text-ink tracking-tight">
        No Internet Connection
      </h2>

      <p className="m-0 mb-6 max-w-[480px] text-[0.92rem] leading-relaxed text-muted">
        <strong className="text-ink">{moduleName}</strong> is configured by Admin to run in <strong className="text-ink">Online-Only</strong> mode.
        To protect data confidentiality and prevent sync conflicts, data viewing is locked while disconnected.
      </p>

      {/* Security Info Box */}
      <div className="max-w-[440px] px-4 py-3 rounded-xl bg-raised border border-dashed border-line-strong text-[0.82rem] text-muted mb-8 leading-relaxed">
        🔒 <strong className="text-ink">Data Security Notice</strong>: Kripya active Internet connect karein. Connection aate hi live data turant screen par wapas dikh jayega.
      </div>

      {/* Action Buttons */}
      <div className="flex gap-3 flex-wrap justify-center">
        <button
          onClick={handleCheck}
          disabled={checking}
          className="crm-saas-btn-primary border-0 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-70"
        >
          <RefreshCw size={16} className={checking ? 'animate-spin' : ''} />
          <span>{checking ? 'Checking Connection...' : 'Check Connection'}</span>
        </button>
      </div>
    </div>
  );
}
