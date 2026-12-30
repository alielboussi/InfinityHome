import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FaTag } from 'react-icons/fa';
import {
  defaultStoreroomLabelCopies,
  totalStoreroomPhysicalLabels,
  validateStoreroomLabelCopies,
} from '../utils/storeroomLabelV2';
import { downloadStoreroomLabelPdf } from '../utils/storeroomLabelPdf';
import {
  fetchStoreroomLabelPreview,
  printStoreroomLabels,
} from '../services/warehouseProductionApi';

function newPrintId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return `sr-label-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export default function StoreroomLabelPrintDialog({
  open,
  onClose,
  items = [],
  locationId,
  locationName,
  rooms = [],
  requireRoom = false,
}) {
  const [roomId, setRoomId] = useState(String(locationId || ''));
  const [copiesById, setCopiesById] = useState({});
  const [applyAll, setApplyAll] = useState('1');
  const [printNameById, setPrintNameById] = useState({});
  const [skipQrById, setSkipQrById] = useState({});
  const [preview, setPreview] = useState(null);
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [printedAt, setPrintedAt] = useState('');
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    setRoomId(String(locationId || ''));
    const next = {};
    (items || []).forEach((row) => {
      next[String(row.assembly_id)] = defaultStoreroomLabelCopies();
    });
    setCopiesById(next);
    setApplyAll('1');
    setPrintNameById({});
    setSkipQrById({});
    setPreview(null);
    setResults(null);
    setError('');
    setPrintedAt('');
    submittingRef.current = false;
  }, [open, items, locationId]);

  const payloadItems = useMemo(() => (items || []).map((row) => {
    const id = String(row.assembly_id);
    let copies = copiesById[id] ?? 1;
    try {
      copies = validateStoreroomLabelCopies(copies);
    } catch {
      copies = 1;
    }
    return {
      assembly_id: id,
      sku: row.sku,
      copies,
      print_name: printNameById[id] || undefined,
      skip_qr: skipQrById[id] === true,
      allow_missing_photo: skipQrById[id] === true,
    };
  }), [items, copiesById, printNameById, skipQrById]);

  const totalLabels = useMemo(() => totalStoreroomPhysicalLabels(payloadItems), [payloadItems]);

  if (!open) return null;

  const activeLocation = requireRoom ? roomId : (locationId || roomId);

  async function runPreview() {
    setError('');
    setResults(null);
    if (requireRoom && !String(roomId || '').trim()) {
      setError('Choose a source storeroom before printing.');
      return;
    }
    try {
      payloadItems.forEach((row) => validateStoreroomLabelCopies(row.copies));
    } catch (err) {
      setError(err.message);
      return;
    }
    setBusy(true);
    try {
      const stamp = printedAt || new Date().toISOString();
      setPrintedAt(stamp);
      const payload = await fetchStoreroomLabelPreview({
        location_id: activeLocation,
        printed_at: stamp,
        items: payloadItems,
      });
      setPreview(payload);
    } catch (err) {
      setError(err.message || 'Preview failed');
    } finally {
      setBusy(false);
    }
  }

  async function confirmPrint({ reprintFailed = false } = {}) {
    if (submittingRef.current) return;
    if (requireRoom && !String(roomId || '').trim()) {
      setError('Choose a source storeroom before printing.');
      return;
    }
    const toSend = reprintFailed
      ? payloadItems.filter((row) => (results?.results || []).find((r) => r.assembly_id === row.assembly_id && r.status === 'failed'))
      : payloadItems;
    if (!toSend.length) return;
    submittingRef.current = true;
    setBusy(true);
    setError('');
    try {
      const stamp = printedAt || new Date().toISOString();
      if (printedAt && stamp !== printedAt) {
        setPrintedAt(stamp);
        const fresh = await fetchStoreroomLabelPreview({
          location_id: activeLocation,
          printed_at: stamp,
          items: toSend,
        });
        setPreview(fresh);
        setError('Timestamp changed. Review the updated proof, then print again.');
        submittingRef.current = false;
        setBusy(false);
        return;
      }
      const payload = await printStoreroomLabels({
        location_id: activeLocation,
        printed_at: stamp,
        items: toSend,
        client_print_id: newPrintId(),
        client_source: 'storeroom_portal',
      });
      setResults(payload);
    } catch (err) {
      setError(err.message || 'Print failed');
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  const failed = (results?.results || []).filter((r) => r.status === 'failed');
  const unknown = (results?.results || []).filter((r) => r.status === 'unknown');

  return (
    <div
      className="products-adjust-modal-overlay warehouse-label-print-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="storeroom-label-print-title"
      onClick={(e) => {
        if (e.target.classList.contains('products-adjust-modal-overlay')) onClose();
      }}
    >
      <div className="products-adjust-modal warehouse-label-print-modal">
        <h2 id="storeroom-label-print-title" className="products-adjust-modal__title">
          Print storeroom labels
        </h2>
        {requireRoom ? (
          <label className="products-adjust-modal__label">
            Source storeroom
            <select
              className="warehouse-label-print-modal__dim-select"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              disabled={busy}
            >
              <option value="">Select a room…</option>
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>{r.label || r.name}</option>
              ))}
            </select>
          </label>
        ) : (
          <p className="warehouse-label-print-modal__color">
            Room: <strong>{locationName}</strong>
          </p>
        )}
        <p className="products-adjust-modal__meta">
          {payloadItems.length} item{payloadItems.length === 1 ? '' : 's'} · {totalLabels} physical label{totalLabels === 1 ? '' : 's'}
        </p>
        <div className="warehouse-label-print-modal__qty">
          <label className="products-adjust-modal__label">
            Apply copies to all
            <input
              type="number"
              min={1}
              max={99}
              value={applyAll}
              disabled={busy}
              onChange={(e) => setApplyAll(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="kitwe-btn-secondary kitwe-btn-compact"
            disabled={busy}
            onClick={() => {
              try {
                const n = validateStoreroomLabelCopies(applyAll);
                const next = {};
                payloadItems.forEach((row) => { next[row.assembly_id] = n; });
                setCopiesById(next);
              } catch (err) {
                setError(err.message);
              }
            }}
          >
            Apply copies to all
          </button>
        </div>
        <ul className="storeroom-label-print-items">
          {items.map((row) => {
            const id = String(row.assembly_id);
            return (
              <li key={id}>
                <code>{row.sku}</code>
                {' '}
                {row.name}
                {row.variant_name ? ` · ${row.variant_name}` : ''}
                <input
                  type="number"
                  min={1}
                  max={99}
                  aria-label={`Copies for ${row.sku}`}
                  value={copiesById[id] ?? 1}
                  disabled={busy}
                  onChange={(e) => setCopiesById((p) => ({ ...p, [id]: e.target.value }))}
                />
                <input
                  type="text"
                  placeholder="Print-only short name"
                  value={printNameById[id] || ''}
                  disabled={busy}
                  onChange={(e) => setPrintNameById((p) => ({ ...p, [id]: e.target.value }))}
                />
                <label>
                  <input
                    type="checkbox"
                    checked={skipQrById[id] === true}
                    disabled={busy}
                    onChange={(e) => setSkipQrById((p) => ({ ...p, [id]: e.target.checked }))}
                  />
                  Print without QR
                </label>
              </li>
            );
          })}
        </ul>
        {error ? <p className="storeroom-alert is-error">{error}</p> : null}
        {preview?.labels?.length ? (
          <div className="storeroom-label-previews">
            {preview.labels.map((lab) => (
              <div key={lab.assembly_id || lab.sku}>
                {lab.png_base64 ? (
                  <img
                    alt={`Label ${lab.sku}`}
                    src={`data:image/png;base64,${lab.png_base64}`}
                    width={320}
                    height={272}
                    style={{ imageRendering: 'pixelated', width: 320, height: 272 }}
                  />
                ) : null}
                {lab.missing_photo ? <p className="storeroom-alert is-error">{lab.error || 'Missing photo'}</p> : null}
                {lab.printed_stamp ? <p>{lab.printed_stamp}</p> : null}
              </div>
            ))}
          </div>
        ) : null}
        {results?.results ? (
          <ul>
            {results.results.map((r) => (
              <li key={r.assembly_id}>
                {r.sku}: {r.status}
                {r.error ? ` — ${r.error}` : ''}
              </li>
            ))}
          </ul>
        ) : null}
        {unknown.length ? (
          <p className="storeroom-alert">Unknown printer status — not retried automatically.</p>
        ) : null}
        <div className="products-adjust-modal__actions">
          <button type="button" className="kitwe-btn-secondary" disabled={busy} onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="kitwe-btn-secondary" disabled={busy} onClick={runPreview}>
            {busy ? '…' : 'Preview'}
          </button>
          <button
            type="button"
            className="kitwe-btn-secondary"
            disabled={busy || !preview?.labels?.some((l) => l.png_base64)}
            onClick={() => {
              try {
                downloadStoreroomLabelPdf(preview.labels.filter((l) => l.png_base64));
              } catch (err) {
                setError(err.message);
              }
            }}
          >
            Download PDF
          </button>
          <button
            type="button"
            className="kitwe-btn-primary"
            disabled={busy || !preview}
            onClick={() => confirmPrint()}
          >
            Print {totalLabels} label{totalLabels === 1 ? '' : 's'}
          </button>
          {failed.length ? (
            <button type="button" className="kitwe-btn-secondary" disabled={busy} onClick={() => confirmPrint({ reprintFailed: true })}>
              Reprint failed
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function StoreroomLabelPrintIconButton({ onClick, disabled, title = 'Print label' }) {
  return (
    <button
      type="button"
      className="warehouse-label-print-btn"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
    >
      <FaTag aria-hidden />
    </button>
  );
}

export function StoreroomVariantLabelPicker({ open, variants = [], onPick, onClose }) {
  if (!open) return null;
  return (
    <div className="products-adjust-modal-overlay" role="dialog" aria-modal="true">
      <div className="products-adjust-modal">
        <h2 className="products-adjust-modal__title">Select a variation</h2>
        <p>This product has no SKU of its own. Choose a variation — the parent SKU is never used.</p>
        <ul>
          {variants.map((v) => (
            <li key={v.assembly_id}>
              <button type="button" className="kitwe-btn-secondary" onClick={() => onPick(v)}>
                {v.variant_name || v.name} · {v.sku}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="kitwe-btn-secondary" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
