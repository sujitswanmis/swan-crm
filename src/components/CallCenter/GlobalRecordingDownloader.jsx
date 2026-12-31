'use client';
import React, { useState, useEffect, useRef } from 'react';
import { Download, CheckCircle, XCircle, Minus, Maximize2, Loader2, AlertCircle, Clock } from 'lucide-react';
import { crmConfirm } from '@/components/common/GlobalAlertDialog';

function formatEta(seconds) {
  if (seconds <= 0) return 'Almost done...';
  if (seconds < 60) return `~${seconds}s left`;
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `~${mins}m ${secs}s left`;
}

function computeEta(completed, total, startTime) {
  if (completed < 2) return 'Calculating ETA...';
  const elapsedMs = Date.now() - startTime;
  if (elapsedMs < 600) return 'Calculating ETA...';
  const rate = completed / (elapsedMs / 1000);
  if (rate <= 0) return 'Calculating ETA...';
  const remaining = total - completed;
  const secondsLeft = Math.round(remaining / rate);
  return formatEta(secondsLeft);
}

export default function GlobalRecordingDownloader() {
  const [downloadState, setDownloadState] = useState(null);
  const cancelRequestedRef = useRef(false);

  useEffect(() => {
    const handleStart = async (event) => {
      const { calls = [], concurrency = 10, speedLabel = '10x Faster', dateRangeSuffix = '' } = event.detail || {};
      const validCalls = calls.filter(c => c.recording_url);
      if (validCalls.length === 0) return;

      cancelRequestedRef.current = false;

      // Smart browser-safe concurrency mapping (prevents host socket choking)
      let effectiveConcurrency = 8;
      if (concurrency <= 1) effectiveConcurrency = 1;
      else if (concurrency <= 5) effectiveConcurrency = 5;
      else if (concurrency <= 10) effectiveConcurrency = 8;
      else if (concurrency <= 25) effectiveConcurrency = 12;
      else effectiveConcurrency = Math.min(15, concurrency);

      const startTime = Date.now();

      setDownloadState({
        active: true,
        concurrency: effectiveConcurrency,
        speedLabel,
        dateRangeSuffix,
        dateRangeLabel: dateRangeSuffix ? dateRangeSuffix.replace(/_/g, ' ') : '',
        current: 0,
        total: validCalls.length,
        eta: 'Calculating ETA...',
        phase: 'downloading', // 'downloading' | 'compressing' | 'completed' | 'error'
        errorMsg: '',
        isMinimized: false
      });

      try {
        const JSZip = (await import('jszip')).default;
        const { saveAs } = await import('file-saver');
        const zip = new JSZip();
        const folder = zip.folder("call_recordings");

        let completed = 0;
        let downloadedCount = 0;
        let currentIndex = 0;
        let lastUiUpdate = 0;

        // Concurrent Worker with Event-Loop Yielding
        const worker = async () => {
          while (currentIndex < validCalls.length) {
            if (cancelRequestedRef.current) break;
            const index = currentIndex++;
            const c = validCalls[index];

            try {
              const resp = await fetch(c.recording_url);
              if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
              const blob = await resp.blob();

              const timeStr = c.created_at ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(c.created_at)) : 'rec';
              const agentName = (c.call_agents?.display_name || 'agent').replace(/[^a-zA-Z0-9_-]/g, '_');
              const customerNum = (c.customer_number || 'customer').replace(/[^0-9+]/g, '');
              const filename = `${timeStr}_${agentName}_${customerNum}_${c.id || index + 1}.mp3`;

              folder.file(filename, blob);
              downloadedCount++;
            } catch (err) {
              console.warn(`Failed to fetch recording ${c.id}:`, err);
            }

            completed++;

            // Throttled UI state update (every 150ms) to eliminate React re-render lag
            const now = performance.now();
            if (now - lastUiUpdate > 150 || completed === validCalls.length) {
              lastUiUpdate = now;
              const eta = computeEta(completed, validCalls.length, startTime);
              setDownloadState(prev => prev ? { ...prev, current: completed, eta } : null);
            }

            // Cooperative yield to keep browser UI, clicks, and page transitions at 60 FPS
            await new Promise(resolve => setTimeout(resolve, 15));
          }
        };

        const workers = [];
        const poolSize = Math.min(effectiveConcurrency, validCalls.length);
        for (let w = 0; w < poolSize; w++) {
          workers.push(worker());
        }

        await Promise.all(workers);

        if (cancelRequestedRef.current) {
          setDownloadState(null);
          window.dispatchEvent(new CustomEvent('recordings-zip-download-finished', { detail: { cancelled: true } }));
          return;
        }

        if (downloadedCount === 0) {
          throw new Error("Could not download any audio files. Please check network or CORS access.");
        }

        // Compressing Phase: Use compression: 'STORE' for ultra-fast, zero-CPU packaging of already-compressed MP3s
        setDownloadState(prev => prev ? { ...prev, phase: 'compressing', eta: 'Packing archive (~1-2s)...' } : null);

        // Yield to allow UI to render "Compiling ZIP" state
        await new Promise(resolve => setTimeout(resolve, 50));

        const zipBlob = await zip.generateAsync({
          type: 'blob',
          compression: 'STORE',
          streamFiles: true
        });

        const defaultSuffix = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
        const finalSuffix = dateRangeSuffix || defaultSuffix;
        saveAs(zipBlob, `Call_Recordings_${finalSuffix}.zip`);

        setDownloadState(prev => prev ? { ...prev, phase: 'completed', current: validCalls.length } : null);
        window.dispatchEvent(new CustomEvent('recordings-zip-download-finished', { detail: { success: true } }));

        // Auto dismiss after 6 seconds on success
        setTimeout(() => {
          setDownloadState(null);
        }, 6000);
      } catch (err) {
        console.error("Bulk recording download failed:", err);
        setDownloadState(prev => prev ? { ...prev, phase: 'error', errorMsg: err.message } : null);
        window.dispatchEvent(new CustomEvent('recordings-zip-download-finished', { detail: { error: err.message } }));
      }
    };

    window.addEventListener('start-recordings-zip-download', handleStart);
    return () => window.removeEventListener('start-recordings-zip-download', handleStart);
  }, []);

  if (!downloadState || !downloadState.active) return null;

  const percent = downloadState.total > 0 ? Math.round((downloadState.current / downloadState.total) * 100) : 0;

  const handleCancel = async () => {
    if (await crmConfirm("Are you sure you want to stop this recordings download?")) {
      cancelRequestedRef.current = true;
      setDownloadState(null);
      window.dispatchEvent(new CustomEvent('recordings-zip-download-finished', { detail: { cancelled: true } }));
    }
  };

  const toggleMinimize = () => {
    setDownloadState(prev => prev ? { ...prev, isMinimized: !prev.isMinimized } : null);
  };

  // Minimized Compact Floating Pill
  if (downloadState.isMinimized) {
    return (
      <div
        onClick={toggleMinimize}
        className="fixed bottom-6 right-6 z-[99999] flex cursor-pointer items-center gap-[0.6rem] rounded-full border border-solid border-white/20 bg-[var(--spc-view-action,var(--accent-color))] px-[1.1rem] py-[0.6rem] text-[0.85rem] font-semibold text-[var(--crm-theme-on-accent,#ffffff)] shadow-[0_10px_25px_rgba(37,99,235,0.4)] transition-all duration-200 ease-out hover:bg-[var(--spc-view-action-hover,var(--accent-hover))]"
        title="Click to expand recordings downloader"
      >
        <Loader2 size={16} className="animate-spin" />
        <span className="tabular-nums">{downloadState.current}/{downloadState.total} ({percent}%) • {downloadState.phase === 'compressing' ? 'Packing...' : downloadState.eta}</span>
        <Maximize2 size={14} className="ml-[0.2rem] opacity-80" />
      </div>
    );
  }

  // Expanded Floating Card
  return (
    <div className="crm-saas-card fixed bottom-6 right-6 z-[99999] w-[390px] max-w-[calc(100vw-48px)] animate-[slideUp_0.3s_ease-out] overflow-hidden rounded-2xl border border-solid border-line bg-surface font-[inherit] shadow-[0_12px_35px_rgba(15,23,42,0.2),0_2px_8px_rgba(15,23,42,0.08)]">
      {/* Header */}
      <div
        className={`flex items-center justify-between px-[1.1rem] py-[0.85rem] text-[var(--crm-theme-on-accent,#ffffff)] ${downloadState.phase === 'error' ? 'bg-[var(--spc-view-danger-fill,#ef4444)]' : downloadState.phase === 'completed' ? 'bg-[var(--spc-view-success-fill,#10b981)]' : 'bg-[var(--spc-view-action,var(--accent-color))]'}`}
      >
        <div className="flex items-center gap-2 text-[0.9rem] font-bold">
          <Download size={18} />
          <span>
            {downloadState.phase === 'completed' ? 'Download Complete!' : (downloadState.phase === 'compressing' ? 'Compiling ZIP Archive...' : 'Downloading Recordings')}
          </span>
        </div>
        <div className="flex items-center gap-[0.3rem]">
          <button
            onClick={toggleMinimize}
            className="flex cursor-pointer items-center rounded border-0 bg-transparent p-1 text-[var(--crm-theme-on-accent,#ffffff)] transition-colors hover:bg-white/15"
            title="Minimize to pill"
          >
            <Minus size={16} />
          </button>
          {downloadState.phase !== 'completed' && (
            <button
              onClick={handleCancel}
              className="flex cursor-pointer items-center rounded border-0 bg-transparent p-1 text-white/85 transition-colors hover:bg-white/15 hover:text-white"
              title="Cancel download"
            >
              <XCircle size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="px-5 py-[1.1rem]">
        {downloadState.phase === 'completed' ? (
          <div className="flex items-center gap-3 text-[var(--spc-view-success,#059669)]">
            <CheckCircle size={24} className="shrink-0 text-[var(--spc-view-success,#10b981)]" />
            <div>
              <div className="text-[0.9rem] font-bold">ZIP Saved Successfully!</div>
              <div className="text-[0.78rem] text-muted">
                {downloadState.total} recordings ({downloadState.dateRangeLabel || 'Call Recordings'}) packed.
              </div>
            </div>
          </div>
        ) : downloadState.phase === 'error' ? (
          <div className="flex items-start gap-3 text-[var(--spc-view-danger,#dc2626)]">
            <AlertCircle size={22} className="mt-0.5 shrink-0 text-[var(--spc-view-danger,#ef4444)]" />
            <div>
              <div className="text-[0.88rem] font-bold">Download Failed</div>
              <div className="text-[0.78rem] text-muted">{downloadState.errorMsg || 'Failed to download recordings.'}</div>
            </div>
          </div>
        ) : (
          <div>
            {/* Speed & Progress text */}
            <div className="mb-[0.45rem] flex items-center justify-between gap-2">
              <span className="rounded-md bg-[var(--spc-view-info-bg,#eff6ff)] px-[0.55rem] py-[0.2rem] text-[0.78rem] font-bold text-[var(--spc-view-info,#2563eb)]">
                ⚡ {downloadState.speedLabel} ({downloadState.concurrency} Streams)
              </span>
              <span className="text-[0.88rem] font-extrabold text-ink tabular-nums">
                {downloadState.phase === 'compressing' ? 'Packing ZIP...' : `${downloadState.current} / ${downloadState.total} (${percent}%)`}
              </span>
            </div>

            {/* Date Range Period Badge */}
            {downloadState.dateRangeLabel && (
              <div className="mb-[0.45rem] flex items-center gap-[0.35rem] text-[0.74rem] font-semibold text-muted">
                <span>📅 Period:</span>
                <span className="rounded bg-raised px-1.5 py-[1px] text-ink">
                  {downloadState.dateRangeLabel}
                </span>
              </div>
            )}

            {/* ETA Countdown Timer Badge */}
            <div className="mb-[0.6rem] flex items-center justify-between text-[0.78rem]">
              <div className="flex items-center gap-[0.35rem] rounded-[5px] bg-[var(--spc-view-info-bg,#f0f9ff)] px-[0.6rem] py-[0.2rem] font-semibold text-[var(--spc-view-info,#0369a1)] tabular-nums">
                <Clock size={13} className="text-[var(--spc-view-info,#0284c7)]" />
                <span>{downloadState.phase === 'compressing' ? 'Almost ready (~1-2s)' : downloadState.eta}</span>
              </div>
              <span className="text-[0.74rem] text-muted tabular-nums">
                {downloadState.phase === 'compressing' ? 'Finalizing ZIP' : `${Math.max(0, downloadState.total - downloadState.current)} remaining`}
              </span>
            </div>

            {/* Progress Bar */}
            <div className="mb-3 h-2 w-full overflow-hidden rounded-md bg-raised">
              <div
                style={{ width: downloadState.phase === 'compressing' ? '100%' : `${percent}%` }}
                className={`h-full rounded-md bg-gradient-to-r transition-[width] duration-200 ease-out ${downloadState.phase === 'compressing' ? 'from-[#10b981] to-[#3b82f6]' : 'from-[#2563eb] to-[#3b82f6]'}`}
              />
            </div>

            {/* Background Notice */}
            <div className="flex items-center justify-between text-[0.76rem] leading-[1.4] text-muted">
              <span>🚀 Running in background. You can navigate freely.</span>
              <button
                onClick={handleCancel}
                className="cursor-pointer border-0 bg-transparent px-1.5 py-0.5 text-[0.76rem] font-semibold text-[var(--spc-view-danger,#ef4444)] underline transition-opacity hover:opacity-80"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
