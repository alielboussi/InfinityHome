import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { postSetFarmWarehouseFootprint } from '../services/carpentryCatalogApi';
import {
  formatWarehouseVolumeM3,
  parseWarehouseFootprintMeters,
  readWarehouseFootprintM,
  warehouseFootprintCapacityM3,
  warehouseUtilizationPercent,
} from '../utils/farmWarehouseFootprint';

export default function FarmWarehouseFootprintPanel({
  warehouse,
  stockM3 = 0,
  linesWithVolume = 0,
  linesMissingDims = 0,
  canEdit = false,
  hideDimensions = false,
  capacityM3: capacityOverride,
  title,
  onSaved,
  onError,
}) {
  const saved = useMemo(() => readWarehouseFootprintM(warehouse), [warehouse]);
  const [lengthM, setLengthM] = useState(saved.lengthM);
  const [widthM, setWidthM] = useState(saved.widthM);
  const [heightM, setHeightM] = useState(saved.heightM);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setLengthM(saved.lengthM);
    setWidthM(saved.widthM);
    setHeightM(saved.heightM);
  }, [saved.lengthM, saved.widthM, saved.heightM, warehouse?.id]);

  const footprintMeters = useMemo(
    () => parseWarehouseFootprintMeters(lengthM, widthM, heightM),
    [lengthM, widthM, heightM],
  );
  const derivedCapacity = useMemo(
    () => warehouseFootprintCapacityM3(footprintMeters),
    [footprintMeters],
  );
  const capacityM3 = capacityOverride !== undefined ? capacityOverride : derivedCapacity;
  const utilization = warehouseUtilizationPercent(stockM3, capacityM3);
  const label = String(warehouse?.label || warehouse?.name || 'Warehouse').trim();
  const heading = title || `Warehouse space — ${label}`;

  const handleSave = useCallback(async () => {
    const id = String(warehouse?.id || '').trim();
    if (!id) return;
    const parsed = parseWarehouseFootprintMeters(lengthM, widthM, heightM);
    const anyDim = String(lengthM || '').trim()
      || String(widthM || '').trim()
      || String(heightM || '').trim();
    if (anyDim && !parsed) {
      onError?.('Warehouse size must be three positive numbers in metres (length × width × height).');
      return;
    }
    setSaving(true);
    onError?.('');
    try {
      if (!parsed) {
        throw new Error('Enter length, width, and height in metres.');
      }
      const result = await postSetFarmWarehouseFootprint({
        locationId: id,
        lengthM: parsed.length_m,
        widthM: parsed.width_m,
        heightM: parsed.height_m,
      });
      const metadata = result?.metadata || {
        warehouse_footprint: parsed,
      };
      onSaved?.(id, metadata);
    } catch (err) {
      onError?.(err?.message || 'Failed to save warehouse size');
    } finally {
      setSaving(false);
    }
  }, [warehouse?.id, lengthM, widthM, heightM, onError, onSaved]);

  return (
    <section className="farm-warehouse-footprint" aria-labelledby="farm-warehouse-footprint-title">
      <h2 id="farm-warehouse-footprint-title" className="farm-warehouse-footprint__title">
        {heading}
      </h2>
      {hideDimensions ? null : (
      <p className="farm-warehouse-footprint__hint">
        Set the warehouse interior in metres (L × W × H). Stock below uses each product&apos;s dimensions × on-hand qty (m³).
      </p>
      )}
      {hideDimensions ? null : (
      <div className="farm-warehouse-footprint__dims">
        <label className="farm-warehouse-footprint__field">
          <span>Length (m)</span>
          <input
            type="number"
            min="0"
            step="any"
            className="kitwe-cell-input"
            value={lengthM}
            disabled={!canEdit || saving}
            onChange={(e) => setLengthM(e.target.value)}
          />
        </label>
        <label className="farm-warehouse-footprint__field">
          <span>Width (m)</span>
          <input
            type="number"
            min="0"
            step="any"
            className="kitwe-cell-input"
            value={widthM}
            disabled={!canEdit || saving}
            onChange={(e) => setWidthM(e.target.value)}
          />
        </label>
        <label className="farm-warehouse-footprint__field">
          <span>Height (m)</span>
          <input
            type="number"
            min="0"
            step="any"
            className="kitwe-cell-input"
            value={heightM}
            disabled={!canEdit || saving}
            onChange={(e) => setHeightM(e.target.value)}
          />
        </label>
        {canEdit ? (
          <button
            type="button"
            className="kitwe-btn kitwe-btn-primary kitwe-btn-compact farm-warehouse-footprint__save"
            disabled={saving}
            onClick={handleSave}
          >
            {saving ? 'Saving…' : 'Save size'}
          </button>
        ) : null}
      </div>
      )}
      <div className="farm-warehouse-footprint__stats">
        <div>
          <span className="farm-warehouse-footprint__stat-label">Stock on list</span>
          <strong className="farm-warehouse-footprint__stat-value">
            {formatWarehouseVolumeM3(stockM3)} m³
          </strong>
          {linesMissingDims > 0 ? (
            <span className="farm-warehouse-footprint__stat-note">
              {linesMissingDims} line{linesMissingDims === 1 ? '' : 's'} without dimensions (not counted)
            </span>
          ) : null}
        </div>
        <div>
          <span className="farm-warehouse-footprint__stat-label">Warehouse capacity</span>
          <strong className="farm-warehouse-footprint__stat-value">
            {capacityM3 != null ? `${formatWarehouseVolumeM3(capacityM3)} m³` : '—'}
          </strong>
        </div>
        <div>
          <span className="farm-warehouse-footprint__stat-label">Used</span>
          <strong className="farm-warehouse-footprint__stat-value">
            {utilization != null ? `${utilization.toLocaleString('en-US', { maximumFractionDigits: 1 })}%` : '—'}
          </strong>
        </div>
      </div>
      {utilization != null && capacityM3 > 0 ? (
        <div
          className="farm-warehouse-footprint__bar"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={capacityM3}
          aria-valuenow={Math.min(stockM3, capacityM3)}
          aria-label={`${label} volume used`}
        >
          <div
            className={`farm-warehouse-footprint__bar-fill${utilization > 100 ? ' is-over' : ''}`}
            style={{ width: `${Math.min(100, utilization)}%` }}
          />
        </div>
      ) : null}
      {linesWithVolume === 0 && stockM3 === 0 ? (
        <p className="farm-warehouse-footprint__empty">No volumetric stock on this list yet.</p>
      ) : null}
    </section>
  );
}