'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Check, X, Search, GripVertical, ChevronUp, ChevronDown, RotateCcw } from 'lucide-react';

export default function ColumnSelectorModal({
  isOpen,
  onClose,
  columns = [], // Array of { key: string, label: string }
  visibleColumns = [], // Array of keys
  onApply,
  onReset
}) {
  const [draftVisible, setDraftVisible] = useState(visibleColumns);
  const [draftOrder, setDraftOrder] = useState(columns);
  const [searchTerm, setSearchTerm] = useState('');
  const [draggedIndex, setDraggedIndex] = useState(null);
  const [dragOverIndex, setDragOverIndex] = useState(null);
  const [alignment, setAlignment] = useState('left');
  const modalRef = useRef(null);
  const prevIsOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen && modalRef.current) {
      const parentRect = modalRef.current.parentElement?.getBoundingClientRect();
      if (parentRect && typeof window !== 'undefined') {
        if (window.innerWidth - parentRect.left < 340) {
          setAlignment('right');
        } else {
          setAlignment('left');
        }
      }
    }
  }, [isOpen]);

  // Keep latest props in refs to avoid capturing stale values on open
  const visibleColumnsRef = useRef(visibleColumns);
  visibleColumnsRef.current = visibleColumns;
  const columnsRef = useRef(columns);
  columnsRef.current = columns;

  // Sync with props ONLY when the modal transitions from closed to open.
  // This guarantees that background realtime updates from other agents will NEVER reset the user's active selections!
  useEffect(() => {
    if (isOpen && !prevIsOpenRef.current) {
      setDraftVisible(visibleColumnsRef.current || []);
      setDraftOrder(columnsRef.current || []);
      setSearchTerm('');
    }
    prevIsOpenRef.current = isOpen;
  }, [isOpen]);

  // Close on outside click
  useEffect(() => {
    const handleOutside = (e) => {
      if (modalRef.current && !modalRef.current.contains(e.target)) {
        onClose();
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutside);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isAllSelected = draftOrder.length > 0 && draftOrder.every(col => draftVisible.includes(col.key));
  const isSomeSelected = draftOrder.some(col => draftVisible.includes(col.key)) && !isAllSelected;

  const handleToggleAll = () => {
    if (isAllSelected) {
      setDraftVisible([]);
    } else {
      setDraftVisible(draftOrder.map(c => c.key));
    }
  };

  const handleToggleColumn = (key) => {
    setDraftVisible(prev =>
      prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]
    );
  };

  // Drag and Drop handlers
  const handleDragStart = (e, index) => {
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', index);
  };

  const handleDragOver = (e, index) => {
    e.preventDefault();
    try {
      e.dataTransfer.dropEffect = 'move';
      if (typeof dragOverIndex !== 'undefined' && dragOverIndex !== index) {
        if (typeof setDragOverIndex === 'function') setDragOverIndex(index);
      }
    } catch (err) {
      // Defensive fallback
    }
  };

  const handleDrop = (e, targetIndex) => {
    e.preventDefault();
    try {
      if (draggedIndex === null || draggedIndex === targetIndex) {
        setDraggedIndex(null);
        if (typeof setDragOverIndex === 'function') setDragOverIndex(null);
        return;
      }

      const updated = [...draftOrder];
      const [movedItem] = updated.splice(draggedIndex, 1);
      updated.splice(targetIndex, 0, movedItem);

      setDraftOrder(updated);
      setDraggedIndex(null);
      if (typeof setDragOverIndex === 'function') setDragOverIndex(null);
    } catch (err) {
      setDraggedIndex(null);
      if (typeof setDragOverIndex === 'function') setDragOverIndex(null);
    }
  };

  const handleDragEnd = () => {
    setDraggedIndex(null);
    if (typeof setDragOverIndex === 'function') setDragOverIndex(null);
  };

  // Move Up / Down
  const handleMove = (index, direction) => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= draftOrder.length) return;

    const updated = [...draftOrder];
    const [movedItem] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, movedItem);
    setDraftOrder(updated);
  };

  const handleApply = () => {
    if (onApply) {
      onApply(draftVisible, draftOrder);
    }
    onClose();
  };

  const filteredColumns = draftOrder.filter(col =>
    col.label.toLowerCase().includes(searchTerm.toLowerCase()) ||
    col.key.toLowerCase().includes(searchTerm.toLowerCase())
  );

  return (
    <div
      ref={modalRef}
      className={`crm-saas-modal absolute top-full mt-1.5 w-[320px] max-w-[90vw] max-h-[min(540px,calc(100vh-130px))] z-[99999] flex flex-col overflow-hidden ${
        alignment === 'right' ? 'right-0 left-auto' : 'left-0 right-auto'
      }`}
    >
      {/* Header matching Image 1 */}
      <div className="px-4 py-3 border-b border-solid border-line flex items-center justify-between bg-surface">
        <label className="flex items-center gap-2.5 cursor-pointer m-0 select-none">
          <input
            type="checkbox"
            checked={isAllSelected}
            ref={el => {
              if (el) el.indeterminate = isSomeSelected;
            }}
            onChange={handleToggleAll}
            className="w-[1.1rem] h-[1.1rem] accent-accent cursor-pointer border border-solid border-line-strong"
          />
          <span className="font-bold text-base text-ink">
            Columns
          </span>
        </label>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="bg-transparent border-0 text-accent hover:text-accent-hover hover:bg-raised rounded-md cursor-pointer text-sm font-medium px-2 py-1 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="crm-saas-btn-primary border-0 px-3.5 py-1.5 cursor-pointer text-[0.85rem]"
          >
            Apply
          </button>
        </div>
      </div>

      {/* Column Search Bar */}
      <div className="px-3 py-2 border-b border-solid border-line bg-raised">
        <div className="relative flex items-center">
          <Search size={14} className="absolute left-2 text-muted pointer-events-none" />
          <input
            type="text"
            placeholder="Search column..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="crm-saas-input w-full py-1.5 pr-7 pl-7 text-xs border border-solid"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-1.5 bg-transparent border-0 cursor-pointer text-muted hover:text-ink p-0.5 flex items-center transition-colors"
            >
              <X size={12} />
            </button>
          )}
        </div>
      </div>

      {/* Columns List with Drag & Drop */}
      <div className="flex-1 overflow-y-auto p-1.5 flex flex-col gap-0.5">
        {filteredColumns.map((col, index) => {
          const originalIndex = draftOrder.findIndex(c => c.key === col.key);
          const isChecked = draftVisible.includes(col.key);
          const isBeingDragged = draggedIndex === originalIndex;
          const isDragOver = typeof dragOverIndex !== 'undefined' && dragOverIndex === originalIndex;

          return (
            <div
              key={col.key}
              draggable={!searchTerm}
              onDragStart={e => handleDragStart(e, originalIndex)}
              onDragOver={e => handleDragOver(e, originalIndex)}
              onDrop={e => handleDrop(e, originalIndex)}
              onDragEnd={handleDragEnd}
              className={`flex items-center justify-between px-2.5 py-2 rounded-md border transition-colors ${
                searchTerm ? 'cursor-pointer' : 'cursor-grab'
              } ${
                isBeingDragged
                  ? 'opacity-50 bg-accent/15 border-solid border-transparent'
                  : isDragOver
                  ? 'bg-accent/15 border-dashed border-accent'
                  : isChecked
                  ? 'bg-accent/10 hover:bg-raised border-solid border-transparent'
                  : 'bg-transparent hover:bg-raised border-solid border-transparent'
              }`}
            >
              {/* Left Checkbox + Label */}
              <label className="flex items-center gap-2.5 cursor-pointer flex-1 min-w-0 select-none m-0">
                <input
                  type="checkbox"
                  checked={isChecked}
                  onChange={() => handleToggleColumn(col.key)}
                  className="w-[1.05rem] h-[1.05rem] accent-accent cursor-pointer shrink-0 border border-solid border-line-strong"
                />
                <span
                  className={`text-sm truncate ${
                    isChecked ? 'text-ink font-semibold' : 'text-muted font-normal'
                  }`}
                  title={col.label}
                >
                  {col.label}
                </span>
              </label>

              {/* Push & Keep Controls (Move Up/Down & Grip) */}
              {!searchTerm && (
                <div className="reorder-controls flex items-center gap-0.5 opacity-70 hover:opacity-100 transition-opacity">
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleMove(originalIndex, 'up'); }}
                    disabled={originalIndex === 0}
                    className="bg-transparent border-0 p-0.5 text-muted hover:text-ink rounded transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed flex items-center"
                    title="Push Up"
                  >
                    <ChevronUp size={13} />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); handleMove(originalIndex, 'down'); }}
                    disabled={originalIndex === draftOrder.length - 1}
                    className="bg-transparent border-0 p-0.5 text-muted hover:text-ink rounded transition-colors cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed flex items-center"
                    title="Push Down"
                  >
                    <ChevronDown size={13} />
                  </button>
                  <GripVertical size={13} className="text-muted cursor-grab ml-0.5" />
                </div>
              )}
            </div>
          );
        })}

        {filteredColumns.length === 0 && (
          <div className="p-6 text-center text-xs text-muted">
            No columns match "{searchTerm}"
          </div>
        )}
      </div>

      {/* Footer Reset Order */}
      {onReset && (
        <div className="px-3 py-2 border-t border-solid border-line flex items-center justify-between bg-raised">
          <button
            type="button"
            onClick={() => {
              if (onReset) onReset();
              onClose();
            }}
            className="bg-transparent border-0 text-rose-600 dark:text-rose-400 hover:underline cursor-pointer text-xs font-semibold flex items-center gap-1 p-0"
          >
            <RotateCcw size={12} /> Reset to Default
          </button>
          <span className="text-xs text-muted tabular-nums">
            {draftVisible.length} of {draftOrder.length} visible
          </span>
        </div>
      )}
    </div>
  );
}
