import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FaTag } from 'react-icons/fa';
import {
  STOREROOM_LABEL_MAX_COPIES,
  totalStoreroomPhysicalLabels,
  validateStoreroomLabelCopies,
} from '../utils/storeroomLabelV2';
import { labelAllocation } from '../utils/storeroomLabelAllocation';
import { downloadStoreroomLabelPdf } from '../utils/storeroomLabelPdf';
import {
  fetchStoreroomLabelPreview,
  printStoreroomLabels,
} from '../services/warehouseProductionApi';

import { dispatchStoreroomRows, labelErrorText } from '../utils/storeroomPrintStatus';

function onHand(row, room, requireRoom) {
  if (requireRoom && !room) return null;
  const qty = Number(requireRoom ? (row.qty_by_location?.[room] ?? 0) : row.quantity);
  return Number.isFinite(qty) ? Math.max(0, qty) : null;
}

function stockCopies(items, room, requireRoom) {
  return Object.fromEntries(items.map(row => [
    String(row.assembly_id), labelAllocation(row, onHand(row, room, requireRoom)).copies,
  ]));
}

function validCount(raw) {
  const n = Number(raw);
  return String(raw).trim() !== '' && Number.isInteger(n) && n >= 0 && n <= STOREROOM_LABEL_MAX_COPIES;
}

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
  const [skipQrById, setSkipQrById] = useState({});
  const [preview, setPreview] = useState(null);
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [printedAt, setPrintedAt] = useState('');
  const submittingRef = useRef(false);

  const printedSession = useRef(false);
  useEffect(() => {
    if (!open) {
      printedSession.current = false;
      return;
    }
    if (submittingRef.current || printedSession.current) return;
    setRoomId(String(locationId || ''));
    setCopiesById(stockCopies(items, locationId, requireRoom));
    setApplyAll('1');
    setSkipQrById({});
    setPreview(null);
    setResults(null);
    setError('');
    setPrintedAt('');
    submittingRef.current = false;
  }, [open, items, locationId, requireRoom]);

  const payloadItems = useMemo(() => (items || []).map((row) => {
    const id = String(row.assembly_id);
    const copies = Number(copiesById[id]);
    return {
      assembly_id: id,
      sku: row.sku,
      copies,
      skip_qr: skipQrById[id] === true,
      allow_missing_photo: skipQrById[id] === true,
    };
  }).filter(item => item.copies > 0), [items, copiesById, skipQrById]);

  const totalLabels = useMemo(() => totalStoreroomPhysicalLabels(payloadItems), [payloadItems]);

  const invalid = items.some(row => !validCount(copiesById[String(row.assembly_id)]));
  const ready = !invalid && payloadItems.length > 0 && (!requireRoom || Boolean(roomId));
  useEffect(() => {
    if (submittingRef.current || printedSession.current) return;
    setPreview(null);
    setResults(null);
    setError('');
    setPrintedAt('');
  }, [payloadItems, roomId]);

  if (!open) return null;

  const activeLocation = requireRoom ? roomId : (locationId || roomId);

  async function runPreview() {
    setError('');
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
      setError(labelErrorText(err, 'Preview failed'));
    } finally {
      setBusy(false);
    }
  }

  async function confirmPrint({ reprintFailed = false } = {}) {
    if (submittingRef.current || busy || !ready || (results && !reprintFailed)) return;
    if (requireRoom && !String(roomId || '').trim()) {
      setError('Choose a source storeroom before printing.');
      return;
    }
    const toSend = reprintFailed
      ? payloadItems.filter((row) => (results?.results || []).find((r) => r.assembly_id === row.assembly_id && ['failed', 'unsent'].includes(r.status)))
      : payloadItems;
    if (!toSend.length) return;
    submittingRef.current = true;
    setBusy(true);
    setError('');
    try {
      const stamp = printedAt || new Date().toISOString();
      toSend.forEach((row) => validateStoreroomLabelCopies(row.copies));
      setPrintedAt(stamp);
      const previous = results?.results || [];
      await dispatchStoreroomRows(toSend, row => printStoreroomLabels({
        location_id: activeLocation,
        printed_at: stamp,
        items: [row],
        client_print_id: newPrintId(),
        client_source: 'storeroom_portal',
      }), updates => {
        printedSession.current = true;
        const byId = new Map([...previous, ...updates].map(r => [r.assembly_id, r]));
        setResults({ results: Array.from(byId.values()) });
      });
    } catch (err) {
      setError(labelErrorText(err, 'Print request failed.'));
    } finally {
      submittingRef.current = false;
      setBusy(false);
    }
  }

  const failed = (results?.results || []).filter((r) => ['failed', 'unsent'].includes(r.status));
  const unknown = (results?.results || []).filter((r) => r.status === 'unknown');

  return (
    <div
      className="products-adjust-modal-overlay warehouse-label-print-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="storeroom-label-print-title"
      onClick={(e) => {
        if (!busy && e.target.classList.contains('products-adjust-modal-overlay')) onClose();
      }}
    >
      <div className="products-adjust-modal warehouse-label-print-modal sr-label-sheet">
        <h2 id="storeroom-label-print-title" className="products-adjust-modal__title">
          Print storeroom labels
        </h2>
        {requireRoom ? (
          <label className="products-adjust-modal__label">
            Source storeroom
            <select
              className="warehouse-label-print-modal__dim-select"
              value={roomId}
              onChange={(e) => {
                setRoomId(e.target.value);
                setCopiesById(stockCopies(items, e.target.value, requireRoom));
              }}
              disabled={busy || Boolean(results)}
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
        <div className="sr-print-summary">
          <span>{items.length} selected</span>
          <strong>{invalid ? 'Check quantities' : totalLabels + (totalLabels === 1 ? ' label' : ' labels')}</strong>
        </div>
        <p className="sr-print-hint">One label per outer package, plus one for any remainder. Unpackaged items use whole units. Enter 0 to skip.</p>
        <div className="sr-print-tools">
          <label>Copies each
            <input type="number" min={1} max={STOREROOM_LABEL_MAX_COPIES} value={applyAll}
              disabled={busy || Boolean(results)} onChange={e => setApplyAll(e.target.value)} />
          </label>
          <button type="button" className="kitwe-btn-secondary"
            disabled={busy || Boolean(results) || !validCount(applyAll) || Number(applyAll) < 1}
            onClick={() => setCopiesById(Object.fromEntries(items.map(row => [row.assembly_id, Number(applyAll)])))}>
            Apply to all
          </button>
          <button type="button" className="kitwe-btn-secondary" disabled={busy || Boolean(results)}
            onClick={() => setCopiesById(stockCopies(items, activeLocation, requireRoom))}>Use stock</button>
        </div>
        {items.map(row => {
          const id = String(row.assembly_id);
          const qty = onHand(row, activeLocation, requireRoom);
          const { description } = labelAllocation(row, qty);
          const count = copiesById[id] ?? '';
          const setCount = value => setCopiesById(prev => ({ ...prev, [id]: value }));
          return (
            <section key={id} className="sr-print-card">
              <div>
                <code>{row.sku}</code>
                <strong>{row.parent_name && row.variant_name ? row.parent_name + ' · ' + row.variant_name : row.name}</strong>
                <span>On hand <b>{qty == null ? '—' : qty.toLocaleString()} {row.default_uom}</b></span>
                {description && <div>{description}</div>}
              </div>
              <label>Labels
                <input type="number" min={0} max={STOREROOM_LABEL_MAX_COPIES}
                  aria-label={'Copies for ' + row.sku} aria-invalid={!validCount(count)}
                  value={count} disabled={busy || Boolean(results)} onChange={e => setCount(e.target.value)} />
              </label>
              {!validCount(count) && <div className="sr-print-warning">
                Enter a whole number from 0 to {STOREROOM_LABEL_MAX_COPIES.toLocaleString()}.
              </div>}
              <details><summary>Label options</summary>
                <label><input type="checkbox" checked={skipQrById[id] === true} disabled={busy || Boolean(results)}
                  onChange={e => setSkipQrById(p => ({ ...p, [id]: e.target.checked }))} /> Print without QR</label>
              </details>
            </section>
          );
        })}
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
                    style={{ imageRendering: 'pixelated', width: 320, maxWidth: '100%', height: 'auto' }}
                  />
                ) : null}
                {lab.missing_photo ? <p className="storeroom-alert is-error">{lab.error || 'Missing photo'}</p> : null}
                {lab.printed_stamp ? <p>{lab.printed_stamp}</p> : null}
              </div>
            ))}
          </div>
        ) : null}
        {results?.results ? (
          <p role="status">
            {results.results.filter(r => ['sent', 'queued'].includes(r.status)).reduce((sum, r) => sum + r.copies, 0)} of {totalLabels} labels sent or queued
          </p>
        ) : null}
        {results?.results ? (
          <ul>
            {results.results.map((r) => (
              <li key={r.assembly_id}>
                {r.sku} · {r.copies} labels · {r.status}
                {r.error ? ` — ${r.error}` : ''}
              </li>
            ))}
          </ul>
        ) : null}
        {unknown.length ? (
          <p className="storeroom-alert">Check the printer before printing again. Unconfirmed items may already have printed and are excluded from retry.</p>
        ) : null}
        <div className="products-adjust-modal__actions">
          <button type="button" className="kitwe-btn-secondary" disabled={busy} onClick={onClose}>
            {results ? 'Close' : 'Cancel'}
          </button>
          <button type="button" className="kitwe-btn-secondary" disabled={busy || !ready} onClick={runPreview}>
            {submittingRef.current ? 'Sending…' : busy ? '…' : 'Preview'}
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
            disabled={busy || !ready || Boolean(results)}
            onClick={() => confirmPrint()}
          >
            Print {totalLabels} label{totalLabels === 1 ? '' : 's'}
          </button>
          {failed.length ? (
            <button type="button" className="kitwe-btn-secondary" disabled={busy} onClick={() => confirmPrint({ reprintFailed: true })}>
              Send failed or unsent only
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
