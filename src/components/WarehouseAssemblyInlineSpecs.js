/** Inline dimensions (cm) + calculated volume (m³). */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { patchWarehouseAssemblyFields } from '../services/warehouseCatalog';
import {
  formatAssemblyDimensions,
  formatAssemblyVolumeAmount,
  assemblySpaceMeasure,
  assemblyStockQty,
} from '../utils/warehouseAssemblySpecs';
import {
  formatWarehouseSetDimensionsLabel,
  formatWarehouseSetTotalVolumeAmount,
} from '../utils/warehouseSetAssemblySpecs';

function volumeSourceAssembly(assembly, dimL, dimW, dimH) {
  const hasLw = dimL !== '' && dimL != null && dimW !== '' && dimW != null;
  if (hasLw) {
    return { dim_length: dimL, dim_width: dimW, dim_height: dimH };
  }
  return assembly;
}

function spaceSuperscript(unit) {
  return unit === 'm2' ? <>m<sup>2</sup></> : <>m<sup>3</sup></>;
}

function VolumeM3Value({ assembly, dimL, dimW, dimH, stockQty }) {
  const source = volumeSourceAssembly(assembly, dimL, dimW, dimH);
  const qty = assemblyStockQty(stockQty);
  const total = assemblySpaceMeasure(source, stockQty);
  const unit = assemblySpaceMeasure(source, 1);
  if (!total && !unit) return '—';
  if (qty <= 0 && unit) {
    return (
      <>
        {formatAssemblyVolumeAmount(source, 1)}{' '}
        {spaceSuperscript(unit.unit)}
        <span className="warehouse-inline-spec__volume-hint"> / unit (0 in stock)</span>
      </>
    );
  }
  if (!total) return '—';
  return (
    <>
      {formatAssemblyVolumeAmount(source, stockQty)}{' '}
      {spaceSuperscript(total.unit)}
    </>
  );
}

function volumeLabel(assembly, dimL, dimW, dimH, stockQty) {
  const source = volumeSourceAssembly(assembly, dimL, dimW, dimH);
  const space = assemblySpaceMeasure(source, stockQty)
    || assemblySpaceMeasure(source, 1);
  const unitTag = space?.unit === 'm2' ? 'm²' : 'm³';
  return assemblyStockQty(stockQty) > 0 ? `Total ${unitTag}:` : `Unit ${unitTag}:`;
}

function numOrEmpty(value) {
  if (value == null || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : '';
}

export default function WarehouseAssemblyInlineSpecs({
  assembly,
  stockQty = 0,
  volumeQtyUnit = 'in stock',
  canEdit,
  onUpdated,
  onError,
  /** When set: read-only dims/volume from factory set recipe components. */
  setRecipeLines = null,
  resolveSetComponent = null,
  volumePeers = [],
  showDimFieldLabels = false,
  dimensionQtyLines = null,
}) {
  const [dimL, setDimL] = useState(() => numOrEmpty(assembly?.dim_length));
  const [dimW, setDimW] = useState(() => numOrEmpty(assembly?.dim_width));
  const [dimH, setDimH] = useState(() => numOrEmpty(assembly?.dim_height));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDimL(numOrEmpty(assembly?.dim_length));
    setDimW(numOrEmpty(assembly?.dim_width));
    setDimH(numOrEmpty(assembly?.dim_height));
  }, [assembly?.id, assembly?.dim_length, assembly?.dim_width, assembly?.dim_height]);

  const saveDims = useCallback(async () => {
    if (!canEdit || !assembly?.id || saving) return;
    setSaving(true);
    try {
      const patch = await patchWarehouseAssemblyFields(assembly.id, {
        dim_length: dimL,
        dim_width: dimW,
        dim_height: dimH,
      });
      onUpdated?.(assembly.id, {
        dim_length: patch.dim_length,
        dim_width: patch.dim_width,
        dim_height: patch.dim_height,
      });
    } catch (err) {
      onError?.(err?.message || 'Failed to save dimensions');
    } finally {
      setSaving(false);
    }
  }, [assembly?.id, canEdit, dimH, dimL, dimW, onError, onUpdated, saving]);

  const setDerived = Boolean(setRecipeLines?.length && typeof resolveSetComponent === 'function');
  const setDimDisplay = setDerived
    ? (formatWarehouseSetDimensionsLabel(setRecipeLines, resolveSetComponent) || '—')
    : '';
  const dimDisplay = setDerived ? setDimDisplay : (formatAssemblyDimensions(assembly) || '—');
  const volumeTitle = useMemo(() => {
    if (setDerived) {
      const amount = formatWarehouseSetTotalVolumeAmount(
        setRecipeLines,
        resolveSetComponent,
        stockQty,
        volumePeers,
      );
      if (amount == null) {
        return 'Set volume is the sum of component m³ × qty per set × sets on hand';
      }
      return `Component m³ per set × ${stockQty} ${volumeQtyUnit} = ${amount} m³`;
    }
    const src = volumeSourceAssembly(assembly, dimL, dimW, dimH);
    const amount = formatAssemblyVolumeAmount(src, stockQty);
    if (amount == null) {
      return `Enter length and width in cm (height optional). L×W is m²; L×W×H is m³ × qty ${volumeQtyUnit}`;
    }
    const hMissing = src?.dim_height == null || src?.dim_height === ''
      || !(Number(src.dim_height) > 0);
    if (hMissing) {
      return `L × W (cm) × ${stockQty} ${volumeQtyUnit} ÷ 10,000 = ${amount} m³ (height not entered; 1 m used)`;
    }
    return `L × W × H (cm) × ${stockQty} ${volumeQtyUnit} ÷ 1,000,000 = ${amount} m³`;
  }, [
    assembly,
    dimH,
    dimL,
    dimW,
    resolveSetComponent,
    setDerived,
    setRecipeLines,
    stockQty,
    volumePeers,
    volumeQtyUnit,
  ]);

  const qtyLines = Array.isArray(dimensionQtyLines) && dimensionQtyLines.length > 1
    ? dimensionQtyLines
    : null;
  if (qtyLines) {
    return (
      <div className="warehouse-assembly-card__specs">
        <div className="warehouse-inline-spec warehouse-inline-spec--locked">
          <span className="warehouse-inline-spec__label">Dimension</span>
          <span className="warehouse-inline-spec__dim-qty-lines">
            {qtyLines.map((line) => (
              <span key={line.assemblyId || line.text} className="warehouse-inline-spec__dim-qty-line">
                {line.text}
              </span>
            ))}
          </span>
        </div>
        <div className="warehouse-inline-spec warehouse-inline-spec--locked">
          <span className="warehouse-inline-spec__label">
            {volumeLabel(assembly, dimL, dimW, dimH, stockQty)}
          </span>
          <span className="warehouse-inline-spec__value">
            <VolumeM3Value assembly={assembly} dimL={dimL} dimW={dimW} dimH={dimH} stockQty={stockQty} />
          </span>
        </div>
      </div>
    );
  }

  if (setDerived) {
    const setVolDisplay = formatWarehouseSetTotalVolumeAmount(
      setRecipeLines,
      resolveSetComponent,
      stockQty,
      volumePeers,
    );
    return (
      <div className="warehouse-assembly-card__specs">
        <div className="warehouse-inline-spec warehouse-inline-spec--locked">
          <span className="warehouse-inline-spec__label">Dimension:</span>
          <span
            className="warehouse-inline-spec__value"
            title="Summed from component L × W × H (cm) × qty per set"
          >
            {dimDisplay}
          </span>
        </div>
        <div className="warehouse-inline-spec warehouse-inline-spec--locked">
          <span className="warehouse-inline-spec__label">Total m³:</span>
          <span
            className="warehouse-inline-spec__value warehouse-inline-spec__value--calc"
            title={volumeTitle}
          >
            {setVolDisplay == null ? '—' : (
              <>
                {setVolDisplay}{' '}
                m<sup>3</sup>
              </>
            )}
          </span>
        </div>
      </div>
    );
  }

  if (!canEdit) {
    return (
      <div className="warehouse-assembly-card__specs">
        <div className="warehouse-inline-spec">
          <span className="warehouse-inline-spec__label">Dimension:</span>
          <span className="warehouse-inline-spec__value">{dimDisplay}</span>
        </div>
        <div className="warehouse-inline-spec warehouse-inline-spec--locked">
          <span className="warehouse-inline-spec__label">
            {volumeLabel(assembly, dimL, dimW, dimH, stockQty)}
          </span>
          <span className="warehouse-inline-spec__value">
            <VolumeM3Value assembly={assembly} dimL={dimL} dimW={dimW} dimH={dimH} stockQty={stockQty} />
          </span>
        </div>
      </div>
    );
  }

  const dimInput = (value, setValue, label, ariaLabel) => (
    <span className="warehouse-inline-spec__dim-cell">
      {showDimFieldLabels ? (
        <span className="warehouse-inline-spec__dim-tag">{label}</span>
      ) : null}
      <input
        type="number"
        min="0"
        step="any"
        className="warehouse-inline-spec__input"
        value={value}
        placeholder={label}
        aria-label={ariaLabel}
        disabled={saving}
        onChange={(e) => setValue(e.target.value)}
        onBlur={saveDims}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
      />
    </span>
  );

  return (
    <div className="warehouse-assembly-card__specs">
      <div className="warehouse-inline-spec warehouse-inline-spec--edit">
        <span className="warehouse-inline-spec__label">Dimension:</span>
        <span className="warehouse-inline-spec__dims">
          {dimInput(dimL, setDimL, 'L', 'Length cm')}
          <span className="warehouse-inline-spec__sep" aria-hidden>×</span>
          {dimInput(dimW, setDimW, 'W', 'Width cm')}
          <span className="warehouse-inline-spec__sep" aria-hidden>×</span>
          {dimInput(dimH, setDimH, 'H', 'Height cm')}
        </span>
      </div>
      <div className="warehouse-inline-spec warehouse-inline-spec--locked">
          <span className="warehouse-inline-spec__label">
            {volumeLabel(assembly, dimL, dimW, dimH, stockQty)}
          </span>
          <span
            className="warehouse-inline-spec__value warehouse-inline-spec__value--calc"
            title={volumeTitle}
          >
          <VolumeM3Value assembly={assembly} dimL={dimL} dimW={dimW} dimH={dimH} stockQty={stockQty} />
        </span>
      </div>
    </div>
  );
}
