'use client';

import { useEffect, useRef } from 'react';

const SIDEBAR_WIDTH_PX = 280;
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
 * - Swipe left-to-right from the left edge zone to open the drawer.
 * - Swipe right-to-left anywhere on the drawer or overlay to close it.
 */
export function useMobileSidebarSwipe({
  sidebarRef,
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
    if (typeof window === 'undefined') return undefined;

    const resetInlineDrawerStyle = () => {
      const aside = sidebarRef?.current;
      if (aside) {
        aside.style.transition = '';
        aside.style.left = '';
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
        if (touch.clientX > edgeStartPx) {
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
      const dx = touch.clientX - g.startX;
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
        g.dragging = true;
      }

      const aside = sidebarRef?.current;
      if (aside) {
        aside.style.transition = 'none';
        if (g.mode === 'open') {
          const nextLeft = Math.min(0, Math.max(-SIDEBAR_WIDTH_PX, -SIDEBAR_WIDTH_PX + Math.max(0, dx)));
          aside.style.left = `${nextLeft}px`;
        } else {
          const nextLeft = Math.min(0, Math.max(-SIDEBAR_WIDTH_PX, Math.min(0, dx)));
          aside.style.left = `${nextLeft}px`;
        }
      }
    };

    const onTouchEnd = () => {
      const g = gestureRef.current;
      if (!g.active) return;

      const wasDragging = g.dragging;
      const mode = g.mode;
      const dx = g.lastX - g.startX;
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
      resetInlineDrawerStyle();
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchmove', onTouchMove);
      document.removeEventListener('touchend', onTouchEnd);
      document.removeEventListener('touchcancel', clearGesture);
    };
  }, [sidebarRef, isOpen, onOpen, onClose, maxViewportWidth, edgeStartPx, swipeThresholdPx]);
}
