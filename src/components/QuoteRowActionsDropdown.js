import React from 'react';
import { createPortal } from 'react-dom';
import { FaChevronDown } from 'react-icons/fa';

const PHONE_MQ = '(max-width: 768px)';

function usePhoneLayout() {
  const [phone, setPhone] = React.useState(() => (
    typeof window !== 'undefined' && window.matchMedia(PHONE_MQ).matches
  ));
  React.useEffect(() => {
    const mq = window.matchMedia(PHONE_MQ);
    const sync = () => setPhone(mq.matches);
    sync();
    mq.addEventListener?.('change', sync);
    return () => mq.removeEventListener?.('change', sync);
  }, []);
  return phone;
}

function viewportBox() {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  return {
    left: vv?.offsetLeft || 0,
    top: vv?.offsetTop || 0,
    width: vv?.width || window.innerWidth,
    height: vv?.height || window.innerHeight,
  };
}

function menuStyleForTrigger(triggerEl) {
  if (!triggerEl) return { top: 8, left: 12, width: 240 };
  const rect = triggerEl.getBoundingClientRect();
  const vp = viewportBox();
  const gutter = 12;
  const width = Math.min(280, Math.max(180, vp.width - gutter * 2));
  let left = rect.right - width;
  const minLeft = vp.left + gutter;
  const maxLeft = vp.left + vp.width - width - gutter;
  if (left < minLeft) left = minLeft;
  if (left > maxLeft) left = Math.max(minLeft, maxLeft);
  const below = rect.bottom + 6;
  const estimated = 48 * 6;
  const spaceBelow = vp.top + vp.height - below;
  const top = spaceBelow < estimated && rect.top - estimated > vp.top + gutter
    ? Math.max(vp.top + gutter, rect.top - Math.min(estimated, vp.height - gutter * 2) - 6)
    : below;
  return { top, left, width };
}

function MenuItems({ visible, onPick }) {
  return visible.map((item) => (
    <button
      key={item.key}
      type="button"
      role="menuitem"
      className="portal-actions-dropdown__item stock-periods-btn stock-periods-btn-secondary"
      disabled={item.disabled}
      onClick={() => onPick(item)}
    >
      <span>{item.label}</span>
    </button>
  ));
}

/**
 * Compact Actions menu. Desktop keeps in-cell absolute menu.
 * Phone (≤768px) portals a fixed menu so Safari tables cannot overlap it.
 */
export default function QuoteRowActionsDropdown({ items }) {
  const [open, setOpen] = React.useState(false);
  const [menuBox, setMenuBox] = React.useState(null);
  const rootRef = React.useRef(null);
  const triggerRef = React.useRef(null);
  const menuRef = React.useRef(null);
  const phone = usePhoneLayout();

  const visible = (items || []).filter((item) => item && !item.hidden);

  const placeMenu = React.useCallback(() => {
    setMenuBox(menuStyleForTrigger(triggerRef.current));
  }, []);

  React.useEffect(() => {
    if (!open) return undefined;
    if (phone) placeMenu();
    const onPointerDown = (event) => {
      const t = event.target;
      if (rootRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onReposition = () => {
      if (phone) placeMenu();
    };
    document.addEventListener('mousedown', onPointerDown);
    if (phone) {
      document.addEventListener('touchstart', onPointerDown, { passive: true });
      window.addEventListener('resize', onReposition);
      window.addEventListener('scroll', onReposition, true);
      window.visualViewport?.addEventListener('resize', onReposition);
      window.visualViewport?.addEventListener('scroll', onReposition);
    }
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('resize', onReposition);
      window.removeEventListener('scroll', onReposition, true);
      window.visualViewport?.removeEventListener('resize', onReposition);
      window.visualViewport?.removeEventListener('scroll', onReposition);
    };
  }, [open, phone, placeMenu]);

  if (!visible.length) return null;

  const pick = (item) => {
    setOpen(false);
    item.onClick?.();
  };

  const phoneMenu = open && phone && typeof document !== 'undefined' ? createPortal(
    <>
      <button
        type="button"
        className="portal-actions-dropdown__backdrop"
        aria-label="Close actions"
        onClick={() => setOpen(false)}
      />
      <div
        ref={menuRef}
        className="portal-actions-dropdown__menu portal-actions-dropdown__menu--fixed"
        role="menu"
        style={menuBox || undefined}
      >
        <MenuItems visible={visible} onPick={pick} />
      </div>
    </>,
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
      {open && !phone ? (
        <div className="portal-actions-dropdown__menu" role="menu">
          <MenuItems visible={visible} onPick={pick} />
        </div>
      ) : null}
      {phoneMenu}
    </div>
  );
}
