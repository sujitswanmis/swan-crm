/* eslint-disable @next/next/no-img-element */
'use client';

import React, { useEffect, useRef, useState } from 'react';
import { PenTool, RotateCcw } from 'lucide-react';

export default function SignaturePadBox({
  label = 'Signature',
  existingUrl = '',
  signedByName = '',
  signedAtLabel = '',
  disabled = false,
  onChange,
}) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(false);
  const [forceResign, setForceResign] = useState(false);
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
  }, [resigning]);

  const getPoint = (ev) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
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
    const pt = getPoint(ev);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    drawingRef.current = true;
  };

  const handlePointerMove = (ev) => {
    if (!drawingRef.current || disabled || !resigning) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const pt = getPoint(ev);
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
        <div style={{ display: 'flex', gap: 6 }}>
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
            {disabled ? 'Signing disabled (read-only).' : 'Draw signature with finger or mouse above.'}
          </div>
        </div>
      )}
    </div>
  );
}
