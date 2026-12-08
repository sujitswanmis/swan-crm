'use client';

import React, { useState, useEffect, useRef } from 'react';
import { X, Upload, Trash2, Check, Image, Palette, SlidersHorizontal } from 'lucide-react';

const PRESETS = [
  { id: 'none', label: 'Default', style: 'var(--bg-secondary, #f8fafc)', preview: '#f8fafc', isDefault: true },
  { id: 'sunrise', label: 'Sunrise', style: 'linear-gradient(135deg, #ffecd2 0%, #fcb69f 100%)', preview: 'linear-gradient(135deg, #ffecd2, #fcb69f)' },
  { id: 'ocean', label: 'Ocean', style: 'linear-gradient(135deg, #a8edea 0%, #fed6e3 100%)', preview: 'linear-gradient(135deg, #a8edea, #fed6e3)' },
  { id: 'forest', label: 'Forest', style: 'linear-gradient(135deg, #d4fc79 0%, #96e6a1 100%)', preview: 'linear-gradient(135deg, #d4fc79, #96e6a1)' },
  { id: 'midnight', label: 'Midnight', style: 'linear-gradient(135deg, #0f0c29 0%, #302b63 50%, #24243e 100%)', preview: 'linear-gradient(135deg, #0f0c29, #302b63, #24243e)' },
  { id: 'purple', label: 'Purple Haze', style: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)', preview: 'linear-gradient(135deg, #667eea, #764ba2)' },
  { id: 'peach', label: 'Peach', style: 'linear-gradient(135deg, #fccb90 0%, #d57eeb 100%)', preview: 'linear-gradient(135deg, #fccb90, #d57eeb)' },
  { id: 'steel', label: 'Steel Blue', style: 'linear-gradient(135deg, #2c3e50 0%, #4ca1af 100%)', preview: 'linear-gradient(135deg, #2c3e50, #4ca1af)' },
  { id: 'ember', label: 'Ember', style: 'linear-gradient(135deg, #f83600 0%, #f9d423 100%)', preview: 'linear-gradient(135deg, #f83600, #f9d423)' },
  { id: 'arctic', label: 'Arctic', style: 'linear-gradient(135deg, #e0f2fe 0%, #bae6fd 50%, #e0e7ff 100%)', preview: 'linear-gradient(135deg, #e0f2fe, #bae6fd, #e0e7ff)' },
];

const LS_KEY = 'crm_home_wallpaper';
const LS_TYPE = 'crm_home_wallpaper_type';
const LS_OPACITY = 'crm_home_wallpaper_opacity';

export default function WallpaperModal({ isOpen, onClose, onApply }) {
  const [selected, setSelected] = useState('none');
  const [opacity, setOpacity] = useState(0.18);
  const [customImg, setCustomImg] = useState(null); // base64
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  // Load current saved state on open
  useEffect(() => {
    if (!isOpen) return;
    try {
      const type = localStorage.getItem(LS_TYPE) || 'none';
      const savedOpacity = parseFloat(localStorage.getItem(LS_OPACITY) || '0.18');
      setOpacity(isNaN(savedOpacity) ? 0.18 : savedOpacity);
      if (type === 'custom') {
        const img = localStorage.getItem(LS_KEY);
        setCustomImg(img || null);
        setSelected('custom');
      } else if (type === 'preset') {
        setSelected(localStorage.getItem(LS_KEY) || 'none');
        setCustomImg(null);
      } else {
        setSelected('none');
        setCustomImg(null);
      }
    } catch {}
  }, [isOpen]);

  const handleFileUpload = (e) => {
    setError('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Sirf image files allowed hain (JPG, PNG, WebP)');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Image 5MB se choti honi chahiye');
      return;
    }
    setUploading(true);
    const reader = new FileReader();
    reader.onload = (ev) => {
      setCustomImg(ev.target.result);
      setSelected('custom');
      setUploading(false);
    };
    reader.onerror = () => {
      setError('Image load nahi hui, dobara try karo');
      setUploading(false);
    };
    reader.readAsDataURL(file);
  };

  const handleApply = () => {
    try {
      if (selected === 'none') {
        localStorage.removeItem(LS_KEY);
        localStorage.setItem(LS_TYPE, 'none');
        localStorage.setItem(LS_OPACITY, String(opacity));
      } else if (selected === 'custom' && customImg) {
        localStorage.setItem(LS_KEY, customImg);
        localStorage.setItem(LS_TYPE, 'custom');
        localStorage.setItem(LS_OPACITY, String(opacity));
      } else {
        localStorage.setItem(LS_KEY, selected);
        localStorage.setItem(LS_TYPE, 'preset');
        localStorage.setItem(LS_OPACITY, String(opacity));
      }
      window.dispatchEvent(new CustomEvent('crm_wallpaper_updated'));
      if (onApply) onApply({ type: selected === 'none' ? 'none' : selected === 'custom' ? 'custom' : 'preset', value: selected === 'custom' ? customImg : selected, opacity });
      onClose();
    } catch {
      setError('Wallpaper save nahi hua. localStorage check karo.');
    }
  };

  const handleRemove = () => {
    setSelected('none');
    setCustomImg(null);
    localStorage.removeItem(LS_KEY);
    localStorage.setItem(LS_TYPE, 'none');
    window.dispatchEvent(new CustomEvent('crm_wallpaper_updated'));
    if (onApply) onApply({ type: 'none', value: null, opacity });
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Home Wallpaper"
        className="w-full max-w-[520px] max-h-[90vh] overflow-y-auto flex flex-col rounded-2xl border border-line bg-surface text-ink shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-line">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8.5 h-8.5 rounded-lg bg-indigo-500/15 border border-indigo-500/25 flex items-center justify-center shrink-0 text-indigo-500">
              <Image size={17} />
            </div>
            <div className="min-w-0">
              <h2 className="m-0 text-base font-bold text-ink leading-tight">
                Home Wallpaper
              </h2>
              <p className="m-0 text-xs text-muted">
                Preset ya apni image choose karo
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close wallpaper settings"
            onClick={onClose}
            className="bg-transparent border-0 cursor-pointer p-1.5 rounded-lg text-muted hover:text-ink"
          >
            <X size={20} />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 flex flex-col gap-5">

          {/* Preset Grid */}
          <div>
            <p className="mt-0 mb-2.5 flex items-center gap-1.5 text-xs font-bold text-muted uppercase tracking-wider">
              <Palette size={13} className="text-accent" />
              <span>Preset Themes</span>
            </p>
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-2.5">
              {PRESETS.map(p => (
                <div key={p.id} className="flex flex-col items-center gap-1">
                  <button
                    type="button"
                    onClick={() => { setSelected(p.id); setCustomImg(null); }}
                    title={p.label}
                    className={`relative w-full h-13 rounded-xl cursor-pointer overflow-hidden transition-all ${
                      selected === p.id
                        ? 'border-2 border-accent ring-2 ring-accent/25'
                        : 'border-2 border-line hover:border-line-strong'
                    }`}
                    style={{ background: p.preview }}
                  >
                    {p.isDefault && (
                      <span className="text-[10px] font-bold text-slate-600 absolute inset-0 flex items-center justify-center">
                        Default
                      </span>
                    )}
                    {selected === p.id && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/20">
                        <Check size={16} color="#fff" strokeWidth={3} />
                      </div>
                    )}
                  </button>
                  <span className={`text-[11px] text-center truncate max-w-full ${selected === p.id ? 'text-accent font-bold' : 'text-muted font-medium'}`}>
                    {p.label}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Custom Upload */}
          <div>
            <p className="mt-0 mb-2.5 flex items-center gap-1.5 text-xs font-bold text-muted uppercase tracking-wider">
              <Upload size={13} className="text-accent" />
              <span>Custom Image</span>
            </p>
            <div className="flex flex-wrap gap-3 items-center">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  selected === 'custom'
                    ? 'bg-blue-500/12 border-[1.5px] border-blue-400 text-accent'
                    : 'bg-canvas border-[1.5px] border-dashed border-line-strong text-muted hover:text-ink'
                }`}
              >
                <Upload size={14} />
                {uploading ? 'Uploading...' : customImg ? 'Change Image' : 'Upload Image'}
              </button>
              <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileUpload} />

              {customImg && (
                <div className={`relative w-16 h-10 rounded-lg overflow-hidden shrink-0 border-2 ${selected === 'custom' ? 'border-accent' : 'border-line'}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={customImg} alt="wallpaper preview" className="w-full h-full object-cover" />
                  {selected === 'custom' && (
                    <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                      <Check size={14} color="#fff" strokeWidth={3} />
                    </div>
                  )}
                </div>
              )}
            </div>
            {error && <p className="mt-1.5 mb-0 text-xs text-red-500 font-medium">{error}</p>}
            <p className="mt-1.5 mb-0 text-[11px] text-muted">
              JPG, PNG, WebP — max 5MB. Image localStorage mein save hoti hai.
            </p>
          </div>

          {/* Opacity Slider */}
          {selected !== 'none' && (
            <div>
              <p className="mt-0 mb-2 flex items-center gap-1.5 text-xs font-bold text-muted uppercase tracking-wider tabular-nums">
                <SlidersHorizontal size={13} className="text-accent" />
                <span>Wallpaper Opacity — {Math.round(opacity * 100)}%</span>
              </p>
              <div className="flex items-center gap-3">
                <span className="text-[11px] text-muted">Faint</span>
                <input
                  type="range"
                  min={0.05} max={1} step={0.05}
                  value={opacity}
                  onChange={e => setOpacity(parseFloat(e.target.value))}
                  className="flex-1 accent-[var(--accent-color)] cursor-pointer"
                />
                <span className="text-[11px] text-muted">Full</span>
              </div>
              <div className="mt-2.5 h-9 rounded-lg overflow-hidden border border-line relative bg-canvas">
                <div
                  className="absolute inset-0"
                  style={{
                    background: selected === 'custom' && customImg
                      ? `url(${customImg}) center/cover no-repeat`
                      : (PRESETS.find(p => p.id === selected)?.style || 'var(--bg-primary)'),
                    opacity
                  }}
                />
                <span className="relative z-10 flex items-center justify-center h-full text-xs font-semibold text-ink">
                  Preview
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Footer Buttons */}
        <div className="flex flex-wrap gap-2.5 justify-between items-center px-4 sm:px-6 py-4 border-t border-line bg-canvas">
          <button
            type="button"
            onClick={handleRemove}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-transparent border border-red-500/40 text-red-500 font-semibold text-xs cursor-pointer hover:bg-red-500/10"
          >
            <Trash2 size={14} />
            Remove Wallpaper
          </button>
          <div className="flex gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-surface border border-line text-muted hover:text-ink font-semibold text-xs cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleApply}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover border-0 text-white font-bold text-xs cursor-pointer shadow-sm transition-colors"
            >
              <Check size={14} />
              Apply Wallpaper
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
