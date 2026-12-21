import { assemblyUnitsPerCarton, boxCountFromFinishedUnits, finishedUnitsFromBoxCount } from '../utils/warehouseUnitsPerCarton';
import { farmInventoryBoxCount, farmInventoryFinishedUnits } from '../utils/farmBoxStock';

/** Box Qty / Unit / Box / Total Qty when units per box > 1. Input is always Box Qty. */
export default function WarehouseBoxedStockPanel({
  storedQty = 0,
  unitsPerBox = 1,
  farmStored = false,
  editable = false,
  inputValue,
  onInputChange,
  onInputKeyDown,
  disabled = false,
  ariaLabel = 'Box qty',
  saveButton = null,
}) {
  const per = assemblyUnitsPerCarton({ units_per_carton: unitsPerBox });
  const stored = Math.max(0, Math.floor(Number(storedQty) || 0));
  const finished = farmStored ? farmInventoryFinishedUnits(stored, per) : stored;
  const boxesFromStock = farmStored
    ? farmInventoryBoxCount(stored, per)
    : boxCountFromFinishedUnits(finished, per);
  if (per <= 1) {
    if (!editable) {
      return <span className="kitwe-catalog-product-row__stock-readonly">{finished}</span>;
    }
    return (
      <div className="floor2-stock-editor farm-stock-on-hand">
        <input
          type="number"
          min="0"
          step="1"
          className="kitwe-cell-input farm-stock-on-hand-input"
          value={inputValue}
          disabled={disabled}
          onChange={onInputChange}
          onKeyDown={onInputKeyDown}
          aria-label={ariaLabel}
        />
        {saveButton}
      </div>
    );
  }
  const draftBoxes = editable
    ? Math.max(0, Math.floor(Number(inputValue) || 0))
    : boxesFromStock;
  const totalQty = finishedUnitsFromBoxCount(draftBoxes, per);
  return (
    <div className="warehouse-boxed-stock">
      <div className="warehouse-boxed-stock__row">
        <span className="warehouse-boxed-stock__label">Box Qty</span>
        {editable ? (
          <input
            type="number"
            min="0"
            step="1"
            className="kitwe-cell-input warehouse-boxed-stock__input"
            value={inputValue}
            disabled={disabled}
            onChange={onInputChange}
            onKeyDown={onInputKeyDown}
            aria-label={ariaLabel}
          />
        ) : (
          <span className="warehouse-boxed-stock__value">{draftBoxes}</span>
        )}
      </div>
      <div className="warehouse-boxed-stock__row">
        <span className="warehouse-boxed-stock__label">Unit / Box</span>
        <span className="warehouse-boxed-stock__value">{per}</span>
      </div>
      <div className="warehouse-boxed-stock__row">
        <span className="warehouse-boxed-stock__label">Total Qty</span>
        <span className="warehouse-boxed-stock__value">{totalQty}</span>
      </div>
      <div className="warehouse-boxed-stock__hint">Box Qty × Unit / Box</div>
      {editable ? saveButton : null}
    </div>
  );
}
