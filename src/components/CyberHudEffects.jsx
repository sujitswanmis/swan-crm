'use client';

import { useEffect, useRef } from 'react';
import { CYBER_HUD_THEME_IDS } from '@/config/crmTheme';

const TRACKED_SELECTOR = [
  '.crm-saas-card',
  '.card',
  '[class*="customCard"]',
  '[data-hud-user-card]',
  '[data-hud-um-bar]',
  '[data-hud-command-deck]',
  '[data-hud-pager]',
  '[data-table-view-id] article',
  'tbody tr',
  'button[class*="from-indigo-500/"]',
  'button[class*="from-sky-500/"]',
  'button[class*="from-blue-500/"]',
  'button[class*="from-emerald-500/"]',
  'button[class*="from-teal-500/"]',
  'button[class*="from-amber-500/"]',
  'button[class*="from-orange-500/"]',
  'button[class*="from-rose-500/"]',
  'button[class*="from-violet-500/"]',
  'button[class*="from-slate-500/"]',
  'div[class*="from-indigo-500/"]',
  'div[class*="from-emerald-500/"]',
  'div[class*="from-amber-500/"]',
  'div[class*="from-rose-500/"]',
].join(', ');

const TILT_SELECTOR = [
  '[data-table-view-id] article',
  '[class*="customCard"]',
  'button[class*="from-indigo-500/"]',
  'button[class*="from-sky-500/"]',
  'button[class*="from-blue-500/"]',
  'button[class*="from-emerald-500/"]',
  'button[class*="from-teal-500/"]',
  'button[class*="from-amber-500/"]',
  'button[class*="from-orange-500/"]',
  'button[class*="from-rose-500/"]',
  'button[class*="from-violet-500/"]',
  'button[class*="from-slate-500/"]',
  'div[class*="from-indigo-500/"]',
  'div[class*="from-emerald-500/"]',
  'div[class*="from-amber-500/"]',
  'div[class*="from-rose-500/"]',
].join(', ');

const MAX_SPARK_HOSTS = 3;

const DEFAULT_CANVAS_PALETTE = {
  nodeA: '87, 230, 250',
  nodeB: '180, 163, 255',
  link: '34, 211, 238',
  pulse: '165, 243, 252',
  tether: '103, 232, 249',
};

function readCanvasPalette() {
  if (typeof window === 'undefined') return { ...DEFAULT_CANVAS_PALETTE };
  const styles = window.getComputedStyle(document.documentElement);
  const pick = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
  return {
    nodeA: pick('--hud-canvas-node-a', DEFAULT_CANVAS_PALETTE.nodeA),
    nodeB: pick('--hud-canvas-node-b', DEFAULT_CANVAS_PALETTE.nodeB),
    link: pick('--hud-canvas-link', DEFAULT_CANVAS_PALETTE.link),
    pulse: pick('--hud-canvas-pulse', DEFAULT_CANVAS_PALETTE.pulse),
    tether: pick('--hud-canvas-tether', DEFAULT_CANVAS_PALETTE.tether),
  };
}

function isHudActive() {
  if (typeof document === 'undefined') return false;
  const { classList } = document.documentElement;
  return CYBER_HUD_THEME_IDS.some((id) => classList.contains(id));
}

const MODAL_SELECTOR = '.crm-saas-modal-backdrop, dialog[open], :is([role="dialog"], [role="alertdialog"])[aria-modal="true"]';
const HIDDEN_MODAL_SELECTOR = '[hidden], [aria-hidden="true"], dialog:not([open])';

function isOpenModal(element) {
  return element.isConnected && element.matches(MODAL_SELECTOR) && !element.closest(HIDDEN_MODAL_SELECTOR);
}

function findOpenModal(root) {
  if (isOpenModal(root)) return root;
  if (!root.firstElementChild) return null;
  for (const modal of root.querySelectorAll(MODAL_SELECTOR)) {
    if (!modal.closest(HIDDEN_MODAL_SELECTOR)) return modal;
  }
  return null;
}

function spawnClickSparks(x, y, count) {
  const existing = document.querySelectorAll('.cyber-hud-spark-host');
  if (existing.length >= MAX_SPARK_HOSTS) {
    existing[0].remove();
  }
  const host = document.createElement('div');
  host.className = 'cyber-hud-spark-host';
  host.setAttribute('aria-hidden', 'true');
  host.style.left = `${x}px`;
  host.style.top = `${y}px`;

  for (let i = 0; i < count; i += 1) {
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.25;
    const dist = 26 + Math.random() * 22;
    const spark = document.createElement('span');
    spark.className = 'cyber-hud-spark';
    spark.style.setProperty('--hud-dx', `${Math.cos(angle) * dist}px`);
    spark.style.setProperty('--hud-dy', `${Math.sin(angle) * dist}px`);
    spark.style.setProperty('--hud-rot', `${(angle * 180) / Math.PI}deg`);
    host.appendChild(spark);
  }

  document.body.appendChild(host);
  window.setTimeout(() => {
    if (host.parentNode) host.parentNode.removeChild(host);
  }, 540);
}

export default function CyberHudEffects() {
  const canvasRef = useRef(null);
  const auraRef = useRef(null);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const finePointer = window.matchMedia('(pointer: fine)');
    let activeCleanup = null;

    const startEffects = (page) => {
      if (activeCleanup || !isHudActive() || reducedMotion.matches) return;

      const canvas = canvasRef.current;
      const aura = auraRef.current;
      const ctx = canvas ? canvas.getContext('2d') : null;
      let width = window.innerWidth;
      let height = window.innerHeight;
      let rafCanvas = 0;
      let rafPointer = 0;
      let lastActivity = performance.now();
      let lastSpark = -Infinity;
      let lastFrame = 0;
      let frameTimer = 0;
      let scrollTimer = 0;
      let openModal = findOpenModal(document.body);
      let fps = 30;
      let palette = readCanvasPalette();
      const nodes = [];

      const pointer = { x: width * 0.5, y: height * 0.35, active: false };
      let hoveredEl = null;
      let hoveredTiltEl = null;
      let lastClientX = pointer.x;
      let lastClientY = pointer.y;

      const resize = () => {
        if (!canvas || !ctx) return;
        const oldWidth = width;
        const oldHeight = height;
        width = Math.max(1, window.innerWidth);
        height = Math.max(1, window.innerHeight);
        const mobile = width < 768;
        const tablet = width <= 1024;
        fps = mobile ? 15 : tablet ? 24 : 30;
        const dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1 : 1.5);
        if (mobile && pointer.active) onPointerLeave();
        canvas.width = Math.floor(width * dpr);
        canvas.height = Math.floor(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const count = mobile ? 12 : tablet ? 24 : 38;
        nodes.length = Math.min(nodes.length, count);
        for (const node of nodes) {
          node.x *= width / Math.max(1, oldWidth);
          node.y *= height / Math.max(1, oldHeight);
        }
        while (nodes.length < count) {
          nodes.push({
            x: Math.random() * width, y: Math.random() * height,
            vx: (Math.random() - 0.5) * 13, vy: (Math.random() - 0.5) * 13,
            r: 1 + Math.random() * 1.25,
            alt: nodes.length % 4 === 0,
            phase: Math.random() * Math.PI * 2,
          });
        }
      };

      // Only the decorative mesh is rate limited. Pointer feedback stays independent.
      const scheduleFrame = () => {
        if (!rafCanvas && !scrollTimer && !openModal && !document.hidden && ctx) {
          rafCanvas = window.requestAnimationFrame(drawFrame);
        }
      };
      const stopCanvas = () => {
        window.cancelAnimationFrame(rafCanvas);
        window.clearTimeout(frameTimer);
        rafCanvas = frameTimer = lastFrame = 0;
      };
      // Portals can mount outside .page-content. Check only changed branches
      // until the tracked dialog closes, then look for another open dialog.
      const syncModalState = (records) => {
        if (openModal) {
          if (isOpenModal(openModal)) return;
          openModal = findOpenModal(document.body);
          if (openModal) return;
          delete document.body.dataset.hudModalOpen;
          wake();
          scheduleFrame();
          return;
        }
        for (const record of records) {
          const roots = record.type === 'attributes' ? [record.target] : record.addedNodes;
          for (const root of roots) {
            if (!root.isConnected || root.nodeType !== Node.ELEMENT_NODE) continue;
            openModal = findOpenModal(root);
            if (openModal) break;
          }
          if (!openModal) continue;
          document.body.dataset.hudModalOpen = 'true';
          stopCanvas();
          onPointerLeave();
          break;
        }
      };
      if (openModal) document.body.dataset.hudModalOpen = 'true';
      const modalObserver = new MutationObserver(syncModalState);
      modalObserver.observe(document.body, {
        childList: true,
        subtree: true,
        attributeFilter: ['open', 'role', 'aria-modal', 'hidden', 'aria-hidden'],
      });
      const wake = () => {
        const now = performance.now();
        if (now - lastActivity > 6000) {
          window.clearTimeout(frameTimer);
          scheduleFrame();
        }
        lastActivity = now;
      };
      const drawFrame = (now) => {
        rafCanvas = 0;
        if (!ctx || document.hidden || scrollTimer || openModal) return;
        const idle = now - lastActivity > 6000;
        const elapsed = now - lastFrame;
        if (!idle && lastFrame && elapsed < 1000 / fps - 1) {
          scheduleFrame();
          return;
        }
        const dt = Math.min(elapsed, 180) / 1000;
        lastFrame = now;
        ctx.clearRect(0, 0, width, height);
        const maxLinkDist = width < 768 ? 115 : 155;
        const cursorLinkDist = 210;
        const t = now * 0.0014;

        // Move nodes gently
        for (const n of nodes) {
          n.x += n.vx * dt;
          n.y += n.vy * dt;
          if (n.x < -12) n.x = width + 12;
          else if (n.x > width + 12) n.x = -12;
          if (n.y < -12) n.y = height + 12;
          else if (n.y > height + 12) n.y = -12;

          if (!idle && pointer.active && finePointer.matches) {
            const dx = pointer.x - n.x;
            const dy = pointer.y - n.y;
            const dist = Math.hypot(dx, dy);
            if (dist > 36 && dist < 190) {
              n.x += (dx / dist) * 7 * dt;
              n.y += (dy / dist) * 7 * dt;
            }
          }
        }

        // Draw links + traveling data pulses
        for (let i = 0; i < nodes.length; i += 1) {
          const a = nodes[i];
          for (let j = i + 1; j < nodes.length; j += 1) {
            const b = nodes[j];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            if (dist < maxLinkDist) {
              const alpha = (1 - dist / maxLinkDist) * 0.24;
              ctx.strokeStyle = `rgba(${palette.link}, ${alpha.toFixed(3)})`;
              ctx.lineWidth = 0.85;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();

              // Crisp traveling data packet on select links
              if ((i + j) % 7 === 0) {
                const progress = (t * 0.55 + (i * 0.37)) % 1;
                const px = a.x + (b.x - a.x) * progress;
                const py = a.y + (b.y - a.y) * progress;
                ctx.fillStyle = `rgba(${palette.pulse}, ${(alpha * 3.2).toFixed(3)})`;
                ctx.beginPath();
                ctx.arc(px, py, 1.4, 0, Math.PI * 2);
                ctx.fill();
              }
            }
          }

          // Cursor tether links
          if (!idle && pointer.active && finePointer.matches) {
            const cd = Math.hypot(pointer.x - a.x, pointer.y - a.y);
            if (cd < cursorLinkDist) {
              const alpha = (1 - cd / cursorLinkDist) * 0.48;
              ctx.strokeStyle = `rgba(${palette.tether}, ${alpha.toFixed(3)})`;
              ctx.lineWidth = 1.05;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(pointer.x, pointer.y);
              ctx.stroke();
            }
          }
        }

        // Draw glowing nodes
        for (const n of nodes) {
          const glow = 0.55 + Math.sin(t * 2 + n.phase) * 0.3;
          ctx.fillStyle = `rgba(${n.alt ? palette.nodeB : palette.nodeA}, ${glow.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2);
          ctx.fill();
        }

        if (idle) frameTimer = window.setTimeout(scheduleFrame, 180);
        else scheduleFrame();
      };

      const clearTilt = (el) => {
        if (!el) return;
        el.style.removeProperty('--hud-rx');
        el.style.removeProperty('--hud-ry');
        el.removeAttribute('data-hud-tilting');
      };

      const clearTrack = (el) => {
        if (!el) return;
        el.removeAttribute('data-hud-hot');
        el.style.removeProperty('--hud-mx');
        el.style.removeProperty('--hud-my');
      };

      const flushPointer = () => {
        rafPointer = 0;
        if (aura && finePointer.matches) {
          aura.style.transform = `translate3d(${lastClientX}px, ${lastClientY}px, 0)`;
          aura.style.opacity = '1';
        }
        if (hoveredEl) {
          const rect = hoveredEl.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            hoveredEl.style.setProperty('--hud-mx', `${Math.round(lastClientX - rect.left)}px`);
            hoveredEl.style.setProperty('--hud-my', `${Math.round(lastClientY - rect.top)}px`);
          }
        }
        if (hoveredTiltEl && finePointer.matches) {
          const rect = hoveredTiltEl.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            const nx = (lastClientX - rect.left) / rect.width - 0.5;
            const ny = (lastClientY - rect.top) / rect.height - 0.5;
            hoveredTiltEl.style.setProperty('--hud-ry', `${(nx * 2.2).toFixed(2)}deg`);
            hoveredTiltEl.style.setProperty('--hud-rx', `${(-ny * 2.2).toFixed(2)}deg`);
          }
        }
      };

      const onPointerMove = (event) => {
        if (width < 768 || scrollTimer || openModal || event.pointerType === 'touch' || !finePointer.matches) return;
        if (!page.contains(event.target)) {
          onPointerLeave();
          return;
        }
        wake();
        pointer.x = event.clientX;
        pointer.y = event.clientY;
        pointer.active = true;
        lastClientX = event.clientX;
        lastClientY = event.clientY;

        const target = event.target;
        const nextTrack = target && typeof target.closest === 'function' ? target.closest(TRACKED_SELECTOR) : null;
        if (nextTrack !== hoveredEl) {
          clearTrack(hoveredEl);
          hoveredEl = nextTrack;
          if (hoveredEl) hoveredEl.setAttribute('data-hud-hot', 'true');
        }

        const nextTilt = target.closest?.(TILT_SELECTOR) ?? null;
        if (nextTilt !== hoveredTiltEl) {
          clearTilt(hoveredTiltEl);
          hoveredTiltEl = nextTilt;
          if (hoveredTiltEl) hoveredTiltEl.setAttribute('data-hud-tilting', 'true');
        }

        if (!rafPointer) rafPointer = window.requestAnimationFrame(flushPointer);
      };

      const onPointerLeave = () => {
        window.cancelAnimationFrame(rafPointer);
        rafPointer = 0;
        pointer.active = false;
        if (aura) aura.style.opacity = '0';
        clearTrack(hoveredEl);
        clearTilt(hoveredTiltEl);
        hoveredEl = null;
        hoveredTiltEl = null;
      };

      const onPointerDown = (event) => {
        if (event.button !== 0 || !event.isPrimary || scrollTimer || !page.contains(event.target)) return;
        wake();
        const target = event.target;
        if (!target.closest || target.closest('.column-resizer, [aria-disabled="true"], :disabled')) return;
        if (!target.closest('button, [role="button"], [role="tab"], [data-hud-chip]')) return;
        const now = performance.now();
        if (now - lastSpark < 220) return;
        lastSpark = now;
        spawnClickSparks(event.clientX, event.clientY, fps === 30 ? 7 : fps === 24 ? 5 : 3);
      };

      const onScroll = () => {
        if (!scrollTimer) {
          document.body.dataset.hudScrolling = 'true';
          stopCanvas();
          onPointerLeave();
        }
        window.clearTimeout(scrollTimer);
        scrollTimer = window.setTimeout(() => {
          scrollTimer = 0;
          delete document.body.dataset.hudScrolling;
          wake();
          scheduleFrame();
        }, 150);
      };
      const onVisibilityChange = () => {
        if (document.hidden) {
          stopCanvas();
          onPointerLeave();
        } else {
          wake();
          scheduleFrame();
        }
      };

      document.addEventListener('scroll', onScroll, { passive: true, capture: true });
      window.addEventListener('resize', resize, { passive: true });
      window.addEventListener('pointermove', onPointerMove, { passive: true });
      document.addEventListener('pointerleave', onPointerLeave, { passive: true });
      document.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
      document.addEventListener('visibilitychange', onVisibilityChange);

      resize();
      scheduleFrame();

      const refreshPalette = () => {
        palette = readCanvasPalette();
        if (activeCleanup && !openModal && !scrollTimer && !document.hidden) {
          wake();
          scheduleFrame();
        }
      };

      const variantObserver = new MutationObserver(refreshPalette);
      variantObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

      activeCleanup = () => {
        variantObserver.disconnect();
        modalObserver.disconnect();
        delete document.body.dataset.hudModalOpen;
        delete document.body.dataset.hudScrolling;
        stopCanvas();
        window.clearTimeout(scrollTimer);
        document.removeEventListener('scroll', onScroll, true);
        onPointerLeave();
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('pointerleave', onPointerLeave);
        document.removeEventListener('pointerdown', onPointerDown, { capture: true });
        document.removeEventListener('visibilitychange', onVisibilityChange);
        if (ctx) ctx.clearRect(0, 0, width, height);
        activeCleanup = null;
      };
    };

    // The shell removes data-crm-theme-content on Live Radar. Stop all HUD
    // work there and on unmount instead of checking the route every frame.
    let page = null;
    const syncMode = () => {
      const enabled = isHudActive() && !reducedMotion.matches;
      const nextPage = enabled ? document.querySelector('.page-content') : null;
      if (page !== nextPage || !enabled) {
        activeCleanup?.();
        page = nextPage;
      }
      pageObserver.disconnect();
      if (!enabled) return;
      if (!page) {
        pageObserver.observe(document.body, { childList: true, subtree: true });
        return;
      }
      pageObserver.observe(page, { attributes: true, attributeFilter: ['data-crm-theme-content'] });
      for (let parent = page.parentElement; parent; parent = parent.parentElement) {
        pageObserver.observe(parent, { childList: true });
      }
      if (page.hasAttribute('data-crm-theme-content')) startEffects(page);
      else activeCleanup?.();
    };
    const pageObserver = new MutationObserver(() => {
      if (!page?.isConnected || page.hasAttribute('data-crm-theme-content') !== Boolean(activeCleanup)) syncMode();
    });
    syncMode();
    const observer = new MutationObserver(syncMode);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    const onMotionChange = () => syncMode();
    if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', onMotionChange);

    return () => {
      observer.disconnect();
      pageObserver.disconnect();
      if (reducedMotion.removeEventListener) reducedMotion.removeEventListener('change', onMotionChange);
      if (activeCleanup) activeCleanup();
    };
  }, []);

  return (
    <>
      <canvas
        ref={canvasRef}
        id="cyber-hud-canvas"
        aria-hidden="true"
        className="cyber-hud-canvas"
      />
      <div
        ref={auraRef}
        id="cyber-hud-aura"
        aria-hidden="true"
        className="cyber-hud-aura"
      />
    </>
  );
}
