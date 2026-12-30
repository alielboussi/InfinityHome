import React from 'react';
import {
  STOREROOM_PACKAGING_MODES,
  breakdownFromBaseUnits,
  emptyStoreroomPackaging,
  formatStoreroomPackagingSummary,
  packagingIsEnabled,
  unitsFromPackagingEntry,
} from '../utils/storeroomPackaging';

const MODE_OPTIONS = [
  { value: STOREROOM_PACKAGING_MODES.UNIT, label: 'Units only' },
  { value: STOREROOM_PACKAGING_MODES.PACKET_UNIT, label: 'Packets → Units' },
  { value: STOREROOM_PACKAGING_MODES.BOX_UNIT, label: 'Boxes → Units' },
  { value: STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT, label: 'Boxes → Packets → Units' },
];

export default function StoreroomPackagingFields({
  packaging,
  onChange,
  boxes,
  packets,
  loose,
  onStockChange,
  showStock = true,
  stockMode = 'opening',
  quantityEntry = 'packaging',
  onQuantityEntryChange,
  uomLabel = 'units',
  configLocked = false,
}) {
  const pkg = packaging || emptyStoreroomPackaging();
  const setField = (patch) => onChange({ ...pkg, ...patch, enabled: true });
  const enabled = packagingIsEnabled(pkg);
  const total = (() => {
    try {
      return unitsFromPackagingEntry(pkg, { boxes, packets, loose });
    } catch {
      return 0;
    }
  })();
  const live = breakdownFromBaseUnits(total, pkg);
  const showBoxes = enabled && (pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT
    || pkg.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT);
  const showPackets = enabled && (pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT
    || pkg.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT);
  const showUpp = enabled && (pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT
    || pkg.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT);
  const showPpb = enabled && pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT;
  const showUpb = enabled && pkg.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT;
  const packagingEntry = quantityEntry === 'packaging';
  const unitsPerBox = pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT
    ? (Number(pkg.packets_per_box) || 0) * (Number(pkg.units_per_packet) || 0)
    : Number(pkg.units_per_box) || 0;

  return (
    <div className="storeroom-packaging-fields">
      {configLocked ? null : (
      <label className="storeroom-switch">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => onChange(e.target.checked
            ? {
              ...pkg,
              enabled: true,
              mode: pkg.mode === 'unit' ? STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT : pkg.mode,
            }
            : emptyStoreroomPackaging())}
        />
        Does this material come in packaging?
      </label>
      )}
      {enabled ? (
        <p className="storeroom-help">
          Production departments deduct stock using the individual base unit
          {uomLabel ? ` (${uomLabel})` : ''}
          . Boxes and packets are only a way to count — they are never added together with the total.
        </p>
      ) : null}
      {enabled && !configLocked ? (
        <>
          <div className="storeroom-field">
            <span>Packaging type</span>
            <select
              className="kitwe-form-control"
              value={pkg.mode}
              onChange={(e) => setField({ mode: e.target.value })}
            >
              {MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <h3 className="storeroom-card__title" style={{ fontSize: '0.95rem', marginBottom: 0 }}>
            Packaging configuration
          </h3>
          {showPpb ? (
            <div className="storeroom-field">
              <span>Packets per box <span className="req">*</span></span>
              <input
                className="kitwe-form-control kitwe-form-control--qty"
                type="number"
                min={1}
                step={1}
                value={pkg.packets_per_box || ''}
                onChange={(e) => setField({ packets_per_box: e.target.value })}
              />
            </div>
          ) : null}
          {showUpp ? (
            <div className="storeroom-field">
              <span>Units per packet <span className="req">*</span></span>
              <input
                className="kitwe-form-control kitwe-form-control--qty"
                type="number"
                min={1}
                step={1}
                value={pkg.units_per_packet || ''}
                onChange={(e) => setField({ units_per_packet: e.target.value })}
              />
            </div>
          ) : null}
          {showUpb ? (
            <div className="storeroom-field">
              <span>Units per box <span className="req">*</span></span>
              <input
                className="kitwe-form-control kitwe-form-control--qty"
                type="number"
                min={1}
                step={1}
                value={pkg.units_per_box || ''}
                onChange={(e) => setField({ units_per_box: e.target.value })}
              />
            </div>
          ) : null}
          {unitsPerBox > 0 ? (
            <p className="storeroom-help">Automatically calculated: 1 box = {unitsPerBox.toLocaleString()} units.</p>
          ) : null}
          <p className="warehouse-field-hint">{formatStoreroomPackagingSummary(pkg)}</p>
        </>
      ) : null}
      {enabled && onQuantityEntryChange ? (
        <div className="storeroom-segment" role="group" aria-label="Quantity entry">
          <button
            type="button"
            className={packagingEntry ? 'is-on' : ''}
            onClick={() => onQuantityEntryChange('packaging')}
          >
            Enter packaging quantities
          </button>
          <button
            type="button"
            className={!packagingEntry ? 'is-on' : ''}
            onClick={() => onQuantityEntryChange('direct')}
          >
            Enter total base units
          </button>
        </div>
      ) : null}
      {showStock && (!enabled || packagingEntry) ? (
        <div>
          {enabled ? (
            <h3 className="storeroom-card__title" style={{ fontSize: '0.95rem' }}>
              {stockMode === 'receive' ? 'Receiving' : 'Opening stock'}
            </h3>
          ) : null}
          {showBoxes && enabled ? (
            <div className="storeroom-field">
              <span>{stockMode === 'receive' ? 'Full boxes to receive' : 'Full boxes'}</span>
              <input
                className="kitwe-form-control kitwe-form-control--qty"
                type="number"
                min={0}
                step={1}
                value={boxes}
                onChange={(e) => onStockChange({ boxes: e.target.value, packets, loose })}
              />
            </div>
          ) : null}
          {showPackets && enabled ? (
            <div className="storeroom-field">
              <span>{stockMode === 'receive' ? 'Additional packets to receive' : 'Additional packets'}</span>
              <input
                className="kitwe-form-control kitwe-form-control--qty"
                type="number"
                min={0}
                step={1}
                value={packets}
                onChange={(e) => onStockChange({ boxes, packets: e.target.value, loose })}
              />
            </div>
          ) : null}
          <div className="storeroom-field">
            <span>
              {enabled
                ? (stockMode === 'receive' ? 'Additional loose units' : 'Additional loose units')
                : (stockMode === 'receive' ? 'Units to receive' : 'Opening quantity')}
            </span>
            <input
              className="kitwe-form-control kitwe-form-control--qty"
              type="number"
              min={0}
              step="any"
              value={loose}
              onChange={(e) => onStockChange({ boxes, packets, loose: e.target.value })}
            />
          </div>
          {enabled ? (
            <div className="storeroom-live-total" role="status">
              <em>{stockMode === 'receive' ? 'Receiving' : 'Total opening stock'}</em>
              <strong>{Number(live.total || 0).toLocaleString()} {uomLabel}</strong>
              <p className="storeroom-help" style={{ marginTop: 8 }}>
                Equivalent to (do not add these together):
                {' '}
                {live.boxes} boxes · {live.packets} packets · {live.loose} loose
                {' '}
                = {Number(live.total || 0).toLocaleString()} {uomLabel}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
