import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  FaAlignCenter, FaAlignLeft, FaAlignRight, FaArrowLeft, FaMinus, FaPlus,
  FaRedo, FaSave, FaSearch, FaTimes, FaUndo,
} from 'react-icons/fa';
import { previewLabelSettings } from '../services/warehouseProductionApi';
import {
  displayValue,
  explodeGroups,
  friendlyLayerName,
  LABEL_SAMPLE_DEFAULT,
  photoQrUrl,
  svgElementToPng,
} from '../utils/labelDesignerModel';
import { LabelProofSplit } from './LabelFitPreview';
import { code128FitAttempts, dotsToMm, LABEL_NATIVE_DPMM, mmToDots, qrFitAttempts } from '../utils/labelSymbolFit';

const ELEMENT_TOOLS = [
  { type: 'text', label: 'Text' },
  { type: 'line', label: 'Line' },
  { type: 'rect', label: 'Rectangle' },
  { type: 'roundrect', label: 'Rounded rectangle' },
  { type: 'ellipse', label: 'Circle' },
  { type: 'ellipse', label: 'Ellipse', id: 'ell' },
  { type: 'triangle', label: 'Triangle' },
  { type: 'rect', label: 'Border', id: 'border', fill: undefined, stroke: true },
  { type: 'barcode_code128', label: 'Barcode' },
  { type: 'qr', label: 'QR code' },
  { type: 'branding', label: 'Approved logo', binding: 'company.name' },
];

const FIELD_CATALOG = [
  { binding: 'company.name', label: 'Company' },
  { binding: 'room.name', label: 'Storeroom' },
  { binding: 'product.name', label: 'Product name' },
  { binding: 'product.variant', label: 'Variant' },
  { binding: 'product.size', label: 'Dimensions' },
  { binding: 'product.uom', label: 'UOM' },
  { binding: 'product.packaging', label: 'Packaging' },
  { binding: 'product.sku', label: 'SKU' },
  { binding: 'product.price', label: 'Price' },
  { binding: 'product.color', label: 'Colour' },
  { binding: 'product.catalogNumber', label: 'Catalog number' },
  { binding: 'product.dimensions', label: 'Production dimensions' },
  { binding: 'order.quoteNumber', label: 'Quote number' },
  { binding: 'customer.name', label: 'Customer name' },
  { binding: 'customer.phone', label: 'Customer number' },
  { binding: 'sale.receipt', label: 'Receipt number' },
  { binding: 'sale.set', label: 'Set name' },
  { binding: 'print.timestamp', label: 'Date / time' },
  { binding: 'product.photoQr', label: 'Photo QR' },
];

const HANDLES = [
  { id: 'nw', x: 0, y: 0, cx: -1, cy: -1 },
  { id: 'n', x: 0.5, y: 0, cx: 0, cy: -1 },
  { id: 'ne', x: 1, y: 0, cx: 1, cy: -1 },
  { id: 'e', x: 1, y: 0.5, cx: 1, cy: 0 },
  { id: 'se', x: 1, y: 1, cx: 1, cy: 1 },
  { id: 's', x: 0.5, y: 1, cx: 0, cy: 1 },
  { id: 'sw', x: 0, y: 1, cx: -1, cy: 1 },
  { id: 'w', x: 0, y: 0.5, cx: -1, cy: 0 },
];

function nid(prefix) {
  return `${prefix}-${Math.random().toString(16).slice(2, 8)}`;
}
function clone(t) { return JSON.parse(JSON.stringify(t)); }
function snap(n, on) {
  if (!on) return Number(Number(n).toFixed(3));
  return Number(Math.round(Number(n)).toFixed(3));
}
function boxOf(el) {
  return {
    xMm: Number(el.box?.xMm) || 0,
    yMm: Number(el.box?.yMm) || 0,
    widthMm: Number(el.box?.widthMm) || 4,
    heightMm: Number(el.box?.heightMm) || 4,
  };
}
function intersects(a, b) {
  return a.xMm < b.xMm + b.widthMm && a.xMm + a.widthMm > b.xMm
    && a.yMm < b.yMm + b.heightMm && a.yMm + a.heightMm > b.yMm;
}

async function nativeCodeImage(kind, text, widthMm, heightMm) {
  const mod = await import('bwip-js');
  const bwip = mod.default || mod;
  const maxW = mmToDots(widthMm);
  const maxH = mmToDots(heightMm);
  const canvas = document.createElement('canvas');
  const attempts = kind === 'qr'
    ? qrFitAttempts().map((a) => ({
      bcid: 'qrcode',
      text,
      scale: a.scale,
      paddingwidth: a.paddingwidth,
      paddingheight: a.paddingheight,
      eclevel: a.eclevel,
    }))
    : code128FitAttempts(maxW, maxH).map((a) => ({
      bcid: 'code128',
      text,
      scale: a.scale,
      height: a.height,
      includetext: false,
      paddingwidth: a.paddingwidth,
      paddingheight: a.paddingheight,
    }));
  for (const opts of attempts) {
    try {
      bwip.toCanvas(canvas, opts);
      if (canvas.width <= maxW && canvas.height <= maxH) {
        return {
          href: canvas.toDataURL('image/png'),
          wMm: dotsToMm(canvas.width),
          hMm: dotsToMm(canvas.height),
          widthDots: canvas.width,
          heightDots: canvas.height,
          scale: opts.scale,
        };
      }
    } catch {
      /* try smaller */
    }
  }
  return { href: '', wMm: 0, hMm: 0, error: `Symbol does not fit ${widthMm}×${heightMm} mm at ${LABEL_NATIVE_DPMM} dpmm.` };
}

export default function LabelLayoutDesigner({
  template,
  roll,
  sample,
  destinationBindings,
  onCancel,
  onSaveDraft,
  onSaveNew,
}) {
  const fieldTools = (destinationBindings || []).length
    ? FIELD_CATALOG.filter((row) => destinationBindings.includes(row.binding))
    : FIELD_CATALOG;
  const data = sample || LABEL_SAMPLE_DEFAULT;
  const [draft, setDraft] = useState(() => explodeGroups(clone(template)));
  const [selected, setSelected] = useState([]);
  const [, setHistory] = useState([]);
  const [, setFuture] = useState([]);
  const [zoom, setZoom] = useState(4);
  const [snapOn, setSnapOn] = useState(true);
  const [gridOn, setGridOn] = useState(false);
  const [guidesOn] = useState(true);
  const [guides, setGuides] = useState([]);
  const [codes, setCodes] = useState({});
  const [proof, setProof] = useState(null);
  const [lockRatio, setLockRatio] = useState(false);
  const [toolTab, setToolTab] = useState('elements');
  const drag = useRef(null);
  const svgRef = useRef(null);
  const stageRef = useRef(null);
  const w = Number(draft.face?.widthMm || roll?.widthMm || 80);
  const h = Number(draft.face?.heightMm || roll?.heightMm || 68);

  const commit = useCallback((next) => {
    setHistory((prev) => [...prev.slice(-60), clone(draft)]);
    setFuture([]);
    setDraft(next);
  }, [draft]);

  const undo = useCallback(() => {
    setHistory((prev) => {
      if (!prev.length) return prev;
      setFuture((f) => [clone(draft), ...f]);
      setDraft(prev[prev.length - 1]);
      return prev.slice(0, -1);
    });
  }, [draft]);
  const redo = useCallback(() => {
    setFuture((f) => {
      if (!f.length) return f;
      setHistory((h0) => [...h0, clone(draft)]);
      setDraft(f[0]);
      return f.slice(1);
    });
  }, [draft]);

  const selectedEls = useMemo(
    () => (draft.elements || []).filter((e) => selected.includes(e.id)),
    [draft, selected],
  );
  const primary = selectedEls[0] || null;

  const fitScreen = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    const pad = 64;
    const zx = (el.clientWidth - pad) / w;
    const zy = (el.clientHeight - pad) / h;
    setZoom(Math.max(2, Math.min(10, Math.min(zx, zy))));
  }, [w, h]);

  useEffect(() => { fitScreen(); }, [fitScreen]);

  useEffect(() => {
    document.body.classList.add('wls-designer-open');
    return () => document.body.classList.remove('wls-designer-open');
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const next = {};
      for (const el of draft.elements || []) {
        const b = boxOf(el);
        if (el.type === 'barcode_code128') {
          next[el.id] = await nativeCodeImage('code128', displayValue({ ...el, binding: el.binding || 'product.sku' }, data) || data.sku, b.widthMm, b.heightMm);
        }
        if (el.type === 'qr' || el.binding === 'product.photoQr') {
          next[el.id] = await nativeCodeImage('qr', photoQrUrl(data), b.widthMm, b.heightMm);
        }
      }
      if (!cancelled) setCodes(next);
    })();
    return () => { cancelled = true; };
  }, [draft.elements, data]);

  function patchEls(ids, mutator) {
    commit({ ...draft, elements: draft.elements.map((e) => (ids.includes(e.id) ? mutator(e) : e)) });
  }
  function updateEl(id, patch) {
    patchEls([id], (e) => ({ ...e, ...patch, box: { ...e.box, ...(patch.box || {}) } }));
  }
  function addElement(partial) {
    const el = {
      id: nid('el'),
      type: 'text',
      box: { xMm: 6, yMm: 6, widthMm: 28, heightMm: 8 },
      font: 'DejaVu Sans',
      fontMm: 3.2,
      weight: 700,
      ...partial,
    };
    commit({ ...draft, elements: [...draft.elements, el] });
    setSelected([el.id]);
  }

  function svgPoint(ev) {
    const svg = svgRef.current;
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const cur = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: cur.x, y: cur.y };
  }

  function onCanvasDown(ev) {
    if (ev.target.getAttribute('data-bg') !== '1' && ev.target !== svgRef.current) return;
    const p = svgPoint(ev);
    drag.current = { kind: 'marquee', startX: p.x, startY: p.y, x: p.x, y: p.y };
    if (!ev.shiftKey) setSelected([]);
  }
  function onPointerDown(ev, el) {
    ev.stopPropagation();
    const ids = ev.shiftKey
      ? (selected.includes(el.id) ? selected.filter((id) => id !== el.id) : [...selected, el.id])
      : (selected.includes(el.id) ? selected : [el.id]);
    setSelected(ids);
    const p = svgPoint(ev);
    const group = (draft.elements || []).filter((e) => ids.includes(e.id) || e.id === el.id);
    drag.current = {
      kind: 'move',
      startX: p.x,
      startY: p.y,
      ids: group.map((e) => e.id),
      orig: Object.fromEntries(group.map((e) => [e.id, boxOf(e)])),
    };
  }
  function onHandleDown(ev, el, handle) {
    ev.stopPropagation();
    const p = svgPoint(ev);
    drag.current = { kind: 'resize', handle, startX: p.x, startY: p.y, id: el.id, orig: boxOf(el) };
    setSelected([el.id]);
  }
  function onPointerMove(ev) {
    if (!drag.current) return;
    const p = svgPoint(ev);
    if (drag.current.kind === 'marquee') {
      drag.current = { ...drag.current, x: p.x, y: p.y };
      setDraft((d) => ({ ...d }));
      return;
    }
    const dx = p.x - drag.current.startX;
    const dy = p.y - drag.current.startY;
    if (drag.current.kind === 'move') {
      const first = drag.current.orig[drag.current.ids[0]];
      const nx = snap(first.xMm + dx, snapOn && !ev.altKey);
      const ny = snap(first.yMm + dy, snapOn && !ev.altKey);
      const adx = nx - first.xMm;
      const ady = ny - first.yMm;
      setDraft((d) => ({
        ...d,
        elements: d.elements.map((e) => {
          if (!drag.current.ids.includes(e.id)) return e;
          const o = drag.current.orig[e.id];
          return { ...e, box: { ...o, xMm: o.xMm + adx, yMm: o.yMm + ady } };
        }),
      }));
      if (guidesOn) {
        const moving = { ...first, xMm: nx, yMm: ny };
        const lines = [];
        (draft.elements || []).forEach((el) => {
          if (drag.current.ids.includes(el.id)) return;
          const b = boxOf(el);
          [moving.xMm, moving.xMm + moving.widthMm / 2, moving.xMm + moving.widthMm].forEach((v) => {
            [b.xMm, b.xMm + b.widthMm / 2, b.xMm + b.widthMm].forEach((o) => {
              if (Math.abs(v - o) < 0.4) lines.push({ axis: 'v', at: o });
            });
          });
          [moving.yMm, moving.yMm + moving.heightMm / 2, moving.yMm + moving.heightMm].forEach((v) => {
            [b.yMm, b.yMm + b.heightMm / 2, b.yMm + b.heightMm].forEach((o) => {
              if (Math.abs(v - o) < 0.4) lines.push({ axis: 'h', at: o });
            });
          });
        });
        setGuides(lines);
      }
      return;
    }
    const o = drag.current.orig;
    const hnd = drag.current.handle;
    let x = o.xMm;
    let y = o.yMm;
    let width = o.widthMm;
    let height = o.heightMm;
    if (hnd.cx < 0) { x = snap(o.xMm + dx, snapOn && !ev.altKey); width = o.widthMm + (o.xMm - x); }
    if (hnd.cx > 0) width = snap(o.widthMm + dx, snapOn && !ev.altKey);
    if (hnd.cy < 0) { y = snap(o.yMm + dy, snapOn && !ev.altKey); height = o.heightMm + (o.yMm - y); }
    if (hnd.cy > 0) height = snap(o.heightMm + dy, snapOn && !ev.altKey);
    if (lockRatio) height = width * (o.heightMm / Math.max(o.widthMm, 0.1));
    if (width < 1) width = 1;
    if (height < 1) height = 1;
    setDraft((d) => ({
      ...d,
      elements: d.elements.map((e) => (e.id === drag.current.id ? { ...e, box: { xMm: x, yMm: y, widthMm: width, heightMm: height } } : e)),
    }));
  }
  function onPointerUp() {
    if (!drag.current) return;
    if (drag.current.kind === 'marquee') {
      const rect = {
        xMm: Math.min(drag.current.startX, drag.current.x),
        yMm: Math.min(drag.current.startY, drag.current.y),
        widthMm: Math.abs(drag.current.x - drag.current.startX),
        heightMm: Math.abs(drag.current.y - drag.current.startY),
      };
      if (rect.widthMm > 0.8 && rect.heightMm > 0.8) {
        setSelected((draft.elements || []).filter((e) => intersects(boxOf(e), rect)).map((e) => e.id));
      }
    }
    drag.current = null;
    setGuides([]);
  }

  function nudge(dx, dy) {
    if (!selected.length) return;
    patchEls(selected, (e) => {
      const b = boxOf(e);
      return { ...e, box: { ...b, xMm: snap(b.xMm + dx, snapOn), yMm: snap(b.yMm + dy, snapOn) } };
    });
  }
  function layer(dir) {
    if (!primary) return;
    const list = [...draft.elements];
    const i = list.findIndex((e) => e.id === primary.id);
    const j = dir === 'up' ? Math.min(list.length - 1, i + 1) : Math.max(0, i - 1);
    const [row] = list.splice(i, 1);
    list.splice(j, 0, row);
    commit({ ...draft, elements: list });
  }
  function align(kind) {
    if (selectedEls.length < 2) return;
    const boxes = selectedEls.map(boxOf);
    const minX = Math.min(...boxes.map((b) => b.xMm));
    const minY = Math.min(...boxes.map((b) => b.yMm));
    const maxX = Math.max(...boxes.map((b) => b.xMm + b.widthMm));
    const maxY = Math.max(...boxes.map((b) => b.yMm + b.heightMm));
    patchEls(selected, (e) => {
      const b = boxOf(e);
      if (kind === 'left') return { ...e, box: { ...b, xMm: minX } };
      if (kind === 'right') return { ...e, box: { ...b, xMm: maxX - b.widthMm } };
      if (kind === 'center') return { ...e, box: { ...b, xMm: (minX + maxX - b.widthMm) / 2 } };
      if (kind === 'top') return { ...e, box: { ...b, yMm: minY } };
      if (kind === 'bottom') return { ...e, box: { ...b, yMm: maxY - b.heightMm } };
      return e;
    });
  }
  function groupSelected() {
    if (selectedEls.length < 2) return;
    commit({
      ...draft,
      elements: draft.elements.map((e) => (selected.includes(e.id) ? { ...e, groupId: 'grp-user' } : e)),
    });
  }
  function ungroupSelected() {
    patchEls(selected, (e) => {
      const n = { ...e };
      delete n.groupId;
      return n;
    });
  }

  useEffect(() => {
    function onKey(ev) {
      const tag = String(ev.target?.tagName || '');
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        if (ev.shiftKey) redo(); else undo();
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'y') {
        ev.preventDefault(); redo();
      } else if (ev.key === 'Delete' || ev.key === 'Backspace') {
        ev.preventDefault();
        commit({ ...draft, elements: draft.elements.filter((e) => !selected.includes(e.id)) });
        setSelected([]);
      } else if (ev.key === 'ArrowLeft') { ev.preventDefault(); nudge(ev.shiftKey ? -2 : -0.5, 0); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); nudge(ev.shiftKey ? 2 : 0.5, 0); }
      else if (ev.key === 'ArrowUp') { ev.preventDefault(); nudge(0, ev.shiftKey ? -2 : -0.5); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); nudge(0, ev.shiftKey ? 2 : 0.5); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function showProof() {
    try {
      const payload = await previewLabelSettings({
        template: draft,
        roll: { name: roll?.name || 'draft', widthMm: w, heightMm: h, gapMm: roll?.gapMm ?? 3 },
        sample: data,
        skip_qr: false,
      });
      const canvasPng = await svgElementToPng(svgRef.current, w, h);
      setProof({ png: payload.png_base64, canvas: canvasPng });
    } catch (err) {
      setProof(null);
      window.alert(err.message || 'Preview failed');
    }
  }

  function onLayerDrag(from, to) {
    if (from === to || from < 0 || to < 0) return;
    const list = [...draft.elements];
    const [row] = list.splice(from, 1);
    list.splice(to, 0, row);
    commit({ ...draft, elements: list });
  }

  const marquee = drag.current?.kind === 'marquee'
    ? {
      x: Math.min(drag.current.startX, drag.current.x),
      y: Math.min(drag.current.startY, drag.current.y),
      w: Math.abs(drag.current.x - drag.current.startX),
      h: Math.abs(drag.current.y - drag.current.startY),
    }
    : null;

  const ticksX = Array.from({ length: Math.floor(w) + 1 }, (_, i) => i);
  const ticksY = Array.from({ length: Math.floor(h) + 1 }, (_, i) => i);

  return createPortal((
    <div className="wls-designer is-fs" role="dialog" aria-label="Edit layout">
      <div className="wls-designer__bar">
        <button type="button" className="wls-btn wls-btn--ghost" onClick={onCancel}><FaArrowLeft /> Back</button>
        <button type="button" className="wls-btn wls-btn--ghost" onClick={undo}><FaUndo /> Undo</button>
        <button type="button" className="wls-btn wls-btn--ghost" onClick={redo}><FaRedo /> Redo</button>
        <span className="wls-zoom-readout">{Math.round((zoom / 4) * 100)}%</span>
        <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom((z) => Math.min(12, z + 0.5))}><FaPlus /></button>
        <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom((z) => Math.max(1.5, z - 0.5))}><FaMinus /></button>
        <button type="button" className="wls-btn wls-btn--ghost" onClick={fitScreen}>Fit</button>
        <label className="wls-check"><input type="checkbox" checked={gridOn} onChange={(e) => setGridOn(e.target.checked)} /> Grid</label>
        <label className="wls-check"><input type="checkbox" checked={snapOn} onChange={(e) => setSnapOn(e.target.checked)} /> Snap</label>
        <button type="button" className="wls-btn wls-btn--ghost" onClick={() => align('left')}><FaAlignLeft /></button>
        <button type="button" className="wls-btn wls-btn--ghost" onClick={() => align('center')}><FaAlignCenter /></button>
        <button type="button" className="wls-btn wls-btn--ghost" onClick={() => align('right')}><FaAlignRight /></button>
        <button type="button" className="wls-btn wls-btn--ghost" onClick={showProof}><FaSearch /> Preview</button>
        <button type="button" className="wls-btn wls-btn--primary" onClick={() => onSaveDraft(draft)}><FaSave /> Save</button>
        <button type="button" className="wls-btn wls-btn--secondary" onClick={() => onSaveNew(draft)}>Save as</button>
        <button type="button" className="wls-btn wls-btn--secondary" onClick={onCancel}><FaTimes /> Cancel</button>
      </div>
      <div className="wls-designer__body">
        <aside className="wls-designer__tools">
          <div className="wls-tool-tabs">
            <button type="button" className={`wls-tab ${toolTab === 'elements' ? 'is-on' : ''}`} onClick={() => setToolTab('elements')}>Elements</button>
            <button type="button" className={`wls-tab ${toolTab === 'fields' ? 'is-on' : ''}`} onClick={() => setToolTab('fields')}>Fields</button>
          </div>
          <div className="wls-designer__tools-scroll">
            {toolTab === 'elements' ? ELEMENT_TOOLS.map((tool) => (
              <button
                key={tool.id || tool.label}
                type="button"
                className="wls-btn wls-btn--secondary"
                onClick={() => addElement({
                  type: tool.type,
                  binding: tool.binding,
                  fill: tool.label === 'Border' ? undefined : tool.fill,
                })}
              >
                {tool.label}
              </button>
            )) : fieldTools.map((tool) => (
              <button
                key={tool.binding}
                type="button"
                className="wls-btn wls-btn--secondary"
                onClick={() => addElement({
                  type: tool.binding === 'product.photoQr' ? 'qr' : tool.binding === 'product.sku' ? 'barcode_code128' : 'text',
                  binding: tool.binding,
                  fontMm: tool.binding === 'product.name' ? 3.2 : 2.75,
                })}
              >
                {tool.label}
              </button>
            ))}
          </div>
          <div className="wls-designer__tools-foot wls-actions">
            <button type="button" className="wls-btn wls-btn--ghost" disabled={selectedEls.length < 2} onClick={groupSelected}>Group</button>
            <button type="button" className="wls-btn wls-btn--ghost" disabled={!selectedEls.some((e) => e.groupId)} onClick={ungroupSelected}>Ungroup</button>
          </div>
        </aside>
        <div className="wls-designer__stage" ref={stageRef}>
          <div className="wls-ruler-wrap" style={{ width: w * zoom + 28, height: h * zoom + 28 }}>
            <svg
              ref={svgRef}
              viewBox={`-4 -4 ${w + 8} ${h + 8}`}
              width={w * zoom + 28}
              height={h * zoom + 28}
              className="wls-designer__svg"
              onPointerDown={onCanvasDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerLeave={onPointerUp}
            >
              {ticksX.map((n) => (
                <g key={`x${n}`}>
                  <line x1={n} x2={n} y1={-4} y2={n % 10 === 0 ? -1.2 : -2.4} stroke="#8aa0c4" strokeWidth="0.15" />
                  {n % 10 === 0 ? <text x={n} y={-1.6} fontSize="1.6" fill="#5b6f94" textAnchor="middle">{n}</text> : null}
                </g>
              ))}
              {ticksY.map((n) => (
                <g key={`y${n}`}>
                  <line y1={n} y2={n} x1={-4} x2={n % 10 === 0 ? -1.2 : -2.4} stroke="#8aa0c4" strokeWidth="0.15" />
                  {n % 10 === 0 ? <text x={-1.7} y={n + 0.5} fontSize="1.6" fill="#5b6f94" textAnchor="end">{n}</text> : null}
                </g>
              ))}
              <rect data-bg="1" x="0" y="0" width={w} height={h} fill="#fff" />
              {gridOn ? Array.from({ length: Math.floor(w) }, (_, i) => (
                <line key={`g${i}`} x1={i + 1} x2={i + 1} y1={0} y2={h} stroke="#eef2f8" strokeWidth="0.08" />
              )) : null}
              {guides.map((g, i) => (g.axis === 'v'
                ? <line key={`gd${i}`} x1={g.at} x2={g.at} y1={0} y2={h} stroke="#f43f5e" strokeWidth="0.12" />
                : <line key={`gd${i}`} y1={g.at} y2={g.at} x1={0} x2={w} stroke="#f43f5e" strokeWidth="0.12" />
              ))}
              {(draft.elements || []).map((el) => {
                const b = boxOf(el);
                const active = selected.includes(el.id);
                const font = Math.max(1.6, Number(el.fontMm) || 2.75);
                const fillBlack = el.fill === 'black' || el.invert;
                const value = displayValue(el, data);
                const isCode = el.type === 'barcode_code128' || el.type === 'qr' || el.binding === 'product.photoQr';
                return (
                  <g key={el.id} onPointerDown={(ev) => onPointerDown(ev, el)} style={{ cursor: 'move' }}>
                    {el.type === 'line' ? (
                      <line x1={b.xMm} y1={b.yMm + b.heightMm / 2} x2={b.xMm + b.widthMm} y2={b.yMm + b.heightMm / 2} stroke="#000" strokeWidth={Math.max(0.25, b.heightMm)} />
                    ) : el.type === 'triangle' ? (
                      <polygon points={`${b.xMm + b.widthMm / 2},${b.yMm} ${b.xMm + b.widthMm},${b.yMm + b.heightMm} ${b.xMm},${b.yMm + b.heightMm}`} fill={fillBlack ? '#000' : 'none'} stroke="#000" strokeWidth="0.25" />
                    ) : el.type === 'ellipse' ? (
                      <ellipse cx={b.xMm + b.widthMm / 2} cy={b.yMm + b.heightMm / 2} rx={b.widthMm / 2} ry={b.heightMm / 2} fill={fillBlack ? '#000' : 'none'} stroke="#000" strokeWidth="0.25" />
                    ) : isCode && codes[el.id]?.href ? (
                      <image
                        href={codes[el.id].href}
                        x={b.xMm + Math.max(0, (b.widthMm - codes[el.id].wMm) / 2)}
                        y={b.yMm + Math.max(0, (b.heightMm - codes[el.id].hMm) / 2)}
                        width={codes[el.id].wMm}
                        height={codes[el.id].hMm}
                        preserveAspectRatio="none"
                      />
                    ) : (
                      <g>
                        {(el.type === 'rect' || el.type === 'roundrect' || (el.type === 'branding' && fillBlack)) ? (
                          <rect
                            x={b.xMm}
                            y={b.yMm}
                            width={b.widthMm}
                            height={b.heightMm}
                            rx={el.type === 'roundrect' ? Math.min(b.widthMm, b.heightMm) * 0.12 : 0}
                            fill={fillBlack ? '#000' : 'none'}
                            stroke={fillBlack ? 'none' : '#000'}
                            strokeWidth={Number(el.strokeMm) || 0.25}
                          />
                        ) : null}
                        {value && !isCode ? (
                          <text
                            x={el.align === 'right' ? b.xMm + b.widthMm - 0.4 : el.align === 'center' ? b.xMm + b.widthMm / 2 : b.xMm + 0.3}
                            y={b.yMm + font * 0.92}
                            textAnchor={el.align === 'right' ? 'end' : el.align === 'center' ? 'middle' : 'start'}
                            fontFamily={el.font || 'DejaVu Sans, Arial, sans-serif'}
                            fontSize={font}
                            fontWeight={el.weight || 700}
                            fill={fillBlack ? '#fff' : '#000'}
                          >
                            {(() => {
                              const shown = fillBlack ? String(value).toUpperCase() : String(value);
                              return el.wrap
                                ? shown.split(/\s+/).map((word, i) => (
                                  <tspan key={i} x={el.align === 'right' ? b.xMm + b.widthMm - 0.4 : el.align === 'center' ? b.xMm + b.widthMm / 2 : b.xMm + 0.3} dy={i === 0 ? 0 : font * Number(el.lineSpacing || 1.15)}>{word}</tspan>
                                ))
                                : shown;
                            })()}
                          </text>
                        ) : null}
                      </g>
                    )}
                    {active ? (
                      <rect data-chrome="1" x={b.xMm} y={b.yMm} width={b.widthMm} height={b.heightMm} fill="none" stroke="#2563eb" strokeWidth="0.28" />
                    ) : null}
                    {active ? HANDLES.map((handle) => (
                      <rect
                        data-chrome="1"
                        key={handle.id}
                        x={b.xMm + b.widthMm * handle.x - 0.65}
                        y={b.yMm + b.heightMm * handle.y - 0.65}
                        width="1.3"
                        height="1.3"
                        fill="#2563eb"
                        stroke="#fff"
                        strokeWidth="0.12"
                        onPointerDown={(ev) => onHandleDown(ev, el, handle)}
                      />
                    )) : null}
                  </g>
                );
              })}
              {marquee ? (
                <rect x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} fill="rgba(37,99,235,0.08)" stroke="#2563eb" strokeWidth="0.2" strokeDasharray="0.8 0.5" />
              ) : null}
            </svg>
          </div>
        </div>
        <aside className="wls-designer__props">
          <div className="wls-designer__props-scroll">
          <h3>Properties</h3>
          {primary ? (
            <>
              <p className="wls-hint">{friendlyLayerName(primary)}</p>
              <label className="wls-field">X (mm)<input value={boxOf(primary).xMm} onChange={(e) => updateEl(primary.id, { box: { xMm: Number(e.target.value) } })} /></label>
              <label className="wls-field">Y (mm)<input value={boxOf(primary).yMm} onChange={(e) => updateEl(primary.id, { box: { yMm: Number(e.target.value) } })} /></label>
              <label className="wls-field">Width (mm)<input value={boxOf(primary).widthMm} onChange={(e) => updateEl(primary.id, { box: { widthMm: Number(e.target.value) } })} /></label>
              <label className="wls-field">Height (mm)<input value={boxOf(primary).heightMm} onChange={(e) => updateEl(primary.id, { box: { heightMm: Number(e.target.value) } })} /></label>
              <label className="wls-field">Font family
                <select value={primary.font || 'DejaVu Sans'} onChange={(e) => updateEl(primary.id, { font: e.target.value })}>
                  <option>DejaVu Sans</option>
                </select>
              </label>
              <label className="wls-field">Font size (mm)<input value={primary.fontMm || ''} onChange={(e) => updateEl(primary.id, { fontMm: Number(e.target.value) })} /></label>
              <label className="wls-check"><input type="checkbox" checked={Number(primary.weight || 700) >= 700} onChange={(e) => updateEl(primary.id, { weight: e.target.checked ? 700 : 400 })} /> Bold</label>
              <label className="wls-field">Alignment
                <select value={primary.align || 'left'} onChange={(e) => updateEl(primary.id, { align: e.target.value })}>
                  <option value="left">Left</option>
                  <option value="center">Centre</option>
                  <option value="right">Right</option>
                </select>
              </label>
              <label className="wls-field">Fill
                <select value={primary.fill || 'none'} onChange={(e) => updateEl(primary.id, { fill: e.target.value === 'none' ? undefined : e.target.value })}>
                  <option value="none">None</option>
                  <option value="black">Black</option>
                </select>
              </label>
              <label className="wls-field">Line spacing<input value={primary.lineSpacing || 1.15} onChange={(e) => updateEl(primary.id, { lineSpacing: Number(e.target.value) })} /></label>
              <label className="wls-check"><input type="checkbox" checked={primary.wrap === true} onChange={(e) => updateEl(primary.id, { wrap: e.target.checked })} /> Text wrapping</label>
              <label className="wls-field">Border thickness (mm)<input value={primary.strokeMm || ''} onChange={(e) => updateEl(primary.id, { strokeMm: Number(e.target.value) })} /></label>
              <label className="wls-check"><input type="checkbox" checked={primary.invert === true} onChange={(e) => updateEl(primary.id, { invert: e.target.checked })} /> Inverted colours</label>
              <label className="wls-check"><input type="checkbox" checked={lockRatio} onChange={(e) => setLockRatio(e.target.checked)} /> Lock proportions</label>
              <div className="wls-actions">
                <button type="button" className="wls-btn wls-btn--ghost" onClick={() => { const copy = { ...clone(primary), id: nid('el'), box: { ...boxOf(primary), xMm: boxOf(primary).xMm + 2, yMm: boxOf(primary).yMm + 2 } }; commit({ ...draft, elements: [...draft.elements, copy] }); }}>Duplicate</button>
                <button type="button" className="wls-btn wls-btn--ghost" onClick={() => layer('down')}>Send backward</button>
                <button type="button" className="wls-btn wls-btn--ghost" onClick={() => layer('up')}>Bring forward</button>
                <button type="button" className="wls-btn wls-btn--danger" onClick={() => { commit({ ...draft, elements: draft.elements.filter((e) => !selected.includes(e.id)) }); setSelected([]); }}>Delete</button>
              </div>
            </>
          ) : <p className="wls-hint">Select an object. Shift-click for multi-select. Arrow keys nudge.</p>}
          </div>
          <h3 style={{ padding: '0 10px' }}>Layers</h3>
          <ol className="wls-layers wls-designer__props-scroll">
            {(draft.elements || []).map((el, idx) => (
              <li
                key={el.id}
                draggable
                onDragStart={(e) => { e.dataTransfer.setData('text/plain', String(idx)); }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.preventDefault(); onLayerDrag(Number(e.dataTransfer.getData('text/plain')), idx); }}
              >
                <button type="button" className={`wls-layer ${selected.includes(el.id) ? 'is-on' : ''}`} onClick={() => setSelected([el.id])}>
                  {friendlyLayerName(el)}
                </button>
              </li>
            ))}
          </ol>
        </aside>
      </div>
      <LabelProofSplit
        open={Boolean(proof)}
        onClose={() => setProof(null)}
        leftSrc={proof?.canvas}
        rightSrc={proof?.png ? `data:image/png;base64,${proof.png}` : ''}
        widthMm={w}
        heightMm={h}
      />
    </div>
  ), document.body);
}
