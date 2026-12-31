import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaExpand, FaMinus, FaPlus, FaSearch, FaTimes } from 'react-icons/fa';

function fitScale(availW, availH, labelW, labelH) {
  const w = Math.max(1, Number(labelW) || 1);
  const h = Math.max(1, Number(labelH) || 1);
  const aw = Math.max(1, Number(availW) || 1);
  const ah = Math.max(1, Number(availH) || 1);
  return Math.min(aw / w, ah / h);
}

export function LabelFitStage({
  pngSrc,
  svgSrc,
  widthMm,
  heightMm,
  userZoom = 1,
  pan = true,
  emptyLabel = 'Preparing preview…',
}) {
  const hostRef = useRef(null);
  const [box, setBox] = useState({ w: 240, h: 240 });

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ w: Math.max(40, r.width), h: Math.max(40, r.height) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
    };
  }, []);

  const scale = fitScale(box.w - 16, box.h - 16, widthMm, heightMm) * Math.max(0.1, Number(userZoom) || 1);
  const dispW = Math.max(8, widthMm * scale);
  const dispH = Math.max(8, heightMm * scale);
  const src = pngSrc || svgSrc;

  return (
    <div
      ref={hostRef}
      className={`wls-fit-stage ${pan && userZoom > 1 ? 'is-pan' : ''}`}
    >
      {src ? (
        <img
          alt=""
          src={src}
          className="wls-fit-label"
          style={{ width: dispW, height: dispH }}
        />
      ) : (
        <p className="wls-preview-empty">{emptyLabel}</p>
      )}
    </div>
  );
}

export default function LabelFitPreview({
  open,
  onClose,
  pngBase64,
  pngSrc,
  svgSrc,
  title,
  destination,
  templateName,
  printerName,
  widthMm = 80,
  heightMm = 68,
  extra,
}) {
  const [zoom, setZoom] = useState(1);
  const [fs, setFs] = useState(false);
  const panelRef = useRef(null);
  const src = pngSrc || (pngBase64 ? `data:image/png;base64,${pngBase64}` : '') || svgSrc;

  useEffect(() => {
    if (open) setZoom(1);
  }, [open, pngBase64, pngSrc, svgSrc]);

  useEffect(() => {
    if (!open) return undefined;
    document.body.classList.add('wls-preview-open');
    const onKey = (ev) => {
      if (ev.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('wls-preview-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const toggleFs = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await panelRef.current?.requestFullscreen?.();
        setFs(true);
        setZoom(1);
      } else {
        await document.exitFullscreen?.();
        setFs(false);
        setZoom(1);
      }
    } catch {
      setFs(false);
    }
  }, []);

  useEffect(() => {
    const onFs = () => {
      setFs(Boolean(document.fullscreenElement));
      setZoom(1);
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  if (!open) return null;

  return createPortal((
    <div className="wls-fit-overlay" role="dialog" aria-modal="true" aria-label={title || 'Label preview'} onClick={onClose}>
      <div className="wls-fit-modal" ref={panelRef} onClick={(e) => e.stopPropagation()}>
        <header className="wls-fit-head">
          <div>
            <h3>{title || destination || 'Label preview'}</h3>
            <p className="wls-hint">
              {[destination, templateName, printerName, `${widthMm} × ${heightMm} mm`].filter(Boolean).join(' · ')}
            </p>
          </div>
          <button type="button" className="wls-btn wls-btn--ghost wls-fit-close" onClick={onClose} aria-label="Close">
            <FaTimes />
          </button>
        </header>
        {extra}
        <div className="wls-fit-toolbar">
          <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}>
            <FaMinus /> Zoom out
          </button>
          <span className="wls-zoom-readout">{Math.round(zoom * 100)}%</span>
          <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom((z) => Math.min(4, Number((z + 0.15).toFixed(2))))}>
            <FaPlus /> Zoom in
          </button>
          <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom(1)}>
            <FaSearch /> Fit to screen
          </button>
          <button type="button" className="wls-btn wls-btn--ghost" onClick={toggleFs}>
            <FaExpand /> {fs ? 'Exit full screen' : 'Full screen'}
          </button>
          <button type="button" className="wls-btn wls-btn--primary" onClick={onClose}>Close</button>
        </div>
        <LabelFitStage
          pngSrc={src}
          widthMm={widthMm}
          heightMm={heightMm}
          userZoom={zoom}
        />
      </div>
    </div>
  ), document.body);
}

export function LabelProofSplit({
  open,
  onClose,
  leftSrc,
  rightSrc,
  widthMm,
  heightMm,
  title = 'Designer vs print raster',
}) {
  const [zoom, setZoom] = useState(1);
  const [same, setSame] = useState(true);

  useEffect(() => {
    if (open) setZoom(1);
  }, [open, leftSrc, rightSrc]);

  useEffect(() => {
    if (!open) return undefined;
    document.body.classList.add('wls-preview-open');
    const onKey = (ev) => { if (ev.key === 'Escape') onClose?.(); };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.classList.remove('wls-preview-open');
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal((
    <div className="wls-fit-overlay" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="wls-fit-modal wls-fit-modal--split" onClick={(e) => e.stopPropagation()}>
        <header className="wls-fit-head">
          <div>
            <h3>{title}</h3>
            <p className="wls-hint">Same sample, millimetre layout and timestamp · {widthMm} × {heightMm} mm</p>
          </div>
          <button type="button" className="wls-btn wls-btn--ghost wls-fit-close" onClick={onClose} aria-label="Close"><FaTimes /></button>
        </header>
        <div className="wls-fit-toolbar">
          <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom((z) => Math.max(0.25, Number((z - 0.15).toFixed(2))))}><FaMinus /> Zoom out</button>
          <span className="wls-zoom-readout">{Math.round(zoom * 100)}%</span>
          <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom((z) => Math.min(4, Number((z + 0.15).toFixed(2))))}><FaPlus /> Zoom in</button>
          <button type="button" className="wls-btn wls-btn--ghost" onClick={() => setZoom(1)}>Fit to screen</button>
          <label className="wls-check">
            <input type="checkbox" checked={same} onChange={(e) => setSame(e.target.checked)} />
            Same display scale
          </label>
          <button type="button" className="wls-btn wls-btn--primary" onClick={onClose}>Close</button>
        </div>
        <div className="wls-proof-split">
          <div>
            <p>Editable design</p>
            <LabelFitStage pngSrc={leftSrc} widthMm={widthMm} heightMm={heightMm} userZoom={same ? zoom : 1} />
          </div>
          <div>
            <p>Actual printer output</p>
            <LabelFitStage pngSrc={rightSrc} widthMm={widthMm} heightMm={heightMm} userZoom={same ? zoom : 1} />
          </div>
        </div>
      </div>
    </div>
  ), document.body);
}
