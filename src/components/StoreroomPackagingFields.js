import React from 'react';
import {
  STOREROOM_PACKAGING_MODES,
  breakdownFromBaseUnits,
  emptyStoreroomPackaging,
  formatStoreroomPackagingSummary,
  unitsFromPackagingEntry,
} from '../utils/storeroomPackaging';

export default function StoreroomPackagingFields({
  packaging,
  onChange,
  boxes,
  packets,
  loose,
  onStockChange,
  showStock = true,
  stockMode = 'opening',
}) {
  const pkg = packaging || emptyStoreroomPackaging();
  const setField = (patch) => onChange({ ...pkg, ...patch, enabled: true });
  const total = (() => {
    try {
      return unitsFromPackagingEntry(pkg, { boxes, packets, loose });
    } catch {
      return 0;
    }
  })();
  const live = breakdownFromBaseUnits(total, pkg);

  return (
    <div className="storeroom-packaging-fields">
      <label className="warehouse-field-hint" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <input
          type="checkbox"
          checked={pkg.enabled === true}
          onChange={(e) => onChange(e.target.checked
            ? { ...pkg, enabled: true, mode: pkg.mode === 'unit' ? STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT : pkg.mode }
            : emptyStoreroomPackaging())}
        />
        Packaging
      </label>
      {pkg.enabled ? (
        <>
          <select
            className="kitwe-form-control"
            value={pkg.mode}
            onChange={(e) => setField({ mode: e.target.value })}
          >
            <option value={STOREROOM_PACKAGING_MODES.UNIT}>Individual units only</option>
            <option value={STOREROOM_PACKAGING_MODES.PACKET_UNIT}>Packets of units</option>
            <option value={STOREROOM_PACKAGING_MODES.BOX_UNIT}>Boxes of units</option>
            <option value={STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT}>Boxes of packets of units</option>
          </select>
          {pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT || pkg.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT ? (
            <input
              className="kitwe-form-control kitwe-form-control--qty"
              type="number"
              min={1}
              step={1}
              placeholder="Units per packet"
              value={pkg.units_per_packet || ''}
              onChange={(e) => setField({ units_per_packet: e.target.value })}
            />
          ) : null}
          {pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT ? (
            <input
              className="kitwe-form-control kitwe-form-control--qty"
              type="number"
              min={1}
              step={1}
              placeholder="Packets per box"
              value={pkg.packets_per_box || ''}
              onChange={(e) => setField({ packets_per_box: e.target.value })}
            />
          ) : null}
          {pkg.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT ? (
            <input
              className="kitwe-form-control kitwe-form-control--qty"
              type="number"
              min={1}
              step={1}
              placeholder="Units per box"
              value={pkg.units_per_box || ''}
              onChange={(e) => setField({ units_per_box: e.target.value })}
            />
          ) : null}
          <p className="warehouse-field-hint">{formatStoreroomPackagingSummary(pkg)}</p>
        </>
      ) : null}
      {showStock ? (
        <div className="kitwe-component-row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
          {pkg.enabled && (pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT || pkg.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) ? (
            <input
              className="kitwe-form-control kitwe-form-control--qty"
              type="number"
              min={0}
              step={1}
              placeholder={stockMode === 'receive' ? 'Add boxes' : 'Boxes'}
              value={boxes}
              onChange={(e) => onStockChange({ boxes: e.target.value, packets, loose })}
            />
          ) : null}
          {pkg.enabled && (pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT || pkg.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) ? (
            <input
              className="kitwe-form-control kitwe-form-control--qty"
              type="number"
              min={0}
              step={1}
              placeholder={stockMode === 'receive' ? 'Add packets' : 'Packets'}
              value={packets}
              onChange={(e) => onStockChange({ boxes, packets: e.target.value, loose })}
            />
          ) : null}
          <input
            className="kitwe-form-control kitwe-form-control--qty"
            type="number"
            min={0}
            step="any"
            placeholder={stockMode === 'receive' ? 'Add units' : 'Loose / total units'}
            value={loose}
            onChange={(e) => onStockChange({ boxes, packets, loose: e.target.value })}
          />
          {pkg.enabled ? (
            <span className="warehouse-field-hint">Total {live.total} units</span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
