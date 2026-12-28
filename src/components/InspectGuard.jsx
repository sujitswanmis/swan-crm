'use client';

import { useEffect } from 'react';

/**
 * Browser Right-Click & Inspect Deterrent Guard
 * ----------------------------------------------------------------------------
 * - Blocks right-click context menu (Inspect, View page source, Save as)
 * - Blocks DevTools & source-view shortcuts (F12, Ctrl/Cmd+Shift+I/J/C, Ctrl/Cmd+U/S)
 * - Leaves normal typing & copy/paste (Ctrl/Cmd+C/V/X/A/Z) 100% unaffected
 * - No viewport outerWidth/outerHeight overlay heuristic (avoids false positives
 *   under browser zoom, DPI scaling, or sidebars)
 * - Exempts Master Admin users automatically for debugging & support
 */
export default function InspectGuard({ isMasterAdmin = false, enabled = true }) {
  const active = Boolean(enabled && !isMasterAdmin);

  useEffect(() => {
    if (!active || typeof window === 'undefined') {
      return;
    }

    const handleContextMenu = (e) => {
      e.preventDefault();
    };

    const handleKeyDown = (e) => {
      const key = String(e.key || '').toLowerCase();
      const ctrlOrMeta = Boolean(e.ctrlKey || e.metaKey);

      // Block F12
      if (e.key === 'F12' || e.keyCode === 123) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      // Block Ctrl+Shift+I/J/C (Windows/Linux) and Cmd+Opt+I/J/C (macOS)
      if ((e.ctrlKey && e.shiftKey) || (e.metaKey && e.altKey)) {
        if (key === 'i' || key === 'j' || key === 'c') {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
      }

      // Block Ctrl/Cmd+U (View Source) and Ctrl/Cmd+S (Save Page)
      if (ctrlOrMeta && !e.shiftKey && !e.altKey && (key === 'u' || key === 's')) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    document.addEventListener('contextmenu', handleContextMenu, true);
    window.addEventListener('keydown', handleKeyDown, true);

    return () => {
      document.removeEventListener('contextmenu', handleContextMenu, true);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [active]);

  return null;
}
