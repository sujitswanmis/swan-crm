'use client';

import { useEffect, useRef } from 'react';

const INTERACTIVE_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);

function hasHorizontalScrollableAncestor(target) {
  let el = target;
  while (el && el !== document.body && el !== document.documentElement) {
    try {
      if (el.nodeType === 1) {
        if (INTERACTIVE_TAGS.has(el.tagName) || el.isContentEditable) {
          return true;
        }
        if (
          el.matches?.('[role="dialog"], .modal, .softphone-widget, [data-no-drawer-swipe], [data-draggable]')
        ) {
          return true;
        }
        if (el.scrollWidth > el.clientWidth + 6) {
          const style = window.getComputedStyle(el);
          if (style && (style.overflowX === 'auto' || style.overflowX === 'scroll')) {
            return true;
          }
        }
      }
    } catch {}
    el = el.parentElement;
  }
  return false;
}

/**
 * Enables native-feeling mobile drawer swipe gestures (`<= 1024px` matching `.sidebar` CSS):
 * Swipe inward from the chosen edge to open, outward on the drawer or overlay to close.
 */
export function useMobileSidebarSwipe({
  sidebarRef,
  side = 'left',
  isOpen,
  onOpen,
  onClose,
  maxViewportWidth = 1024,
  edgeStartPx = 92,
  swipeThresholdPx = 48
}) {
  const gestureRef = useRef({
    active: false,
    mode: null, // 'open' | 'close'
    dragging: false,
    startX: 0,
    startY: 0,
    startTime: 0,
    lastX: 0,
    lastY: 0
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !['left', 'right'].includes(side)) return undefined;
    const direction = side === 'right' ? -1 : 1;

    const resetInlineDrawerStyle = () => {
      const { aside, overlay } = gestureRef.current;
      if (aside) {
        aside.removeAttribute('data-swiping');
        aside.style.removeProperty('--drawer-offset');
        overlay?.removeAttribute('data-swiping');
        overlay?.style.removeProperty('--drawer-opacity');
        gestureRef.current.aside = null;
        gestureRef.current.overlay = null;
      }
    };

    const clearGesture = () => {
      gestureRef.current.active = false;
      gestureRef.current.mode = null;
      gestureRef.current.dragging = false;
      resetInlineDrawerStyle();
    };

    const onTouchStart = (e) => {
      if (window.innerWidth > maxViewportWidth || e.touches.length !== 1) {
        clearGesture();
        return;
      }

      const touch = e.touches[0];
      const target = e.target;
      if (!target || hasHorizontalScrollableAncestor(target)) {
        clearGesture();
        return;
      }

      if (!isOpen) {
        if ((side === 'right' ? window.innerWidth - touch.clientX : touch.clientX) > edgeStartPx) {
          clearGesture();
          return;
        }
        gestureRef.current = {
          active: true,
          mode: 'open',
          dragging: false,
          startX: touch.clientX,
          startY: touch.clientY,
          startTime: Date.now(),
          lastX: touch.clientX,
          lastY: touch.clientY
        };
      } else {
        const aside = sidebarRef?.current;
        const inSidebar = Boolean(aside && aside.contains(target));
        const inOverlay = Boolean(target.classList?.contains('sidebar-overlay'));
        if (!inSidebar && !inOverlay) {
          clearGesture();
          return;
        }
        gestureRef.current = {
          active: true,
          mode: 'close',
          dragging: false,
          startX: touch.clientX,
          startY: touch.clientY,
          startTime: Date.now(),
          lastX: touch.clientX,
          lastY: touch.clientY
        };
      }
    };

    const onTouchMove = (e) => {
      const g = gestureRef.current;
      if (!g.active || e.touches.length !== 1 || window.innerWidth > maxViewportWidth) return;

      const touch = e.touches[0];
      const dx = (touch.clientX - g.startX) * direction;
      const dy = touch.clientY - g.startY;
      g.lastX = touch.clientX;
      g.lastY = touch.clientY;

      if (!g.dragging) {
        if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
        if (Math.abs(dy) >= Math.abs(dx) * 0.9) {
          clearGesture();
          return;
        }
        if (g.mode === 'open' && dx <= 0) {
          clearGesture();
          return;
        }
        if (g.mode === 'close' && dx >= 0) {
          clearGesture();
          return;
        }
        const aside = sidebarRef?.current;
        if (!aside) return clearGesture();
        g.aside = aside;
        g.width = aside.getBoundingClientRect().width;
        if (!g.width) return clearGesture();
        const overlay = aside.previousElementSibling;
        g.overlay = overlay?.classList.contains('sidebar-overlay') ? overlay : null;
        aside.setAttribute('data-swiping', '');
        g.overlay?.setAttribute('data-swiping', '');
        g.dragging = true;
      }

      const offset = Math.min(0, Math.max(-g.width, dx - (g.mode === 'open' ? g.width : 0)));
      g.aside.style.setProperty('--drawer-offset', `${offset * direction}px`);
      g.overlay?.style.setProperty('--drawer-opacity', String(1 + offset / g.width));
    };

    const onTouchEnd = () => {
      const g = gestureRef.current;
      if (!g.active) return;

      const wasDragging = g.dragging;
      const mode = g.mode;
      const dx = (g.lastX - g.startX) * direction;
      const dy = g.lastY - g.startY;
      const elapsed = Math.max(1, Date.now() - g.startTime);
      const velocityX = dx / elapsed;

      clearGesture();
      if (!wasDragging || window.innerWidth > maxViewportWidth) return;

      const horizontalDominant = Math.abs(dx) > Math.abs(dy) * 1.15;
      if (!horizontalDominant) return;

      if (mode === 'open' && (dx >= swipeThresholdPx || (velocityX >= 0.35 && dx >= 26))) {
        onOpen?.();
      } else if (mode === 'close' && (dx <= -swipeThresholdPx || (velocityX <= -0.35 && dx <= -26))) {
        onClose?.();
      }
    };

    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchmove', onTouchMove, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    document.addEventListener('touchcancel', clearGesture, { passive: true });

    return () => {
      clearGesture();
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', clearGesture);
    };
  }, [sidebarRef, side, isOpen, onOpen, onClose, maxViewportWidth, edgeStartPx, swipeThresholdPx]);
}
