import React from 'react';
import {
  formatWarehouseVolumeM3,
  readWarehouseFootprintCapacityM3,
  warehouseUtilizationPercent,
} from '../utils/farmWarehouseFootprint';

export default function FarmWarehouseFootprintAllSummary({
  summaries = [],
  onSelectWarehouse,
}) {
  if (!summaries.length) return null;
  return (
    <section className="farm-warehouse-footprint-all" aria-label="Warehouse volume by location">
      <h2 className="farm-warehouse-footprint__title">Warehouse volume</h2>
      <p className="farm-warehouse-footprint__hint">
        Stock m³ from product dimensions × qty at each warehouse. Tap a warehouse chip to set size or edit details.
      </p>
      <div className="farm-warehouse-footprint-all__grid">
        {summaries.map((row) => {
          const wh = row.warehouse;
          const key = String(wh?.key || wh?.id || row.label);
          const label = String(wh?.label || wh?.name || row.label || 'Warehouse');
          const capacityM3 = row.capacityM3 ?? readWarehouseFootprintCapacityM3(wh);
          const utilization = row.utilization ?? warehouseUtilizationPercent(row.stockM3, capacityM3);
          return (
            <button
              key={key}
              type="button"
              className="farm-warehouse-footprint-all__card"
              onClick={() => onSelectWarehouse?.(String(wh?.key || '').toLowerCase())}
            >
              <span className="farm-warehouse-footprint-all__card-title">{label}</span>
              <span className="farm-warehouse-footprint-all__card-line">
                Stock {formatWarehouseVolumeM3(row.stockM3)} m³
                {Number(row.stockM2) > 0 ? ` · ${formatWarehouseVolumeM3(row.stockM2)} m²` : ''}
              </span>
              <span className="farm-warehouse-footprint-all__card-line">
                Capacity {capacityM3 != null ? `${formatWarehouseVolumeM3(capacityM3)} m³` : '—'}
              </span>
              <span className="farm-warehouse-footprint-all__card-pct">
                {utilization != null
                  ? `${utilization.toLocaleString('en-US', { maximumFractionDigits: 1 })}% used`
                  : 'Size not set'}
              </span>
              {utilization != null && capacityM3 > 0 ? (
                <span className="farm-warehouse-footprint__bar farm-warehouse-footprint-all__bar">
                  <span
                    className={`farm-warehouse-footprint__bar-fill${utilization > 100 ? ' is-over' : ''}`}
                    style={{ width: `${Math.min(100, utilization)}%` }}
                  />
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </section>
  );
}