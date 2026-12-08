/** Inline dimensions (cm) + calculated volume (m³). */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { patchWarehouseAssemblyFields } from '../services/warehouseCatalog';
import {
  formatAssemblyDimensions,
  formatAssemblyVolumeAmount,
} from '../utils/warehouseAssemblySpecs';
import {
  formatWarehouseSetDimensionsLabel,
  formatWarehouseSetTotalVolumeAmount,
} from '../utils/warehouseSetAssemblySpecs';

function volumeSourceAssembly(assembly, dimL, dimW, dimH) {
  const draftComplete = [dimL, dimW, dimH].every((v) => v !== '' && v != null);
  if (draftComplete) {
    return { dim_length: dimL, dim_width: dimW, dim_height: dimH };
  }
  return assembly;
}

function VolumeM3Value({ assembly, dimL, dimW, dimH, stockQty }) {
  const source = volumeSourceAssembly(assembly, dimL, dimW, dimH);
  const amount = formatAssemblyVolumeAmount(source, stockQty);
  if (amount == null) return '—';
  return (
    <>
      {amount}{' '}
      m<sup>3</sup>
    </>
  );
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
      return `Enter length, width, and height in cm; total volume is unit size × qty ${volumeQtyUnit} (m³)`;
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
          <span className="warehouse-inline-spec__label">Dimensions:</span>
          <span
            className="warehouse-inline-spec__value"
            title="Summed from component L × W × H (cm) × qty per set"
          >
            {dimDisplay}
          </span>
        </div>
        <div className="warehouse-inline-spec warehouse-inline-spec--locked">
          <span className="warehouse-inline-spec__label">Total volume (m³):</span>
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
          <span className="warehouse-inline-spec__label">Dimensions:</span>
          <span className="warehouse-inline-spec__value">{dimDisplay}</span>
        </div>
        <div className="warehouse-inline-spec warehouse-inline-spec--locked">
          <span className="warehouse-inline-spec__label">Total volume (m³):</span>
          <span className="warehouse-inline-spec__value">
            <VolumeM3Value assembly={assembly} dimL={dimL} dimW={dimW} dimH={dimH} stockQty={stockQty} />
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="warehouse-assembly-card__specs">
      <div className="warehouse-inline-spec warehouse-inline-spec--edit">
        <span className="warehouse-inline-spec__label">Dimensions:</span>
        <span className="warehouse-inline-spec__dims">
          <input
            type="number"
            min="0"
            step="any"
            className="warehouse-inline-spec__input"
            value={dimL}
            placeholder="L"
            aria-label="Length cm"
            disabled={saving}
            onChange={(e) => setDimL(e.target.value)}
            onBlur={saveDims}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          />
          <span className="warehouse-inline-spec__sep" aria-hidden>×</span>
          <input
            type="number"
            min="0"
            step="any"
            className="warehouse-inline-spec__input"
            value={dimW}
            placeholder="W"
            aria-label="Width cm"
            disabled={saving}
            onChange={(e) => setDimW(e.target.value)}
            onBlur={saveDims}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          />
          <span className="warehouse-inline-spec__sep" aria-hidden>×</span>
          <input
            type="number"
            min="0"
            step="any"
            className="warehouse-inline-spec__input"
            value={dimH}
            placeholder="H"
            aria-label="Height cm"
            disabled={saving}
            onChange={(e) => setDimH(e.target.value)}
            onBlur={saveDims}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
          />
          <span className="warehouse-inline-spec__unit">cm</span>
        </span>
      </div>
      <div className="warehouse-inline-spec warehouse-inline-spec--locked">
        <span className="warehouse-inline-spec__label">Total volume (m³):</span>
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
