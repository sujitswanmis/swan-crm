/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Check, Maximize2, PenTool, RotateCcw, RotateCw, X } from 'lucide-react';

export default function SignaturePadBox({
  label = 'Signature',
  existingUrl = '',
  signedByName = '',
  signedAtLabel = '',
  disabled = false,
  onChange,
}) {
  const canvasRef = useRef(null);
  const fsCanvasRef = useRef(null);
  const drawingRef = useRef(false);
  const fsDrawingRef = useRef(false);
  const pendingCopyDataUrlRef = useRef('');
  const [hasStroke, setHasStroke] = useState(false);
  const [fsHasStroke, setFsHasStroke] = useState(false);
  const [forceResign, setForceResign] = useState(false);
  const [fullscreenOpen, setFullscreenOpen] = useState(false);
  const [landscape90, setLandscape90] = useState(false);
  const resigning = forceResign || !existingUrl;

  useEffect(() => {
    if (!resigning || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#0f172a';
    if (pendingCopyDataUrlRef.current) {
      const src = pendingCopyDataUrlRef.current;
      pendingCopyDataUrlRef.current = '';
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setHasStroke(true);
      };
      img.src = src;
    }
  }, [resigning, fullscreenOpen]);

  useEffect(() => {
    if (!fullscreenOpen || !fsCanvasRef.current) return;
    const canvas = fsCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#0f172a';
    if (canvasRef.current && hasStroke) {
      ctx.drawImage(canvasRef.current, 0, 0, canvas.width, canvas.height);
    }
  }, [fullscreenOpen, hasStroke]);

  const getPoint = (ev, targetCanvas, rotated90 = false) => {
    if (!targetCanvas) return { x: 0, y: 0 };
    const rect = targetCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    if (rotated90) {
      const vx = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const vy = Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height));
      return {
        x: vy * targetCanvas.width,
        y: (1 - vx) * targetCanvas.height,
      };
    }
    const scaleX = targetCanvas.width / rect.width;
    const scaleY = targetCanvas.height / rect.height;
    return {
      x: (ev.clientX - rect.left) * scaleX,
      y: (ev.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (ev) => {
    if (disabled || !resigning) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture?.(ev.pointerId);
    const pt = getPoint(ev, canvas, false);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    drawingRef.current = true;
  };

  const handlePointerMove = (ev) => {
    if (!drawingRef.current || disabled || !resigning) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pt = getPoint(ev, canvas, false);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    if (!hasStroke) setHasStroke(true);
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    setHasStroke(true);
    if (typeof onChange === 'function') {
      onChange(canvas.toDataURL('image/png'));
    }
  };

  const handleFsPointerDown = (ev) => {
    const canvas = fsCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ev.preventDefault();
    canvas.setPointerCapture?.(ev.pointerId);
    const pt = getPoint(ev, canvas, landscape90);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    fsDrawingRef.current = true;
  };

  const handleFsPointerMove = (ev) => {
    if (!fsDrawingRef.current) return;
    const canvas = fsCanvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ev.preventDefault();
    const pt = getPoint(ev, canvas, landscape90);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    if (!fsHasStroke) setFsHasStroke(true);
  };

  const finishFsStroke = () => {
    if (!fsDrawingRef.current) return;
    fsDrawingRef.current = false;
    setFsHasStroke(true);
  };

  const openLandscapeModal = () => {
    if (disabled) return;
    const isPortraitViewport = typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
    setLandscape90(Boolean(isPortraitViewport));
    if (!resigning && existingUrl) {
      setForceResign(true);
      setHasStroke(false);
    }
    setFsHasStroke(Boolean(hasStroke));
    setFullscreenOpen(true);
  };

  const handleFsClear = () => {
    const canvas = fsCanvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setFsHasStroke(false);
  };

  const handleFsApply = () => {
    const fsCanvas = fsCanvasRef.current;
    if (!fsCanvas) {
      setFullscreenOpen(false);
      return;
    }
    if (!fsHasStroke) {
      handleClear();
      setFullscreenOpen(false);
      return;
    }
    const dataUrl = fsCanvas.toDataURL('image/png');
    pendingCopyDataUrlRef.current = dataUrl;
    if (canvasRef.current) {
      const inlineCtx = canvasRef.current.getContext('2d');
      if (inlineCtx) {
        inlineCtx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
        inlineCtx.drawImage(fsCanvas, 0, 0, canvasRef.current.width, canvasRef.current.height);
        pendingCopyDataUrlRef.current = '';
      }
    }
    setHasStroke(true);
    setForceResign(true);
    if (typeof onChange === 'function') {
      onChange(dataUrl);
    }
    setFullscreenOpen(false);
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    if (canvas) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasStroke(false);
    if (typeof onChange === 'function') onChange('');
  };

  return (
    <div className="border border-solid border-[var(--spc-view-border,#e2e8f0)] rounded-xl p-3 bg-[var(--spc-view-surface,#fff)] shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex justify-between items-center gap-2 mb-2">
        <span className="text-xs font-bold text-[var(--spc-view-text,#0f172a)] inline-flex items-center gap-1.5">
          <span className="w-5 h-5 rounded-md bg-teal-50 text-teal-700 inline-flex items-center justify-center">
            <PenTool size={11} />
          </span>
          {label}
        </span>
        <div className="flex gap-1.5 flex-wrap">
          {disabled && existingUrl && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-solid border-emerald-200">
              Locked ✓
            </span>
          )}
          {!disabled && (
            <button
              type="button"
              onClick={openLandscapeModal}
              title="Open Fullscreen / 90° Landscape Signature Pad"
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg border border-solid border-teal-200 bg-teal-50 hover:bg-teal-100 text-teal-800 cursor-pointer transition-colors"
            >
              <Maximize2 size={10} /> Landscape Sign
            </button>
          )}
          {existingUrl && !resigning && !disabled && (
            <button
              type="button"
              onClick={() => {
                setForceResign(true);
                setHasStroke(false);
                if (typeof onChange === 'function') onChange('');
              }}
              className="text-[11px] font-semibold px-2 py-1 rounded-lg border border-solid border-[var(--spc-view-border,#cbd5e1)] bg-[var(--spc-view-surface,#fff)] hover:bg-[var(--spc-view-raised,#f8fafc)] text-[var(--spc-view-text,#0f172a)] cursor-pointer transition-colors"
            >
              Re-sign
            </button>
          )}
          {resigning && hasStroke && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 cursor-pointer transition-colors"
            >
              <RotateCcw size={10} /> Clear
            </button>
          )}
        </div>
      </div>

      {!resigning && existingUrl ? (
        <div className="p-2.5 bg-[var(--spc-view-raised,#f8fafc)] rounded-xl text-center border border-dashed border-[var(--spc-view-border,#cbd5e1)]">
          <img
            src={existingUrl}
            alt={label}
            className="max-h-[76px] max-w-full object-contain block mx-auto"
          />
          {(signedByName || signedAtLabel) && (
            <div className="text-[11px] text-[var(--spc-view-muted,#475569)] mt-1.5 font-medium">
              {signedByName}{signedAtLabel ? ` · ${signedAtLabel}` : ''}
            </div>
          )}
        </div>
      ) : (
        <div>
          <canvas
            ref={canvasRef}
            width={420}
            height={120}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerLeave={finishStroke}
            className={`w-full h-[96px] border border-dashed border-slate-300 rounded-xl touch-none block ${
              disabled ? 'bg-slate-100 cursor-not-allowed' : 'bg-white cursor-crosshair'
            }`}
          />
          <div className="text-[11px] text-[var(--spc-view-muted,#64748b)] mt-1.5">
            {disabled ? 'Signing disabled (read-only).' : 'Draw signature with finger or mouse above (or tap Landscape Sign).'}
          </div>
        </div>
      )}

      {fullscreenOpen && (
        <div className="fixed inset-0 z-[9999] bg-slate-950/90 backdrop-blur-sm flex items-center justify-center overflow-hidden">
          <div
            className={
              landscape90
                ? 'w-[92vh] h-[88vw] max-w-[92vh] max-h-[88vw] bg-white rounded-2xl p-4 flex flex-col gap-3 shrink-0 shadow-2xl'
                : 'w-[94vw] max-w-[920px] h-[78vh] max-h-[520px] bg-white rounded-2xl p-5 flex flex-col gap-3 shadow-2xl'
            }
            style={landscape90 ? { transform: 'rotate(90deg)', transformOrigin: 'center center' } : undefined}
          >
            <div className="flex justify-between items-center gap-2 flex-wrap">
              <div>
                <div className="text-sm font-extrabold text-slate-900">{label}</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  {landscape90 ? 'Phone ko sideways pakad kar badi screen par sign karein' : 'Wide signature mode — draw cleanly & tap Apply'}
                </div>
              </div>
              <div className="flex gap-2 flex-wrap items-center">
                <button
                  type="button"
                  onClick={() => setLandscape90((r) => !r)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <RotateCw size={12} /> {landscape90 ? 'Wide View' : 'Rotate 90°'}
                </button>
                <button
                  type="button"
                  onClick={handleFsClear}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-solid border-red-200 bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <RotateCcw size={12} /> Clear
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenOpen(false)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-solid border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
                >
                  <X size={12} /> Cancel
                </button>
                <button
                  type="button"
                  onClick={handleFsApply}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border-0 bg-teal-700 hover:bg-teal-800 text-white text-xs font-bold cursor-pointer shadow-sm transition-colors"
                >
                  <Check size={12} /> Apply Sign
                </button>
              </div>
            </div>

            <div className="relative flex-1 min-h-[160px] rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/40 overflow-hidden">
              <div className="absolute left-6 right-6 bottom-[22%] border-0 border-b border-solid border-slate-300 pointer-events-none" />
              <div className="absolute left-[26px] bottom-[12%] text-[11px] text-slate-400 font-semibold pointer-events-none">
                Sign along this line ➔
              </div>
              <canvas
                ref={fsCanvasRef}
                width={860}
                height={320}
                onPointerDown={handleFsPointerDown}
                onPointerMove={handleFsPointerMove}
                onPointerUp={finishFsStroke}
                onPointerCancel={finishFsStroke}
                className="w-full h-full block touch-none cursor-crosshair bg-white"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
