'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronDown, ChevronRight, GripVertical, LayoutGrid, Search, Star, X } from 'lucide-react';
import SidebarSubmenu from './SidebarSubmenu';
import styles from './TopNavigation.module.css';

const hasClass = (node, name) => node?.props?.className?.split(/\s+/).includes(name);

function labelText(children) {
  let text = '';
  React.Children.forEach(children, child => {
    if (typeof child === 'string' || typeof child === 'number') text += child;
    else if (React.isValidElement(child) && !child.props['aria-hidden'] && !hasClass(child, 'rounded-full')) {
      text += labelText(child.props.children);
    }
  });
  return text.replace(/\s+/g, ' ').trim();
}

function collectPages(children, app, pages) {
  React.Children.forEach(children, node => {
    if (!React.isValidElement(node)) return;
    if (node.type !== 'button') {
      collectPages(node.props.children, app, pages);
      return;
    }
    if (!hasClass(node, 'submenu-item') || node.props.disabled || !node.props.onClick) return;
    const label = labelText(node.props.children).replace(/^[\p{Extended_Pictographic}\uFE0F\u200D\s]+/u, '');
    if (!label) return;
    pages.push({
      id: JSON.stringify([app.group, app.label, node.key, label]),
      label, parent: app.label, icon: app.icon, button: node,
    });
  });
}

// Index the already-filtered React menu. Storage contains only lookup keys,
// never destinations or permission decisions. Each action comes from this render.
function indexMenu(children) {
  const apps = [];
  function visit(nodes, group) {
    React.Children.forEach(nodes, node => {
      if (!React.isValidElement(node)) return;
      const wrapped = node.type === SidebarSubmenu;
      if (wrapped || hasClass(node, 'nav-item')) {
        const parts = wrapped ? React.Children.toArray(node.props.children) : [node];
        const button = parts.find(part => hasClass(part, 'nav-item'));
        if (!button?.props.title || button.props.disabled || !button.props.onClick) return;
        const label = button.props.title;
        const icon = React.Children.toArray(button.props.children).find(part => hasClass(part, 'nav-icon-badge'));
        const app = { id: JSON.stringify([group, label]), group, label, icon, button, node, pages: [] };
        const submenu = parts.find(part => hasClass(part, 'submenu-list'));
        if (submenu) collectPages(submenu.props.children, app, app.pages);
        if (!submenu || app.pages.length) apps.push(app);
        return;
      }
      if (node.type === 'button') return;
      const nested = node.props.children;
      const category = React.Children.toArray(nested).find(part => hasClass(part, 'category-header'));
      visit(nested, category ? labelText(category.props.children) : group);
    });
  }
  visit(children, 'Workspace');
  return apps;
}

function readFavourites(key) {
  if (!key) return [];
  try {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(saved) ? [...new Set(saved.filter(id => typeof id === 'string'))] : [];
  } catch {
    return [];
  }
}

const MOBILE_LIMIT = 4;

function AppPicker({ apps, pins, toggle, reset, close, anchor, panelId, temporary, mobile, initialApp }) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(initialApp);
  const [favouritesOnly, setFavouritesOnly] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const panel = useRef(null);
  const input = useRef(null);
  const openedAt = useRef(0);
  const current = apps.find(app => app.id === selected);
  const query = search.trim().toLowerCase();
  const saved = new Set(pins.map(item => item.id));

  useEffect(() => {
    openedAt.current = performance.now();
    const dismiss = event => {
      if (!panel.current?.contains(event.target) && !anchor.current?.contains(event.target)) close(false);
    };
    (mobile ? panel : input).current?.focus({ preventScroll: true });
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [anchor, close, mobile]);

  const groups = new Map();
  function add(group, entry) {
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(entry);
  }
  if (query) {
    const words = query.split(/\s+/);
    const matches = text => words.every(word => text.toLowerCase().includes(word));
    for (const app of apps) {
      if (matches(app.label)) add('Apps', app);
      for (const page of app.pages) {
        if (matches(app.label + ' ' + page.label)) add('Pages', page);
      }
    }
  } else if (current) {
    current.pages.forEach(page => add('Pages', page));
  } else if (favouritesOnly) {
    pins.forEach(item => add('Favourites', item));
  } else {
    apps.forEach(app => add(app.group, app));
  }

  function browse(id, favourites) {
    setSearch('');
    setSelected(id);
    setFavouritesOnly(favourites);
    setConfirmReset(false);
    (mobile ? panel : input).current?.focus({ preventScroll: true });
  }

  function open(item, event) {
    if (item.pages?.length) {
      browse(item.id, favouritesOnly);
      return;
    }
    close(true);
    item.button.props.onClick(event);
  }

  function resetBar() {
    reset();
    browse(null, false);
  }

  // A rapid second tap can land on a star as the sheet slides over All Apps.
  function guardLauncherTap(event) {
    if (!event.detail || performance.now() - openedAt.current > 450) return;
    const rect = anchor.current?.getBoundingClientRect();
    if (rect && event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  const favouritesTab = (
    <button type="button" className={styles.tab} aria-pressed={favouritesOnly && !current && !query}
      onClick={() => browse(null, !favouritesOnly || Boolean(query || current))}>
      <Star size={15} /> Favourites {mobile
        ? <span className={styles.pinCount} aria-live="polite">{pins.length}/{MOBILE_LIMIT}</span>
        : `(${pins.length})`}
    </button>
  );

  return createPortal(
    <>
    {mobile && <div className={styles.shade} aria-hidden="true" />}
    <section
      className={styles.panel} ref={panel} id={panelId} role="dialog" aria-label="All Apps"
      tabIndex={mobile ? -1 : undefined} data-mobile={mobile || undefined}
      onClickCapture={mobile && !initialApp ? guardLauncherTap : undefined}
      data-crm-theme-portal="header"
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          close(true);
        }
      }}
    >
      <div className={styles.toolbar}>
        <label className={styles.search}>
          <Search size={16} />
          <input ref={input} type="search" value={search} placeholder="Search apps and pages"
            aria-label="Search apps and pages" onChange={event => {
              setSearch(event.target.value);
              setConfirmReset(false);
            }}
            onKeyDown={event => {
              if (event.key === 'Enter' && query && !event.nativeEvent.isComposing) {
                const first = groups.values().next().value?.[0];
                if (first) open(first, event);
              }
            }}
          />
        </label>
        {mobile ? (
          <div className={styles.mobileFavourites}>
            {confirmReset ? (
              <>
                <button type="button" className={styles.confirmReset} onClick={resetBar}>Reset bar</button>
                <span role="status">Clear {pins.length} {pins.length === 1 ? 'pin' : 'pins'}?</span>
              </>
            ) : favouritesTab}
            {/* A second tap at the Reset position must cancel, never clear pins. */}
            {pins.length > 0 && (
              <button type="button" className={styles.resetToggle} onClick={() => setConfirmReset(value => !value)}>
                {confirmReset ? 'Cancel' : 'Reset'}
              </button>
            )}
          </div>
        ) : favouritesTab}
        <button type="button" className={styles.close} aria-label="Close All Apps" onClick={() => close(true)}>
          <X size={17} />
        </button>
      </div>
      {!query && (current || favouritesOnly) && (
        <div className={styles.trail}>
          <button type="button" onClick={() => browse(null, Boolean(current && favouritesOnly))}>
            <ArrowLeft size={15} /> {current && favouritesOnly ? 'Favourites' : 'All Apps'}
          </button>
          {current && <strong>{current.label}</strong>}
        </div>
      )}
      <div className={styles.results} key={query || current?.id || String(favouritesOnly)}>
        {[...groups].map(([heading, entries]) => (
          <section key={heading} className={styles.group}>
            <h3>{heading}</h3>
            <div className={styles.grid}>
              {entries.map(item => {
                const pinned = saved.has(item.id);
                const title = item.parent ? item.parent + ' / ' + item.label : item.label;
                return (
                  <div key={item.id} className={styles.entry} data-active={item.button.props['data-active']}>
                    <button type="button" className={styles.destination} title={title} onClick={event => open(item, event)}>
                      {item.icon}
                      <span>
                        <span>{item.label}</span>
                        {item.parent && (!current || query) && <small>{item.parent}</small>}
                      </span>
                      {Boolean(item.pages?.length) && <ChevronRight size={14} />}
                    </button>
                    <button type="button" className={styles.star} aria-pressed={pinned}
                      disabled={Boolean(mobile && !pinned && pins.length >= MOBILE_LIMIT)}
                      aria-label={(pinned ? 'Unpin ' : 'Pin ') + title}
                      title={pinned ? 'Remove from favourites' : 'Add to favourites'}
                      onClick={() => { setConfirmReset(false); toggle(item.id); }}>
                      <Star size={16} fill={pinned ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
        {!groups.size && <p className={styles.empty}>{query ? 'No matches. Try another name.' : 'Select a star in All Apps to pin a shortcut.'}</p>}
      </div>
      <div className={styles.footer}>
        <span role="status">
          {!mobile && confirmReset ? 'Remove all favourites and restore the original bar?' :
            temporary ? 'Changes are available for this session only.' :
            mobile ? (pins.length >= MOBILE_LIMIT ? `${MOBILE_LIMIT} favourites saved. Unstar one to add another.` :
              pins.length ? 'Hold and drag a favourite on the bar to reorder.' : `Star up to ${MOBILE_LIMIT} shortcuts for your mobile bar.`) :
            pins.length ? 'Drag favourites on the bar or use Alt + arrow keys to reorder.' : 'Star an app or page to pin it to the top bar.'}
        </span>
        {!mobile && pins.length > 0 && (confirmReset ? (
          <>
            <button type="button" onClick={() => setConfirmReset(false)}>Cancel</button>
            <button type="button" onClick={resetBar}>Reset bar</button>
          </>
        ) : <button type="button" onClick={() => setConfirmReset(true)}>Reset</button>)}
      </div>
    </section>
    </>,
    document.body,
  );
}

function MobileBar({ position, apps, pins, move, anchor, open, setOpen, panelId }) {
  const strip = useRef(null);
  const drag = useRef(null);
  const suppressTap = useRef(false);
  const bottom = position === 'bottom';
  const pinOrder = JSON.stringify(pins.map(pin => pin.id));
  const rest = apps.filter(app => !pins.some(pin => pin.id === app.id));
  const items = bottom ? (pins.length ? pins : rest.slice(0, MOBILE_LIMIT)) : [...pins, ...rest];

  // A quick swipe still scrolls the strip. Only capture horizontal movement after a hold.
  useEffect(() => {
    const bar = strip.current;
    function track(event) {
      const g = drag.current;
      if (!g) return;
      const touch = event.touches[0];
      if (event.touches.length !== 1 || !g.active && Math.hypot(touch.clientX - g.x, touch.clientY - g.y) > 8) {
        cancel();
        return;
      }
      if (!g.active) return;
      if (event.cancelable) event.preventDefault();
      g.button.style.setProperty('--move', `${touch.clientX - g.x}px`);
      const target = document.elementFromPoint(touch.clientX, touch.clientY)?.closest('[data-pin-index]');
      if (target === g.target) return;
      g.target?.removeAttribute('data-drop');
      g.target = bar.contains(target) ? target : null;
      g.target?.setAttribute('data-drop', '');
    }
    // React's delegated touchmove listener is passive.
    bar.addEventListener('touchmove', track, { passive: false });
    return () => {
      bar.removeEventListener('touchmove', track);
      cancel();
    };
  }, [position, pinOrder]);

  function cancel() {
    const g = drag.current;
    if (!g) return;
    clearTimeout(g.timer);
    g.button.removeAttribute('data-lifted');
    g.button.style.removeProperty('--move');
    g.target?.removeAttribute('data-drop');
    drag.current = null;
  }

  function start(event) {
    cancel();
    if (event.touches.length !== 1 || pins.length < 2) return;
    const button = event.target.closest('[data-pin-index]');
    if (!button) return;
    const { clientX: x, clientY: y } = event.touches[0];
    const g = { button, x, y };
    g.timer = setTimeout(() => {
      g.active = true;
      suppressTap.current = true;
      button.setAttribute('data-lifted', '');
    }, 350);
    drag.current = g;
  }

  function finish() {
    const g = drag.current;
    cancel();
    if (g?.active && g.target) move(Number(g.button.dataset.pinIndex), Number(g.target.dataset.pinIndex));
  }

  return (
    <nav className={styles.mobile} aria-label="Mobile navigation" data-position={position} data-no-drawer-swipe="">
      <button type="button" className={styles.allApps} ref={anchor} aria-haspopup="dialog"
        aria-expanded={Boolean(open)} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
        <LayoutGrid size={19} /><span>All Apps</span>
      </button>
      <div className={styles.strip} ref={strip} onTouchStart={start} onTouchEnd={finish} onTouchCancel={cancel}
        onPointerDown={() => { suppressTap.current = false; }}
        onClickCapture={event => {
          if (!suppressTap.current || !event.detail) return;
          event.preventDefault();
          event.stopPropagation();
          suppressTap.current = false;
        }}>
        {items.map((item, i) => {
          const pinned = i < pins.length;
          const title = item.parent ? item.parent + ' / ' + item.label : item.label;
          return (
            <button key={item.id} type="button" title={title} aria-label={title}
              data-active={item.button.props['data-active']} data-pin-index={pinned ? i : undefined}
              onContextMenu={pinned ? event => event.preventDefault() : undefined}
              onKeyDown={event => {
                if (!pinned || !event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
                event.preventDefault();
                move(i, i + (event.key === 'ArrowLeft' ? -1 : 1));
              }}
              onClick={event => item.pages?.length ? setOpen(item.id) : item.button.props.onClick(event)}>
              {item.icon || <Star size={18} />}
              <span className={styles.shortLabel}>{item.label}</span>
              {pinned && !bottom && <Star size={11} fill="currentColor" />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

export default function TopNavigation({ storageKey, list, controls, mobilePosition }) {
  const [ids, setIds] = useState(() => readFavourites(storageKey));
  const [temporary, setTemporary] = useState(!storageKey);
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(null);
  const [target, setTarget] = useState(null);
  const anchor = useRef(null);
  const panelId = useId();

  const menu = list.props.children;
  const needsIndex = Boolean(mobilePosition || open || ids.length > 0);
  const apps = useMemo(() => needsIndex ? indexMenu(menu) : [], [menu, needsIndex]);
  const entries = new Map(apps.flatMap(app => [app, ...app.pages]).map(item => [item.id, item]));
  const pins = ids.map(id => entries.get(id)).filter(Boolean);
  const close = React.useCallback(restoreFocus => {
    setOpen(false);
    if (restoreFocus) anchor.current?.focus({ preventScroll: true });
  }, []);

  function save(next) {
    setIds(next);
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setTemporary(false);
    } catch {
      setTemporary(true);
    }
  }

  function move(from, to) {
    if (from === to || from < 0 || to < 0 || to >= pins.length) return;
    const next = pins.map(pin => pin.id);
    next.splice(to, 0, next.splice(from, 1)[0]);
    save(next);
  }

  if (mobilePosition) {
    const toggle = id => {
      const visible = pins.map(pin => pin.id);
      if (visible.includes(id)) save(visible.filter(key => key !== id));
      else if (visible.length < MOBILE_LIMIT) save([...visible, id]);
    };
    return (
      <>
        <MobileBar position={mobilePosition} apps={apps} pins={pins} move={move}
          anchor={anchor} open={open} setOpen={setOpen} panelId={panelId} />
        {open && <AppPicker apps={apps} pins={pins} panelId={panelId} anchor={anchor} close={close}
          temporary={temporary} reset={() => save([])} toggle={toggle} mobile={mobilePosition}
          initialApp={open === true ? null : open} />}
      </>
    );
  }

  const endDrag = () => {
    setDragging(null);
    setTarget(null);
  };

  const favourites = pins.map((item, index) => (
    <div key={item.id} className={styles.pin} draggable
      data-dragging={dragging === item.id}
      data-drop={target === item.id && dragging !== item.id
        ? (pins.findIndex(pin => pin.id === dragging) < index ? 'after' : 'before') : undefined}
      onDragStart={event => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', item.label);
        document.dispatchEvent(new CustomEvent('crm-sidebar-submenu-open', { detail: panelId }));
        setDragging(item.id);
      }}
      onDragOver={event => {
        if (!dragging) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setTarget(item.id);
      }}
      onDrop={event => {
        if (!dragging) return;
        event.preventDefault();
        move(pins.findIndex(pin => pin.id === dragging), index);
        endDrag();
      }}
      onDragEnd={endDrag}
      onKeyDown={event => {
        if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
        event.preventDefault();
        const element = event.currentTarget;
        move(index, index + (event.key === 'ArrowLeft' ? -1 : 1));
        requestAnimationFrame(() => element.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
      }}
    >
      <GripVertical size={13} aria-hidden="true" />
      {item.node || (
        <button type="button" className="nav-item" data-active={item.button.props['data-active']}
          title={item.parent + ' / ' + item.label} onClick={item.button.props.onClick}>
          {item.icon}<span>{item.label}</span>
        </button>
      )}
    </div>
  ));

  return (
    <>
      <button type="button" ref={anchor} className={styles.launcher} aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => {
          document.dispatchEvent(new CustomEvent('crm-sidebar-submenu-open', { detail: panelId }));
          setOpen(value => !value);
        }}>
        <LayoutGrid size={15} /> All Apps <ChevronDown size={13} />
      </button>
      {pins.length ? React.cloneElement(list, { 'aria-label': 'Favourites', 'data-sorting': Boolean(dragging) }, favourites) : list}
      {/* Remeasure overflow when the contents change without a viewport resize. */}
      <React.Fragment key={JSON.stringify(pins.map(pin => pin.id))}>{controls}</React.Fragment>
      {open && <AppPicker apps={apps} pins={pins} panelId={panelId} anchor={anchor} close={close}
        temporary={temporary} reset={() => save([])}
        toggle={id => save(ids.includes(id) ? ids.filter(key => key !== id) : [...ids, id])} />}
    </>
  );
}
