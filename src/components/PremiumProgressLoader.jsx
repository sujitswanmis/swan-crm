import React, { useState, useEffect } from 'react';

export function PremiumProgressLoader({ message, active, loadedCount, totalCount, progressPercent }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (active) {
      setVisible(true);
    } else {
      const timeout = setTimeout(() => {
        setVisible(false);
      }, 200);
      return () => clearTimeout(timeout);
    }
  }, [active]);

  if (!visible && !active) return null;

  // Calculate real percentage if available
  const hasRealCount = typeof loadedCount === 'number' && typeof totalCount === 'number' && totalCount > 0;
  const computedPercent = hasRealCount
    ? Math.min(100, Math.round((loadedCount / totalCount) * 100))
    : (typeof progressPercent === 'number' ? Math.min(100, Math.max(0, progressPercent)) : null);

  return (
    <div className="flex flex-col items-center justify-center py-10 px-4 w-full text-ink relative z-10">
      {/* Glow effect */}
      <div className="absolute w-[140px] h-[140px] bg-accent/10 blur-[40px] rounded-full pointer-events-none" />

      {/* Floating brand logo */}
      <div className="float-icon-loader mb-[1.1rem] flex items-center justify-center relative">
        <img 
          src="/supuja-logo.png" 
          alt="SuPuja Creations" 
          className="w-14 h-14 rounded-[14px] object-contain bg-white p-[3px] shadow-lg border border-solid border-line"
        />
      </div>

      {/* Message & Real Progress Indicator */}
      <div className="text-[0.95rem] font-medium mb-3 text-muted flex items-center gap-2">
        <span>{message || 'Loading records'}</span>
        {hasRealCount ? (
          <span className="text-accent font-semibold tabular-nums">
            ({loadedCount.toLocaleString()} / {totalCount.toLocaleString()} loaded • {computedPercent}%)
          </span>
        ) : computedPercent !== null ? (
          <span className="text-accent font-semibold tabular-nums">
            {computedPercent}%
          </span>
        ) : null}
      </div>

      {/* Progress Bar Container */}
      <div className="w-4/5 max-w-[300px] h-[5px] bg-line rounded-full overflow-hidden relative">
        {computedPercent !== null ? (
          <div
            className="h-full bg-gradient-to-r from-accent to-sky-400 rounded-full transition-[width] duration-200 ease-out shadow-[0_0_6px_rgba(59,130,246,0.4)]"
            style={{ width: `${computedPercent}%` }}
          />
        ) : (
          <div className="indeterminate-progress-bar h-full bg-gradient-to-r from-accent to-sky-400 rounded-full" />
        )}
      </div>

      <style dangerouslySetInnerHTML={{ __html: `
        @keyframes floatLoader {
          0%, 100% { transform: translateY(0); }
          50% { transform: translateY(-5px); }
        }
        @keyframes indeterminateBar {
          0% { width: 0%; transform: translateX(-100%); }
          50% { width: 60%; transform: translateX(50%); }
          100% { width: 100%; transform: translateX(100%); }
        }
        .float-icon-loader {
          animation: floatLoader 2s ease-in-out infinite;
        }
        .indeterminate-progress-bar {
          animation: indeterminateBar 1.5s infinite linear;
        }
      `}} />
    </div>
  );
}
