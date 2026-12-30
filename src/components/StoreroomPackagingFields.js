import React, { useMemo, useState } from 'react';
import { FaCheck } from 'react-icons/fa';
import {
  PACKAGING_PRESETS,
  PACKAGING_SUPPLY_OPTIONS,
  applyPresetToPackaging,
  emptyStoreroomPackaging,
  formatStoreroomPackagingSummary,
  packagingConfigReady,
  packagingHierarchyLines,
  packagingIsEnabled,
  packagingTypeLabel,
  unitsFromPackagingEntry,
} from '../utils/storeroomPackaging';
import { formatVolumeM3, occupiedVolumeFromEntry, storageEnvelopeVolumeM3 } from '../utils/storeroomVolume';

const DIM_UNITS = [
  { value: 'mm', label: 'mm' },
  { value: 'cm', label: 'cm' },
  { value: 'm', label: 'm' },
];

function PackagingSupplyDropdown({ value, onSelect, disabled }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const selected = PACKAGING_SUPPLY_OPTIONS.find((opt) => opt.id === value) || PACKAGING_SUPPLY_OPTIONS[0];
  const filtered = useMemo(() => {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return PACKAGING_SUPPLY_OPTIONS;
    return PACKAGING_SUPPLY_OPTIONS.filter((opt) => (
      opt.label.toLowerCase().includes(q) || String(opt.description || '').toLowerCase().includes(q)
    ));
  }, [query]);

  return (
    <div className="storeroom-supply-dropdown">
      <button
        type="button"
        className="storeroom-supply-dropdown__toggle"
        aria-expanded={open}
        aria-haspopup="listbox"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        <span>
          <strong>{selected.label}</strong>
          <em>{selected.description}</em>
        </span>
      </button>
      {open ? (
        <div className="storeroom-supply-dropdown__panel" role="listbox" aria-label="Packaging supply">
          <input
            className="kitwe-form-control"
            type="search"
            value={query}
            placeholder="Search packaging type"
            aria-label="Search packaging type"
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul>
            {filtered.map((opt) => (
              <li key={opt.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={opt.id === selected.id}
                  className={opt.id === selected.id ? 'is-on' : ''}
                  onClick={() => {
                    onSelect(opt.id);
                    setOpen(false);
                    setQuery('');
                  }}
                >
                  {opt.id === selected.id ? <FaCheck aria-hidden className="storeroom-segment__check" /> : null}
                  <span>
                    <strong>{opt.label}</strong>
                    <em>{opt.description}</em>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function LevelDims({ level, onChange }) {
  const vol = storageEnvelopeVolumeM3(level);
  return (
    <details className="storeroom-pack-dims">
      <summary>External dimensions (optional)</summary>
      <div className="storeroom-dim-row">
        <label className="storeroom-field">
          <span>Length</span>
          <input
            className="kitwe-form-control kitwe-form-control--qty"
            type="number"
            min={0}
            step="any"
            value={level.length ?? ''}
            onChange={(e) => onChange({ length: e.target.value })}
          />
        </label>
        <label className="storeroom-field">
          <span>Width</span>
          <input
            className="kitwe-form-control kitwe-form-control--qty"
            type="number"
            min={0}
            step="any"
            value={level.width ?? ''}
            onChange={(e) => onChange({ width: e.target.value })}
          />
        </label>
        <label className="storeroom-field">
          <span>Height</span>
          <input
            className="kitwe-form-control kitwe-form-control--qty"
            type="number"
            min={0}
            step="any"
            value={level.height ?? ''}
            onChange={(e) => onChange({ height: e.target.value })}
          />
        </label>
        <label className="storeroom-field">
          <span>Unit</span>
          <select
            className="kitwe-form-control"
            value={level.dim_unit || 'cm'}
            onChange={(e) => onChange({ dim_unit: e.target.value })}
          >
            {DIM_UNITS.map((u) => (
              <option key={u.value} value={u.value}>{u.label}</option>
            ))}
          </select>
        </label>
      </div>
      <p className="storeroom-help">
        {vol == null
          ? 'Volume appears when length, width and height are entered.'
          : `Volume per ${packagingTypeLabel(level.type, level.custom_name).toLowerCase()}: ${formatVolumeM3(vol)} m³`}
      </p>
    </details>
  );
}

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
  unitDims = null,
}) {
  const pkg = packaging || emptyStoreroomPackaging();
  const enabled = packagingIsEnabled(pkg);
  const ready = packagingConfigReady(pkg);
  const [variableOn, setVariableOn] = useState(Array.isArray(pkg.variable_draft) && pkg.variable_draft.length > 0);
  const levels = pkg.levels || [];

  const setPkg = (next) => onChange(next);
  const patchLevel = (index, patch) => {
    const nextLevels = levels.map((lvl, i) => (i === index ? { ...lvl, ...patch } : lvl));
    setPkg({ ...pkg, enabled: true, levels: nextLevels });
  };

  let total = 0;
  let totalError = '';
  try {
    total = unitsFromPackagingEntry(pkg, { boxes, packets, loose, variable_containers: pkg.variable_draft });
  } catch (err) {
    totalError = err.message;
  }

  const vol = occupiedVolumeFromEntry(pkg, { boxes, packets, loose, variable_containers: pkg.variable_draft }, unitDims);
  const summaryLines = packagingHierarchyLines(pkg, uomLabel);
  const packagingEntry = quantityEntry === 'packaging';
  const outerLabel = levels[0] ? packagingTypeLabel(levels[0].type, levels[0].custom_name) : 'Boxes';
  const inner = levels[1] ? packagingTypeLabel(levels[1].type, levels[1].custom_name) : 'Packets';

  return (
    <div className="storeroom-packaging-fields">
      {configLocked ? null : (
        <div className="storeroom-segment" role="group" aria-label="Does this material come in packaging?">
          <button
            type="button"
            className={!enabled ? 'is-on' : ''}
            aria-pressed={!enabled}
            onClick={() => setPkg(emptyStoreroomPackaging())}
          >
            {!enabled ? <FaCheck aria-hidden className="storeroom-segment__check" /> : null}
            No — Individual units
          </button>
          <button
            type="button"
            className={enabled ? 'is-on' : ''}
            aria-pressed={enabled}
            onClick={() => setPkg(enabled
              ? pkg
              : applyPresetToPackaging(pkg, PACKAGING_PRESETS.BOXES_PACKETS_UNITS))}
          >
            {enabled ? <FaCheck aria-hidden className="storeroom-segment__check" /> : null}
            Yes — Configure packaging
          </button>
        </div>
      )}
      {configLocked ? null : (
        <div className="storeroom-field">
          <span>How is this product supplied?</span>
          <PackagingSupplyDropdown
            value={enabled ? (pkg.preset || PACKAGING_PRESETS.BOXES_PACKETS_UNITS) : PACKAGING_PRESETS.INDIVIDUAL_UNITS}
            onSelect={(id) => {
              if (id === PACKAGING_PRESETS.INDIVIDUAL_UNITS) setPkg(emptyStoreroomPackaging());
              else setPkg(applyPresetToPackaging(pkg, id));
            }}
          />
        </div>
      )}
      {enabled ? (
        <p className="storeroom-help">
          Production deducts the base unit{uomLabel ? ` (${uomLabel})` : ''}. Packaging is only for counting and storage space.
        </p>
      ) : null}
      {enabled && !configLocked ? (
        <>
          {levels.map((lvl, index) => (
            <div key={lvl.id} className="storeroom-pack-level">
              <h3 className="storeroom-card__title" style={{ fontSize: '0.95rem', marginBottom: 0 }}>
                {packagingTypeLabel(lvl.type, lvl.custom_name)}
              </h3>
              {lvl.type === 'custom' ? (
                <div className="storeroom-field">
                  <span>Name</span>
                  <input
                    className="kitwe-form-control"
                    value={lvl.custom_name || ''}
                    onChange={(e) => patchLevel(index, { custom_name: e.target.value })}
                  />
                </div>
              ) : null}
              <div className="storeroom-field">
                <span>
                  {levels[index + 1]
                    ? `${packagingTypeLabel(levels[index + 1].type, levels[index + 1].custom_name)}s per ${packagingTypeLabel(lvl.type, lvl.custom_name).toLowerCase()}`
                    : `${uomLabel} per ${packagingTypeLabel(lvl.type, lvl.custom_name).toLowerCase()}`}
                  {' '}
                  <span className="req">*</span>
                </span>
                <input
                  className="kitwe-form-control kitwe-form-control--qty"
                  type="number"
                  min={lvl.type === 'roll' ? 0 : 1}
                  step={lvl.type === 'roll' ? 'any' : 1}
                  value={lvl.child_count || ''}
                  onChange={(e) => patchLevel(index, { child_count: e.target.value })}
                />
              </div>
              <LevelDims level={lvl} onChange={(patch) => patchLevel(index, patch)} />
            </div>
          ))}
          {pkg.preset === PACKAGING_PRESETS.CUSTOM ? (
            <div className="storeroom-variant-card__actions">
              <button
                type="button"
                className="kitwe-btn-secondary"
                onClick={() => setPkg({
                  ...pkg,
                  levels: [...levels, {
                    id: `lvl_custom_${levels.length + 1}`,
                    type: 'box',
                    child_count: '',
                    occupancy: 'rigid',
                    length: '',
                    width: '',
                    height: '',
                    dim_unit: 'cm',
                  }],
                })}
              >
                Add packaging level
              </button>
              {levels.length > 1 ? (
                <button
                  type="button"
                  className="kitwe-btn-secondary"
                  onClick={() => setPkg({ ...pkg, levels: levels.slice(0, -1) })}
                >
                  Remove last level
                </button>
              ) : null}
            </div>
          ) : null}
          <p className="warehouse-field-hint">
            {ready ? formatStoreroomPackagingSummary(pkg, uomLabel) : 'Enter packaging quantities to calculate totals.'}
          </p>
        </>
      ) : null}
      {enabled && onQuantityEntryChange ? (
        <div className="storeroom-segment" role="group" aria-label="Quantity entry">
          <button
            type="button"
            className={packagingEntry ? 'is-on' : ''}
            aria-pressed={packagingEntry}
            onClick={() => onQuantityEntryChange('packaging')}
          >
            {packagingEntry ? <FaCheck aria-hidden className="storeroom-segment__check" /> : null}
            Enter packaging quantities
          </button>
          <button
            type="button"
            className={!packagingEntry ? 'is-on' : ''}
            aria-pressed={!packagingEntry}
            onClick={() => onQuantityEntryChange('direct')}
          >
            {!packagingEntry ? <FaCheck aria-hidden className="storeroom-segment__check" /> : null}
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
          {enabled && levels.length >= 1 ? (
            <div className="storeroom-field">
              <span>{stockMode === 'receive' ? `Full ${outerLabel.toLowerCase()}s to receive` : `Full ${outerLabel.toLowerCase()}s`}</span>
              <input
                className="kitwe-form-control kitwe-form-control--qty"
                type="number"
                min={0}
                step={levels[0]?.type === 'roll' ? 'any' : 1}
                value={boxes}
                onChange={(e) => onStockChange({ boxes: e.target.value, packets, loose })}
              />
            </div>
          ) : null}
          {enabled && levels.length >= 2 ? (
            <div className="storeroom-field">
              <span>{stockMode === 'receive' ? `Additional ${inner.toLowerCase()}s to receive` : `Additional ${inner.toLowerCase()}s`}</span>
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
                ? `Additional loose ${uomLabel}`
                : (stockMode === 'receive' ? `${uomLabel} to receive` : 'Opening quantity')}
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
          {enabled && !configLocked ? (
            <label className="storeroom-switch">
              <input
                type="checkbox"
                checked={variableOn}
                onChange={(e) => {
                  setVariableOn(e.target.checked);
                  if (!e.target.checked) setPkg({ ...pkg, variable_draft: [] });
                  else setPkg({ ...pkg, variable_draft: [{ base_qty: '', length: '', width: '', height: '', dim_unit: 'cm' }] });
                }}
              />
              Variable-content containers (unequal bags)
            </label>
          ) : null}
          {variableOn ? (
            <div>
              {(pkg.variable_draft || []).map((row, i) => (
                <div key={`var-${i}`} className="storeroom-dim-row">
                  <label className="storeroom-field">
                    <span>Container {i + 1} {uomLabel}</span>
                    <input
                      className="kitwe-form-control kitwe-form-control--qty"
                      type="number"
                      min={0}
                      step="any"
                      value={row.base_qty || ''}
                      onChange={(e) => {
                        const next = [...(pkg.variable_draft || [])];
                        next[i] = { ...next[i], base_qty: e.target.value };
                        setPkg({ ...pkg, variable_draft: next });
                      }}
                    />
                  </label>
                </div>
              ))}
              <button
                type="button"
                className="kitwe-btn-secondary"
                onClick={() => setPkg({
                  ...pkg,
                  variable_draft: [...(pkg.variable_draft || []), { base_qty: '' }],
                })}
              >
                Add container
              </button>
            </div>
          ) : null}
          {enabled ? (
            <div className="storeroom-live-total" role="status">
              <em>{stockMode === 'receive' ? 'Receiving' : 'Total opening stock'}</em>
              {ready && !totalError ? (
                <strong>{Number(total || 0).toLocaleString()} {uomLabel}</strong>
              ) : (
                <p className="storeroom-help">{totalError || 'Enter packaging quantities to calculate totals.'}</p>
              )}
              {summaryLines.length ? (
                <p className="storeroom-help" style={{ marginTop: 8 }}>
                  {summaryLines.join(' · ')}
                </p>
              ) : null}
              <p className="storeroom-help">
                Estimated occupied space:{' '}
                {vol.complete ? `${formatVolumeM3(vol.occupiedM3)} m³` : 'Capacity estimate incomplete — dimensions required.'}
                {vol.estimated ? ' (estimate)' : ''}
              </p>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
