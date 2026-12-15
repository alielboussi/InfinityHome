import React from 'react';
import { createPortal } from 'react-dom';
import { FaChevronDown } from 'react-icons/fa';

function menuStyleForTrigger(triggerEl) {
  if (typeof window === 'undefined' || !triggerEl) {
    return { top: 8, left: 12, width: 216 };
  }
  const rect = triggerEl.getBoundingClientRect();
  const vv = window.visualViewport;
  const vw = vv?.width || window.innerWidth;
  const vh = vv?.height || window.innerHeight;
  const ox = vv?.offsetLeft || 0;
  const oy = vv?.offsetTop || 0;
  const gutter = 12;
  const width = Math.min(260, Math.max(200, Math.min(vw - gutter * 2, 260)));
  let left = rect.right - width;
  left = Math.min(Math.max(left, ox + gutter), ox + vw - width - gutter);
  let top = rect.bottom + 4;
  const approxH = 52 * 5;
  if (top + Math.min(approxH, 240) > oy + vh - gutter) {
    top = Math.max(oy + gutter, rect.top - Math.min(approxH, vh * 0.5));
  }
  return { top, left, width };
}

/**
 * Same Actions control on PC and phone: click to open, menu rendered on document.body
 * so table overflow cannot hide it.
 */
export default function QuoteRowActionsDropdown({ items }) {
  const [open, setOpen] = React.useState(false);
  const [menuBox, setMenuBox] = React.useState(null);
  const rootRef = React.useRef(null);
  const triggerRef = React.useRef(null);
  const menuRef = React.useRef(null);

  const visible = (items || []).filter((item) => item && !item.hidden);

  const placeMenu = React.useCallback(() => {
    setMenuBox(menuStyleForTrigger(triggerRef.current));
  }, []);

  React.useLayoutEffect(() => {
    if (open) placeMenu();
  }, [open, placeMenu]);

  React.useEffect(() => {
    if (!open) return undefined;
    let onDown = null;
    const timer = window.setTimeout(() => {
      onDown = (event) => {
        const t = event.target;
        if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
        setOpen(false);
      };
      document.addEventListener('mousedown', onDown);
      document.addEventListener('touchstart', onDown, { passive: true });
    }, 0);
    const onReposition = () => placeMenu();
    window.addEventListener('resize', onReposition);
    window.addEventListener('scroll', onReposition, true);
    window.visualViewport?.addEventListener('resize', onReposition);
    window.visualViewport?.addEventListener('scroll', onReposition);
    return () => {
      window.clearTimeout(timer);
      if (onDown) {
        document.removeEventListener('mousedown', onDown);
        document.removeEventListener('touchstart', onDown);
      }
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
      window.visualViewport?.removeEventListener('resize', onReposition);
      window.visualViewport?.removeEventListener('scroll', onReposition);
    };
  }, [open, placeMenu]);

  if (!visible.length) return null;

  const menu = open && typeof document !== 'undefined' ? createPortal(
    <div
      ref={menuRef}
      className="portal-actions-dropdown__menu portal-actions-dropdown__menu--fixed"
      role="menu"
      style={menuBox || undefined}
    >
      {visible.map((item) => (
        <button
          key={item.key}
          type="button"
          role="menuitem"
          className="portal-actions-dropdown__item stock-periods-btn stock-periods-btn-secondary"
          disabled={item.disabled}
          onClick={() => {
            setOpen(false);
            item.onClick?.();
          }}
        >
          <span>{item.label}</span>
        </button>
      ))}
    </div>,
    document.body,
  ) : null;

  return (
    <div className="portal-actions-dropdown quotes-actions-dropdown" ref={rootRef}>
      <button
        type="button"
        ref={triggerRef}
        className="portal-actions-dropdown__trigger stock-periods-btn stock-periods-btn-secondary"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
      >
        Actions
        <FaChevronDown className="portal-actions-dropdown__chevron" aria-hidden />
      </button>
      {menu}
    </div>
  );
}
