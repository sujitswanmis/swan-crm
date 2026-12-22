'use client';

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { Search, ChevronDown, Check, X, Package, Tag, IndianRupee } from 'lucide-react';

export default function SearchableProductSelect({
  products = [],
  value = '',
  onChange = () => {},
  onSelectNext = null,
  placeholder = 'Click to search and select product...',
  disabled = false,
  required = false,
  showPrice = true,
  className = '',
  style,
  triggerStyle
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  // Normalize products to uniform objects
  const normalizedProducts = useMemo(() => {
    if (!Array.isArray(products)) return [];
    return products.map(p => {
      if (typeof p === 'string') {
        return { id: p, name: p, price: 0, sku: '' };
      }
      return {
        id: p.id || p.sku || p.name,
        name: p.name || '',
        sku: p.sku || '',
        category: p.category || '',
        sub_category: p.sub_category || '',
        price: p.price != null && p.price !== '' ? Number(p.price) : null,
        uom: p.uom || 'Units',
        description: p.description || ''
      };
    });
  }, [products]);

  // Find currently selected product object (handles string name, SKU, or object value)
  const currentSelected = useMemo(() => {
    if (!value) return null;
    const valStr = typeof value === 'string'
      ? value.trim()
      : (typeof value === 'object' ? (value.name || value.id || value.sku || '').trim() : String(value).trim());
    if (!valStr) return null;

    const match = normalizedProducts.find(p =>
      p.name?.toLowerCase() === valStr.toLowerCase() ||
      p.id?.toLowerCase() === valStr.toLowerCase() ||
      (p.sku && p.sku.toLowerCase() === valStr.toLowerCase())
    );

    if (match) return match;
    if (typeof value === 'object' && value.name) return value;
    return { name: valStr };
  }, [normalizedProducts, value]);

  // Close on outside click
  useEffect(() => {
    const handleOutsideClick = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
        setSearchTerm('');
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Auto focus search input when opened
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
        searchInputRef.current?.select?.();
      }, 30);
    } else {
      setSearchTerm('');
    }
  }, [isOpen]);

  // Multi-token search filter across name, sku, category, specs
  const filteredProducts = useMemo(() => {
    if (!searchTerm.trim()) {
      return normalizedProducts;
    }

    const tokens = searchTerm.trim().toLowerCase().split(/\s+/).filter(Boolean);

    return normalizedProducts.filter(p => {
      const searchTarget = [
        p.name,
        p.sku,
        p.category,
        p.sub_category,
        p.description
      ].filter(Boolean).join(' ').toLowerCase();

      return tokens.every(token => searchTarget.includes(token));
    });
  }, [normalizedProducts, searchTerm]);

  // Reset highlight index when filtered list changes
  useEffect(() => {
    setHighlightedIndex(0);
  }, [filteredProducts.length, searchTerm]);

  // Scroll active item into view
  useEffect(() => {
    if (isOpen && listRef.current) {
      const activeEl = listRef.current.children[highlightedIndex];
      if (activeEl && typeof activeEl.scrollIntoView === 'function') {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [highlightedIndex, isOpen]);

  const handleSelectProduct = useCallback((prod) => {
    if (!prod) return;
    onChange(prod);
    setIsOpen(false);
    setSearchTerm('');
    if (typeof onSelectNext === 'function') {
      setTimeout(() => onSelectNext(), 60);
    }
  }, [onChange, onSelectNext]);

  // Keyboard navigation inside search input
  const handleKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev < filteredProducts.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex(prev => (prev > 0 ? prev - 1 : filteredProducts.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredProducts[highlightedIndex]) {
        handleSelectProduct(filteredProducts[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setSearchTerm('');
    }
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full min-w-0 ${className}`.trim()}
      style={style}
    >
      {/* Trigger Bar: Always clear, readable, and clickable */}
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={() => {
          if (!disabled) setIsOpen(prev => !prev);
        }}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown')) {
            e.preventDefault();
            setIsOpen(true);
          }
        }}
        className={`flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-solid transition-all box-border ${
          isOpen
            ? 'border-accent ring-[3px] ring-accent/15'
            : 'border-line-strong hover:border-accent/60'
        } ${disabled ? 'bg-canvas opacity-65 cursor-not-allowed' : 'bg-surface cursor-pointer'}`}
        style={triggerStyle}
      >
        <div className="flex-1 min-w-0 flex items-center gap-2">
          <Package
            size={16}
            className={`shrink-0 ${isOpen ? 'text-accent' : 'text-muted'}`}
          />

          {currentSelected?.name ? (
            <div className="flex items-center gap-2 min-w-0 flex-1 flex-nowrap">
              <span
                title={currentSelected.name}
                className="text-[13.5px] font-semibold text-ink truncate flex-1"
              >
                {currentSelected.name}
              </span>

              {currentSelected.sku && (
                <span
                  title={`SKU: ${currentSelected.sku}`}
                  className="shrink-0 text-[11px] font-bold px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-600 dark:text-sky-400 border border-solid border-sky-500/25 whitespace-nowrap"
                >
                  {currentSelected.sku}
                </span>
              )}
            </div>
          ) : (
            <span className="text-[13.5px] text-muted truncate">
              {placeholder}
            </span>
          )}
        </div>

        {/* Right Action: Clean Search Trigger */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div
            title="Click to search or change product"
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-semibold border border-solid transition-colors ${
              isOpen
                ? 'bg-accent text-white border-accent'
                : 'bg-accent/10 text-accent border-accent/25'
            }`}
          >
            <Search size={11} />
            <span>Search</span>
            <ChevronDown
              size={11}
              className={`transition-transform duration-150 ${isOpen ? 'rotate-180' : ''}`}
            />
          </div>
        </div>
      </div>

      {/* Floating Popover with Dedicated Search Bar & Live Results */}
      {isOpen && (
        <div className="crm-saas-card absolute top-[calc(100%+5px)] left-0 right-0 z-[1050] bg-surface border border-solid border-line-strong rounded-xl shadow-2xl max-h-[320px] flex flex-col overflow-hidden">
          {/* Dedicated Search Input Bar at top */}
          <div className="px-3 py-2.5 bg-canvas border-b border-solid border-line flex items-center gap-2">
            <Search size={16} className="text-accent shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={`Search ${normalizedProducts.length} products by name, SKU, series or model...`}
              className="flex-1 min-w-0 border-0 outline-none bg-transparent text-[13.5px] font-semibold text-ink py-0.5 m-0 placeholder:text-muted"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  searchInputRef.current?.focus();
                }}
                className="bg-raised hover:bg-surface-subtle border-0 rounded-full p-1 cursor-pointer text-muted hover:text-ink inline-flex items-center justify-center transition-colors"
              >
                <X size={12} />
              </button>
            )}
          </div>

          {/* Subheader Counter / Tip */}
          <div className="flex justify-between items-center px-3.5 py-1.5 bg-raised/60 border-b border-solid border-line text-[11px] text-muted">
            <span>
              {filteredProducts.length === 0
                ? 'No matching products'
                : `Showing all ${filteredProducts.length} products`}
            </span>
            <span className="text-[10.5px] text-muted/80">
              Use ↑↓ to navigate • Enter to select
            </span>
          </div>

          {/* Scrollable Products List */}
          <div
            ref={listRef}
            className="overflow-y-auto max-h-[260px] py-1"
          >
            {filteredProducts.length === 0 ? (
              <div className="py-6 px-4 text-center text-muted text-[13px]">
                <Package size={26} className="mx-auto mb-1.5 opacity-40" />
                <div className="font-semibold text-ink">No products found matching &quot;{searchTerm}&quot;</div>
                <div className="text-xs mt-1">Try searching with a shorter keyword or model code</div>
              </div>
            ) : (
              filteredProducts.map((prod, index) => {
                const isSelected = prod.name === currentSelected?.name;
                const isHighlighted = index === highlightedIndex;

                return (
                  <div
                    key={prod.id || `${prod.name}-${index}`}
                    onMouseEnter={() => setHighlightedIndex(index)}
                    onClick={() => handleSelectProduct(prod)}
                    className={`flex items-center justify-between gap-3 px-3.5 py-2 cursor-pointer transition-colors border-y-0 border-r-0 border-l-[3.5px] border-solid ${
                      isHighlighted
                        ? 'bg-accent/10 border-l-accent'
                        : isSelected
                        ? 'bg-emerald-500/8 border-l-emerald-500'
                        : 'bg-transparent border-l-transparent hover:bg-canvas'
                    }`}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span
                          className={`text-[13px] ${
                            isSelected ? 'font-bold text-emerald-600 dark:text-emerald-400' : 'font-semibold text-ink'
                          }`}
                        >
                          {prod.name}
                        </span>

                        {prod.sku && (
                          <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded bg-sky-500/12 text-sky-600 dark:text-sky-400 border border-solid border-sky-500/25">
                            {prod.sku}
                          </span>
                        )}

                        {prod.category && (
                          <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-raised text-muted">
                            {prod.category}
                          </span>
                        )}
                      </div>

                      {prod.description && (
                        <div className="text-[11.5px] text-muted mt-0.5 truncate">
                          {prod.description}
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      {showPrice && (
                        prod.price != null && prod.price !== '' ? (
                          <div className="text-[13.5px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                            ₹{Number(prod.price).toLocaleString('en-IN')}
                          </div>
                        ) : (
                          <div className="text-xs text-muted">
                            --
                          </div>
                        )
                      )}
                      {isSelected && (
                        <span className="inline-flex items-center gap-0.5 text-[10.5px] text-emerald-600 dark:text-emerald-400 font-bold">
                          <Check size={11} /> Selected
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
