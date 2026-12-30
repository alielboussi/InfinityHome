import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { postSetFarmWarehouseFootprint } from '../services/carpentryCatalogApi';
import {
  formatWarehouseVolumeM3,
  parseExcludedCapacityM3,
  parseWarehouseFootprintMeters,
  readWarehouseFootprintM,
  warehouseFootprintCapacityM3,
  warehouseUtilizationPercent,
} from '../utils/farmWarehouseFootprint';
import { locationCapacitySummary } from '../utils/storeroomVolume';

export default function FarmWarehouseFootprintPanel({
  warehouse,
  stockM3 = 0,
  stockM2 = 0,
  linesWithVolume = 0,
  linesMissingDims = 0,
  canEdit = false,
  hideDimensions = false,
  showStats = true,
  capacityM3: capacityOverride,
  title,
  onSaved,
  onError,
}) {
  const saved = useMemo(() => readWarehouseFootprintM(warehouse), [warehouse]);
  const footprintSet = Boolean(parseWarehouseFootprintMeters(saved.lengthM, saved.widthM, saved.heightM));
  const [lengthM, setLengthM] = useState(saved.lengthM);
  const [widthM, setWidthM] = useState(saved.widthM);
  const [heightM, setHeightM] = useState(saved.heightM);
  const [excludedM3, setExcludedM3] = useState(saved.excludedM3 || '');
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(!footprintSet);

  useEffect(() => {
    setLengthM(saved.lengthM);
    setWidthM(saved.widthM);
    setHeightM(saved.heightM);
    setExcludedM3(saved.excludedM3 || '');
    setEditing(!parseWarehouseFootprintMeters(saved.lengthM, saved.widthM, saved.heightM));
  }, [saved.lengthM, saved.widthM, saved.heightM, saved.excludedM3, warehouse?.id]);

  const footprintMeters = useMemo(
    () => parseWarehouseFootprintMeters(lengthM, widthM, heightM),
    [lengthM, widthM, heightM],
  );
  const capSummary = locationCapacitySummary({
    lengthM,
    widthM,
    heightM,
    excludedM3: excludedM3 || 0,
    occupiedM3: stockM3,
  });
  const capacityM3 = capacityOverride !== undefined ? capacityOverride : capSummary.usableM3;
  const utilization = warehouseUtilizationPercent(stockM3, capacityM3);
  const label = String(warehouse?.label || warehouse?.name || 'Warehouse').trim();
  const heading = title || `Warehouse space — ${label}`;

  const handleSave = useCallback(async () => {
    const id = String(warehouse?.id || '').trim();
    if (!id) return;
    const parsed = footprintMeters || parseWarehouseFootprintMeters(lengthM, widthM, heightM);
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
      const excluded = parseExcludedCapacityM3(excludedM3, warehouseFootprintCapacityM3(parsed));
      const result = await postSetFarmWarehouseFootprint({
        locationId: id,
        lengthM: parsed.length_m,
        widthM: parsed.width_m,
        heightM: parsed.height_m,
        excludedM3: excluded,
      });
      const metadata = result?.metadata || {
        warehouse_footprint: parsed,
      };
      onSaved?.(id, metadata);
      setEditing(false);
    } catch (err) {
      onError?.(err?.message || 'Failed to save warehouse size');
    } finally {
      setSaving(false);
    }
  }, [warehouse?.id, lengthM, widthM, heightM, excludedM3, footprintMeters, onError, onSaved]);

  const handleCancelEdit = useCallback(() => {
    setLengthM(saved.lengthM);
    setWidthM(saved.widthM);
    setHeightM(saved.heightM);
    setExcludedM3(saved.excludedM3 || '');
    setEditing(false);
    onError?.('');
  }, [saved.lengthM, saved.widthM, saved.heightM, saved.excludedM3, onError]);

  const fieldsLocked = !canEdit || saving || (footprintSet && !editing);
  const showSave = canEdit && (!footprintSet || editing);

  return (
    <section className="farm-warehouse-footprint" aria-labelledby="farm-warehouse-footprint-title">
      <h2 id="farm-warehouse-footprint-title" className="farm-warehouse-footprint__title">
        {heading}
      </h2>
      {hideDimensions ? null : (
      <p className="farm-warehouse-footprint__hint">
        Set interior size in metres (L × W × H). Optional excluded m³ covers aisles, columns and access space (cannot exceed gross capacity). Geometric free volume does not guarantee physical fit or safe stacking.
      </p>
      )}
      {hideDimensions ? null : (
      <div className="farm-warehouse-footprint__dims">
        <div className="farm-warehouse-footprint__labels" aria-hidden="true">
          <span>Length (m)</span>
          <span>Width (m)</span>
          <span>Height (m)</span>
          <span>Excluded (m³)</span>
        </div>
        <div className="farm-warehouse-footprint__controls">
          <input
            type="number"
            min="0"
            step="any"
            className="kitwe-cell-input farm-warehouse-footprint__ctl"
            value={lengthM}
            disabled={fieldsLocked}
            readOnly={fieldsLocked}
            aria-label="Length (m)"
            onChange={(e) => setLengthM(e.target.value)}
          />
          <input
            type="number"
            min="0"
            step="any"
            className="kitwe-cell-input farm-warehouse-footprint__ctl"
            value={widthM}
            disabled={fieldsLocked}
            readOnly={fieldsLocked}
            aria-label="Width (m)"
            onChange={(e) => setWidthM(e.target.value)}
          />
          <input
            type="number"
            min="0"
            step="any"
            className="kitwe-cell-input farm-warehouse-footprint__ctl"
            value={heightM}
            disabled={fieldsLocked}
            readOnly={fieldsLocked}
            aria-label="Height (m)"
            onChange={(e) => setHeightM(e.target.value)}
          />
          <input
            type="number"
            min="0"
            step="any"
            className="kitwe-cell-input farm-warehouse-footprint__ctl"
            value={excludedM3}
            disabled={fieldsLocked}
            readOnly={fieldsLocked}
            aria-label="Excluded unusable space (m³)"
            placeholder="Excluded m³"
            onChange={(e) => setExcludedM3(e.target.value)}
          />
          {canEdit && footprintSet && !editing ? (
            <button
              type="button"
              className="kitwe-btn farm-warehouse-footprint__edit farm-warehouse-footprint__ctl"
              onClick={() => setEditing(true)}
            >
              Edit
            </button>
          ) : null}
          {canEdit && showSave ? (
            <button
              type="button"
              className="kitwe-btn kitwe-btn-primary farm-warehouse-footprint__save farm-warehouse-footprint__ctl"
              disabled={saving}
              onClick={handleSave}
            >
              {saving ? 'Saving…' : 'Save size'}
            </button>
          ) : null}
          {canEdit && showSave && footprintSet ? (
            <button
              type="button"
              className="kitwe-btn farm-warehouse-footprint__cancel farm-warehouse-footprint__ctl"
              disabled={saving}
              onClick={handleCancelEdit}
            >
              Cancel
            </button>
          ) : null}
        </div>
      </div>
      )}
      {showStats ? (
      <>
      <div className="farm-warehouse-footprint__stats">
        <div>
          <span className="farm-warehouse-footprint__stat-label">Stock on list</span>
          <strong className="farm-warehouse-footprint__stat-value">
            {formatWarehouseVolumeM3(stockM3)} m³
            {Number(stockM2) > 0 ? ` · ${formatWarehouseVolumeM3(stockM2)} m²` : ''}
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
            {capacityM3 != null ? `${formatWarehouseVolumeM3(capacityM3)} m³ usable` : '—'}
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
      {linesWithVolume === 0 && stockM3 === 0 && Number(stockM2) <= 0 ? (
        <p className="farm-warehouse-footprint__empty">No volumetric stock on this list yet.</p>
      ) : null}
      </>
      ) : null}
    </section>
  );
}