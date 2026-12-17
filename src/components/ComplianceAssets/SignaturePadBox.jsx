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
    <div style={{ border: '1px solid var(--spc-view-border, #cbd5e1)', borderRadius: 10, padding: 10, background: 'var(--spc-view-surface, #fff)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginBottom: 6 }}>
        <span style={{ fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <PenTool size={12} color="#0f766e" /> {label}
        </span>
        <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
          {disabled && existingUrl && (
            <span style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 6, background: '#dcfce7', color: '#166534', border: '1px solid #86efac' }}>
              Locked ✓
            </span>
          )}
          {!disabled && (
            <button
              type="button"
              onClick={openLandscapeModal}
              title="Open Fullscreen / 90° Landscape Signature Pad"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 6, border: '1px solid #0f766e', background: '#f0fdfa', color: '#0f766e', cursor: 'pointer' }}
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
              style={{ fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 6, border: '1px solid #cbd5e1', background: 'transparent', cursor: 'pointer' }}
            >
              Re-sign
            </button>
          )}
          {resigning && hasStroke && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 10, fontWeight: 700, padding: '2px 7px', borderRadius: 6, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', cursor: 'pointer' }}
            >
              <RotateCcw size={10} /> Clear
            </button>
          )}
        </div>
      </div>

      {!resigning && existingUrl ? (
        <div style={{ padding: 6, background: '#f8fafc', borderRadius: 8, textAlign: 'center', border: '1px dashed #cbd5e1' }}>
          <img
            src={existingUrl}
            alt={label}
            style={{ maxHeight: 74, maxWidth: '100%', objectFit: 'contain', display: 'block', margin: '0 auto' }}
          />
          {(signedByName || signedAtLabel) && (
            <div style={{ fontSize: 10, color: '#475569', marginTop: 4 }}>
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
            style={{
              width: '100%',
              height: 92,
              background: disabled ? '#f1f5f9' : '#ffffff',
              border: '1px dashed #94a3b8',
              borderRadius: 8,
              touchAction: 'none',
              cursor: disabled ? 'not-allowed' : 'crosshair',
              display: 'block',
            }}
          />
          <div style={{ fontSize: 10, color: '#64748b', marginTop: 3 }}>
            {disabled ? 'Signing disabled (read-only).' : 'Draw signature with finger or mouse above (or tap Landscape Sign).'}
          </div>
        </div>
      )}

      {fullscreenOpen && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(15, 23, 42, 0.94)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <div
            style={
              landscape90
                ? {
                    width: '92vh',
                    height: '88vw',
                    maxWidth: '92vh',
                    maxHeight: '88vw',
                    transform: 'rotate(90deg)',
                    transformOrigin: 'center center',
                    background: '#fff',
                    borderRadius: 14,
                    padding: 12,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    flexShrink: 0,
                    boxShadow: '0 24px 60px rgba(0,0,0,0.45)',
                  }
                : {
                    width: '94vw',
                    maxWidth: 920,
                    height: '78vh',
                    maxHeight: 520,
                    background: '#fff',
                    borderRadius: 14,
                    padding: 16,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    boxShadow: '0 24px 60px rgba(0,0,0,0.45)',
                  }
            }
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a' }}>{label}</div>
                <div style={{ fontSize: 10, color: '#475569' }}>
                  {landscape90 ? 'Phone ko sideways pakad kar badi screen par sign karein' : 'Wide signature mode — draw cleanly & tap Apply'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  onClick={() => setLandscape90((r) => !r)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#334155', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  <RotateCw size={12} /> {landscape90 ? 'Wide View' : 'Rotate 90°'}
                </button>
                <button
                  type="button"
                  onClick={handleFsClear}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 10px', borderRadius: 7, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  <RotateCcw size={12} /> Clear
                </button>
                <button
                  type="button"
                  onClick={() => setFullscreenOpen(false)}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 3, padding: '5px 9px', borderRadius: 7, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                >
                  <X size={12} /> Cancel
                </button>
                <button
                  type="button"
                  onClick={handleFsApply}
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 4, padding: '5px 12px', borderRadius: 7, border: 'none', background: '#0f766e', color: '#fff', fontSize: 11, fontWeight: 800, cursor: 'pointer' }}
                >
                  <Check size={12} /> Apply Sign
                </button>
              </div>
            </div>

            <div style={{ position: 'relative', flex: 1, minHeight: 160, borderRadius: 10, border: '2px dashed #64748b', background: '#ffffff', overflow: 'hidden' }}>
              <div style={{ position: 'absolute', left: 24, right: 24, bottom: '22%', borderBottom: '1px solid #cbd5e1', pointerEvents: 'none' }} />
              <div style={{ position: 'absolute', left: 26, bottom: '12%', fontSize: 10, color: '#94a3b8', fontWeight: 600, pointerEvents: 'none' }}>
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
                style={{ width: '100%', height: '100%', display: 'block', touchAction: 'none', cursor: 'crosshair' }}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
