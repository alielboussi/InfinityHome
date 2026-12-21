import React, { useEffect, useState } from 'react';
import { FaTag } from 'react-icons/fa';
import {
  fetchProductionLabelPreview,
  printWarehouseProductionLabel,
} from '../services/warehouseProductionApi';
import {
  downloadWarehouseProductionLabelPdf,
  openWarehouseProductionLabelPdfPreview,
} from '../utils/warehouseProductionLabelPdf';

function normalizeLabelPngBase64(raw) {
  return String(raw || '')
    .trim()
    .replace(/^data:image\/png;base64,/i, '')
    .replace(/\s+/g, '');
}

/**
 * @param {{ name: string, sku: string, defaultCopies?: number }} item
 */
export default function WarehouseProductionLabelPrintDialog({
  open,
  item,
  onClose,
}) {
  const name = String(item?.name || '').trim();
  const sku = String(item?.sku || '').trim();
  const color = String(item?.color || '').trim();
  const boxUnitsPerCarton = Math.max(0, Math.floor(Number(item?.boxUnitsPerCarton) || 0));
  const photoFloor = String(item?.photoFloor || item?.photo_floor || 'floor1').trim() || 'floor1';
  const dimLength = item?.dimLength ?? item?.dim_length ?? '';
  const dimWidth = item?.dimWidth ?? item?.dim_width ?? '';
  const dimHeight = item?.dimHeight ?? item?.dim_height ?? '';
  const dimensionsDisplay = String(item?.dimensionsDisplay || '').trim();
  const catalogNumber = String(item?.catalogNumber || item?.catalog_number || '').trim().toUpperCase();
  const [copies, setCopies] = useState(1);
  const [copiesInput, setCopiesInput] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [previewPng, setPreviewPng] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!open) return;
    const n = Math.max(1, Math.floor(Number(item?.defaultCopies) || 1));
    setCopies(n);
    setCopiesInput(String(n));
    setWarning('');
    setDone(false);
    setPreviewPng('');
    setError('');
    if (!name || !sku) return undefined;
    let cancelled = false;
    setBusy(true);
    (async () => {
      try {
        const prev = await fetchProductionLabelPreview({
          name,
          sku,
          color,
          boxUnitsPerCarton,
          dimLength,
          dimWidth,
          dimHeight,
          photoFloor,
          catalogNumber,
        });
        if (cancelled) return;
        const png = normalizeLabelPngBase64(prev?.label_preview_png_base64);
        if (!png) throw new Error('Could not build label preview.');
        setPreviewPng(png);
      } catch (err) {
        if (!cancelled) setError(err?.message || 'Could not build label preview.');
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => { cancelled = true; };
  }, [open, item?.defaultCopies, item?.color, name, sku, color, boxUnitsPerCarton, dimLength, dimWidth, dimHeight, photoFloor, catalogNumber]);

  if (!open) return null;

  const commitCopiesInput = (raw) => {
    const n = Math.max(1, Math.floor(Number(String(raw ?? '').trim()) || 0));
    setCopies(n);
    setCopiesInput(String(n));
    return n;
  };

  const close = () => {
    if (busy) return;
    onClose();
  };

  const labelPrintParams = (printCopies) => ({
    name,
    sku,
    copies: printCopies,
    color,
    boxUnitsPerCarton,
    dimLength,
    dimWidth,
    dimHeight,
    photoFloor,
    catalogNumber,
  });

  const safePdfFilename = () => {
    const slug = sku.replace(/[^\w.-]+/g, '_').slice(0, 40) || 'label';
    return `warehouse-label-${slug}.pdf`;
  };

  const onPreviewPdf = async () => {
    if (!name || !sku || busy) return;
    const printCopies = commitCopiesInput(copiesInput);
    setBusy(true);
    setError('');
    setWarning('');
    try {
      let png = previewPng;
      if (!png) {
        const prev = await fetchProductionLabelPreview(labelPrintParams(printCopies));
        png = normalizeLabelPngBase64(prev?.label_preview_png_base64);
        if (png) setPreviewPng(png);
      }
      png = normalizeLabelPngBase64(png);
      if (!png) throw new Error('Could not build label preview.');
      openWarehouseProductionLabelPdfPreview(png, printCopies);
    } catch (err) {
      setError(err?.message || 'PDF preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const onDownloadPdf = async () => {
    if (!name || !sku || busy) return;
    const printCopies = commitCopiesInput(copiesInput);
    setBusy(true);
    setError('');
    try {
      let png = previewPng;
      if (!png) {
        const prev = await fetchProductionLabelPreview(labelPrintParams(printCopies));
        png = normalizeLabelPngBase64(prev?.label_preview_png_base64);
        if (png) setPreviewPng(png);
      }
      png = normalizeLabelPngBase64(png);
      if (!png) throw new Error('Could not build label preview.');
      downloadWarehouseProductionLabelPdf(png, printCopies, safePdfFilename());
    } catch (err) {
      setError(err?.message || 'PDF download failed.');
    } finally {
      setBusy(false);
    }
  };

  const onPrint = async () => {
    if (!name || !sku || busy) return;
    const printCopies = commitCopiesInput(copiesInput);
    setBusy(true);
    setError('');
    setWarning('');
    try {
      const result = await printWarehouseProductionLabel(labelPrintParams(printCopies));
      const printedPng = normalizeLabelPngBase64(result.labelPreviewPngBase64);
      if (printedPng) setPreviewPng(printedPng);
      setWarning(String(result.labelPrintWarning || '').trim());
      setDone(true);
    } catch (err) {
      setError(err?.message || 'Label print failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="products-adjust-modal-overlay warehouse-label-print-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="warehouse-label-print-title"
      onClick={(e) => {
        if (e.target.classList.contains('products-adjust-modal-overlay')) close();
      }}
    >
      <div className="products-adjust-modal warehouse-label-print-modal">
        <h2 id="warehouse-label-print-title" className="products-adjust-modal__title">
          Print warehouse label
        </h2>
        <p className="products-adjust-modal__meta warehouse-label-print-modal__name">{name}</p>
        <p className="warehouse-label-print-modal__sku">
          <code>{sku}</code>
        </p>
        {color ? (
          <p className="warehouse-label-print-modal__color">
            Color: <strong>{color}</strong>
          </p>
        ) : null}
        {boxUnitsPerCarton > 1 ? (
          <p className="warehouse-label-print-modal__color">
            Pack: <strong>1 Box = {boxUnitsPerCarton} Units</strong>
          </p>
        ) : null}
        {dimensionsDisplay ? (
          <p className="warehouse-label-print-modal__color">
            Dimensions: <strong>{dimensionsDisplay}</strong>
          </p>
        ) : null}
        {catalogNumber ? (
          <p className="warehouse-label-print-modal__color">
            Cat. #: <strong>{catalogNumber}</strong>
          </p>
        ) : null}

        <div className="warehouse-label-print-modal__qty">
          <span className="products-adjust-modal__label">Label copies</span>
          <div className="warehouse-label-print-modal__qty-controls">
            <button
              type="button"
              className="warehouse-label-print-modal__qty-btn"
              onClick={() => {
                const next = Math.max(1, copies - 1);
                setCopies(next);
                setCopiesInput(String(next));
              }}
              disabled={busy || copies <= 1}
              aria-label="Decrease copies"
            >
              −
            </button>
            <input
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              className="warehouse-label-print-modal__qty-input"
              value={copiesInput}
              disabled={busy}
              aria-label="Label copies"
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '');
                setCopiesInput(digits);
                if (digits) {
                  setCopies(Math.max(1, Math.floor(Number(digits) || 0)));
                }
              }}
              onBlur={() => commitCopiesInput(copiesInput)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitCopiesInput(copiesInput);
                }
              }}
            />
            <button
              type="button"
              className="warehouse-label-print-modal__qty-btn"
              onClick={() => {
                const next = copies + 1;
                setCopies(next);
                setCopiesInput(String(next));
              }}
              disabled={busy}
              aria-label="Increase copies"
            >
              +
            </button>
          </div>
        </div>

        <div className="warehouse-label-print-modal__preview">
          <p className="warehouse-label-print-modal__preview-caption">Preview of 1 label (80 × 68 mm)</p>
          {previewPng ? (
            <img
              className="warehouse-label-print-modal__preview-img"
              src={`data:image/png;base64,${previewPng}`}
              alt="Label preview at 80 by 68 millimetres"
            />
          ) : (
            <p className="warehouse-label-print-modal__preview-caption">
              {busy ? 'Loading preview…' : 'Preview unavailable.'}
            </p>
          )}
        </div>

        {error ? (
          <p className="warehouse-label-print-modal__error" role="alert">{error}</p>
        ) : null}
        {warning ? (
          <p className="warehouse-label-print-modal__warn" role="status">{warning}</p>
        ) : null}
        {done && !error && !warning ? (
          <p className="warehouse-label-print-modal__ok" role="status">
            Sent {copies} label{copies === 1 ? '' : 's'} to the printer queue.
          </p>
        ) : null}

        <div className="products-adjust-modal__actions warehouse-label-print-modal__actions">
          {!done ? (
            <>
              <button
                type="button"
                className="warehouse-catalog-action-btn warehouse-catalog-action-btn--primary"
                onClick={onPrint}
                disabled={busy || !name || !sku}
              >
                {busy ? 'Working…' : 'Print labels (Zebra)'}
              </button>
              <button
                type="button"
                className="warehouse-catalog-action-btn"
                onClick={onPreviewPdf}
                disabled={busy || !name || !sku}
              >
                Open PDF preview
              </button>
              <button
                type="button"
                className="warehouse-catalog-action-btn"
                onClick={onDownloadPdf}
                disabled={busy || !name || !sku}
              >
                Download PDF
              </button>
            </>
          ) : (
            <>
              {previewPng ? (
                <button
                  type="button"
                  className="warehouse-catalog-action-btn"
                  onClick={() => openWarehouseProductionLabelPdfPreview(previewPng, copies)}
                  disabled={busy}
                >
                  Open PDF preview
                </button>
              ) : null}
            </>
          )}
          <button type="button" className="warehouse-card-btn" onClick={close} disabled={busy}>
            {done ? 'Close' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function WarehouseLabelPrintIconButton({ onClick, title = 'Print warehouse label', disabled }) {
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
