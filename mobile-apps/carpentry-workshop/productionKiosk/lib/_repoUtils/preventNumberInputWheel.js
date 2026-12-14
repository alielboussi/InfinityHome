/**
 * Stop mouse-wheel / trackpad from changing focused <input type="number">
 * values, while still scrolling the nearest scrollable ancestor.
 */
function nearestScrollParent(el) {
  let node = el?.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    const style = window.getComputedStyle(node);
    const overflowY = style.overflowY;
    if ((overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay')
      && node.scrollHeight > node.clientHeight + 1) {
      return node;
    }
    node = node.parentElement;
  }
  return document.scrollingElement || document.documentElement;
}

function onWheelCapture(event) {
  const target = event.target;
  if (!(target instanceof HTMLInputElement)) return;
  if (String(target.type).toLowerCase() !== 'number') return;
  if (target.readOnly || target.disabled) return;

  event.preventDefault();
  const scroller = nearestScrollParent(target);
  const dy = event.deltaY;
  if (!dy) return;
  if (scroller === document.scrollingElement || scroller === document.documentElement || scroller === document.body) {
    window.scrollBy(0, dy);
    return;
  }
  scroller.scrollTop += dy;
}

export function installNumberInputWheelGuard() {
  if (typeof document === 'undefined') return () => {};
  if (document.documentElement.dataset.numberWheelGuard === '1') {
    return () => {};
  }
  document.documentElement.dataset.numberWheelGuard = '1';
  document.addEventListener('wheel', onWheelCapture, { capture: true, passive: false });
  return () => {
    document.removeEventListener('wheel', onWheelCapture, { capture: true });
    delete document.documentElement.dataset.numberWheelGuard;
  };
}
