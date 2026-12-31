import React, { useMemo, useState } from 'react';
import { FaCheck, FaChevronDown } from 'react-icons/fa';
import {
  PACKAGING_PRESETS,
  PACKAGING_SUPPLY_OPTIONS,
  applyPresetToPackaging,
  emptyStoreroomPackaging,
  packagingConfigReady,
  packagingIsEnabled,
  packagingTypeLabel,
  unitsFromPackagingEntry,
  legacyFieldsFromQtyByLevel,
} from '../utils/storeroomPackaging';
import { formatVolumeM3, occupiedVolumeFromEntry, storageEnvelopeVolumeM3 } from '../utils/storeroomVolume';

const DIM_UNITS = [
  { value: 'mm', label: 'mm' },
  { value: 'cm', label: 'cm' },
  { value: 'm', label: 'm' },
];

const FLEXIBLE_TYPES = new Set(['packet', 'bag', 'carrier_bag', 'sack', 'bundle']);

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
        <FaChevronDown className="storeroom-supply-dropdown__chevron" aria-hidden />
      </button>
      {open ? (
        <div className="storeroom-supply-dropdown__panel" role="listbox" aria-label="How is this product stored?">
          <input
            className="kitwe-form-control"
            type="search"
            value={query}
            placeholder="Search storage type"
            aria-label="Search storage type"
            onChange={(e) => setQuery(e.target.value)}
          />
          <ul>
            {filtered.map((opt) => (
              <li key={opt.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={opt.id === selected.id}
                  className={`storeroom-supply-dropdown__option${opt.id === selected.id ? ' is-on' : ''}`}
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

function LevelDims({ level, onChange, title, open }) {
  const vol = storageEnvelopeVolumeM3(level);
  return (
    <details className="storeroom-pack-dims" open={open || undefined} id={`pack-dims-${level.id}`}>
      <summary>{title || 'Outer size (optional)'}</summary>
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
          ? 'Space per pack appears when length, width and height are entered.'
          : `Space per ${packagingTypeLabel(level.type, level.custom_name).toLowerCase()}: ${formatVolumeM3(vol)} m³`}
      </p>
    </details>
  );
}

function Step({ n, title, children }) {
  return (
    <section className="storeroom-step">
      <h3 className="storeroom-step__title">
        <span>{String(n).padStart(2, '0')}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

function packPlural(label) {
  const raw = String(label || '').trim();
  const lower = raw.toLowerCase();
  if (lower === 'box') return 'boxes';
  if (lower === 'packet') return 'packets';
  if (lower.endsWith('s')) return lower;
  return `${lower}s`;
}

function liveBreakdownLines(levels, qtyByLevel, loose, uomLabel, variableRows) {
  const lines = [];
  levels.forEach((lvl, index) => {
    const n = Number(qtyByLevel[lvl.id] || 0);
    if (!n) return;
    const label = packagingTypeLabel(lvl.type, lvl.custom_name);
    const noun = n === 1 ? label : packPlural(label);
    let perBase = 1;
    for (let i = index; i < levels.length; i += 1) {
      perBase *= Number(levels[i].child_count) || 0;
    }
    lines.push(`${Number(n).toLocaleString()} ${noun} × ${Number(perBase).toLocaleString()} ${uomLabel}`);
  });
  const looseN = Number(loose || 0);
  if (looseN) lines.push(`${Number(looseN).toLocaleString()} Loose ${uomLabel}`);
  (variableRows || []).forEach((row) => {
    const q = Number(row.base_qty || 0);
    if (q) lines.push(`${Number(q).toLocaleString()} ${uomLabel} in mixed pack`);
  });
  return lines;
}

function pieceDimTitle(uomLabel) {
  const u = String(uomLabel || '').toLowerCase();
  if (u.includes('metre') || u.includes('meter')) return 'Individual length';
  if (u.includes('kilo') || u.includes('kg') || u.includes('gram')) return 'Individual mass unit';
  if (u.includes('litre') || u.includes('liter')) return 'Individual volume unit';
  return 'Individual piece';
}

function dimsEntered(dims) {
  if (!dims) return false;
  return storageEnvelopeVolumeM3(dims) != null;
}

export default function StoreroomPackagingFields({
  packaging,
  onChange,
  boxes,
  packets,
  loose,
  qtyByLevel,
  variableContainers,
  onStockChange,
  showStock = true,
  stockMode = 'opening',
  quantityEntry = 'packaging',
  onQuantityEntryChange,
  directQuantity = '',
  uomLabel = 'units',
  configLocked = false,
  unitDims = null,
  remainingCapacityM3 = null,
  showSections = true,
  unitDimsAnchorId = 'storeroom-unit-dims',
}) {
  const pkg = packaging || emptyStoreroomPackaging();
  const enabled = packagingIsEnabled(pkg);
  const ready = packagingConfigReady(pkg);
  const levels = pkg.levels || [];
  const derivedQtyByLevel = qtyByLevel && typeof qtyByLevel === 'object'
    ? qtyByLevel
    : {
      ...(levels[0] ? { [levels[0].id]: boxes } : {}),
      ...(levels[1] ? { [levels[1].id]: packets } : {}),
    };
  const variableRows = Array.isArray(variableContainers)
    ? variableContainers
    : [];
  const [variableOn, setVariableOn] = useState(variableRows.length > 0);
  const [openDimId, setOpenDimId] = useState('');
  const packagingEntry = !enabled || quantityEntry !== 'direct';
  const presetId = enabled ? (pkg.preset || PACKAGING_PRESETS.BOXES_PACKETS_UNITS) : PACKAGING_PRESETS.INDIVIDUAL_UNITS;
  const openingWord = stockMode === 'edit' ? 'Quantity on hand' : stockMode === 'receive' ? 'Receiving' : 'Opening quantity';
  const extraWord = stockMode === 'receive' ? 'to receive' : '(optional)';
  const supportsUnequal = levels.some((lvl) => FLEXIBLE_TYPES.has(lvl.type));

  const setPkg = (next) => onChange(next);
  const patchLevel = (index, patch) => {
    const nextLevels = levels.map((lvl, i) => (i === index ? { ...lvl, ...patch } : lvl));
    setPkg({ ...pkg, enabled: true, levels: nextLevels });
  };

  const emitStock = (nextQtyByLevel, nextLoose, nextVariable) => {
    if (!onStockChange) return;
    const qtyMap = nextQtyByLevel || derivedQtyByLevel;
    const legacy = legacyFieldsFromQtyByLevel(pkg, qtyMap, nextLoose != null ? nextLoose : loose);
    onStockChange({
      ...legacy,
      qty_by_level: qtyMap,
      variable_containers: nextVariable != null ? nextVariable : variableRows,
      quantity: !enabled ? (nextLoose != null ? nextLoose : loose) : undefined,
    });
  };

  let total = 0;
  let totalError = '';
  try {
    if (!enabled || !packagingEntry) {
      const raw = !enabled ? loose : directQuantity;
      if (raw === '' || raw == null) {
        total = null;
      } else {
        const n = Number(raw);
        if (!Number.isFinite(n) || n < 0) throw new Error('Enter a valid quantity.');
        total = n;
      }
    } else if (!ready) {
      total = null;
    } else {
      const explicit = [
        ...Object.values(derivedQtyByLevel || {}),
        loose,
        ...(variableOn ? variableRows.map((row) => row.base_qty) : []),
      ].some((v) => v !== '' && v != null && String(v).trim() !== '');
      if (!explicit) {
        total = null;
      } else {
      total = unitsFromPackagingEntry(pkg, {
        boxes,
        packets,
        loose,
        qty_by_level: derivedQtyByLevel,
        variable_containers: variableOn ? variableRows : [],
      });
      }
    }
  } catch (err) {
    totalError = err.message;
    total = null;
  }

  const vol = occupiedVolumeFromEntry(pkg, {
    boxes,
    packets,
    loose: !enabled ? loose : loose,
    qty_by_level: derivedQtyByLevel,
    variable_containers: variableOn ? variableRows : [],
    quantity: !enabled ? loose : directQuantity,
  }, unitDims);
  const breakdownLines = enabled && packagingEntry
    ? liveBreakdownLines(levels, derivedQtyByLevel, loose, uomLabel, variableOn ? variableRows : [])
    : [];

  const focusUnitDims = () => {
    const el = document.getElementById(unitDimsAnchorId);
    if (el) {
      el.scrollIntoView({ block: 'center' });
      const input = el.querySelector('input');
      if (input) input.focus();
    }
  };

  const summary = (
    <div className="storeroom-live-total" role="status">
      <em>{stockMode === 'edit' ? 'TOTAL ON HAND' : stockMode === 'receive' ? 'RECEIVING' : 'TOTAL OPENING STOCK'}</em>
      {totalError ? (
        <p className="storeroom-help">{totalError}</p>
      ) : total == null ? (
        <p className="storeroom-help">Enter a quantity to see the total.</p>
      ) : (
        <strong>{Number(total).toLocaleString()} {uomLabel}</strong>
      )}
      {breakdownLines.length && total != null ? (
        <ul className="storeroom-live-total__math">
          {breakdownLines.map((line, i) => (
            <li key={line}>{i === 0 ? line : `+ ${line}`}</li>
          ))}
        </ul>
      ) : null}
      <p className="storeroom-help">
        Occupied space:{' '}
        {total == null
          ? '—'
          : (vol.complete ? `${formatVolumeM3(vol.occupiedM3)} m³` : 'Needs pack or piece sizes to estimate space.')}
        {vol.estimated && total != null && vol.complete ? ' (estimate)' : ''}
      </p>
      {remainingCapacityM3 != null && Number.isFinite(Number(remainingCapacityM3)) ? (
        <p className="storeroom-help">
          Remaining space: {formatVolumeM3(Math.max(0, Number(remainingCapacityM3) - (total == null ? 0 : (Number(vol.occupiedM3) || 0))))} m³
        </p>
      ) : null}
    </div>
  );

  const storageBlock = configLocked ? null : (
    <div className="storeroom-field storeroom-field--storage">
      <span>How is this product stored?</span>
      <PackagingSupplyDropdown
        value={presetId}
        onSelect={(id) => {
          if (id === PACKAGING_PRESETS.INDIVIDUAL_UNITS) {
            setPkg(emptyStoreroomPackaging());
            onQuantityEntryChange?.('direct');
          } else {
            setPkg(applyPresetToPackaging(pkg, id));
            onQuantityEntryChange?.('packaging');
          }
        }}
      />
    </div>
  );

  const configBlock = enabled && !configLocked ? (
    <div className="storeroom-pack-config">
      {levels.map((lvl, index) => (
        <div key={lvl.id} className="storeroom-pack-level">
          {lvl.type === 'custom' ? (
            <div className="storeroom-field">
              <span>Pack name</span>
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
          <LevelDims
            level={lvl}
            open={openDimId === lvl.id}
            title={`${packagingTypeLabel(lvl.type, lvl.custom_name)} size (optional)`}
            onChange={(patch) => patchLevel(index, patch)}
          />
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
            Add pack level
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
    </div>
  ) : null;

  const stockBlock = !showStock ? null : (
    <div className="storeroom-stock-entry">
      {enabled && onQuantityEntryChange ? (
        <button
          type="button"
          className="storeroom-link-btn"
          onClick={() => onQuantityEntryChange(packagingEntry ? 'direct' : 'packaging')}
        >
          {packagingEntry
            ? `Enter total ${uomLabel.toLowerCase()} instead`
            : `Enter ${levels.map((l) => packagingTypeLabel(l.type, l.custom_name).toLowerCase()).join(' and ') || 'packs'} instead`}
        </button>
      ) : null}

      {enabled && !packagingEntry ? (
        <div className="storeroom-field">
          <span>{openingWord} ({uomLabel})</span>
          <input
            className="kitwe-form-control kitwe-form-control--qty"
            type="number"
            min={0}
            step="any"
            value={directQuantity}
            placeholder="Enter quantity"
            onChange={(e) => onStockChange?.({
              boxes,
              packets,
              loose,
              qty_by_level: derivedQtyByLevel,
              variable_containers: variableRows,
              quantity: e.target.value,
            })}
          />
        </div>
      ) : null}

      {(!enabled || packagingEntry) ? (
        <>
          {!enabled ? (
            <div className="storeroom-field">
              <span>{openingWord} ({uomLabel})</span>
              <input
                className="kitwe-form-control kitwe-form-control--qty"
                type="number"
                min={0}
                step="any"
                value={loose ?? ''}
                placeholder="Enter quantity"
                onChange={(e) => emitStock(derivedQtyByLevel, e.target.value)}
              />
            </div>
          ) : (
            <div className="storeroom-qty-grid">
              {levels.map((lvl, index) => {
                const label = packagingTypeLabel(lvl.type, lvl.custom_name);
                const many = packPlural(label);
                const caption = index === 0
                  ? (stockMode === 'receive' ? `Number of ${many} ${extraWord}` : `Number of ${many}`)
                  : (stockMode === 'receive' ? `Extra ${many} ${extraWord}` : `Extra ${many} ${extraWord}`);
                return (
                  <div key={lvl.id} className="storeroom-field">
                    <span>{caption}</span>
                    <input
                      className="kitwe-form-control kitwe-form-control--qty"
                      type="number"
                      min={0}
                      step={lvl.type === 'roll' ? 'any' : 1}
                      value={derivedQtyByLevel[lvl.id] ?? ''}
                      placeholder="0"
                      onChange={(e) => emitStock({ ...derivedQtyByLevel, [lvl.id]: e.target.value }, loose)}
                    />
                  </div>
                );
              })}
              <div className="storeroom-field">
                <span>Extra loose {uomLabel.toLowerCase()} {extraWord}</span>
                <input
                  className="kitwe-form-control kitwe-form-control--qty"
                  type="number"
                  min={0}
                  step="any"
                  value={loose ?? ''}
                  placeholder="0"
                  onChange={(e) => emitStock(derivedQtyByLevel, e.target.value)}
                />
              </div>
            </div>
          )}
          {enabled && supportsUnequal && !configLocked ? (
            <label className="storeroom-switch">
              <input
                type="checkbox"
                checked={variableOn}
                onChange={(e) => {
                  setVariableOn(e.target.checked);
                  emitStock(derivedQtyByLevel, loose, e.target.checked ? [{ base_qty: '' }] : []);
                }}
              />
              Each {packagingTypeLabel(levels[0]?.type, levels[0]?.custom_name).toLowerCase() || 'pack'} contains a different quantity
            </label>
          ) : null}
          {variableOn && supportsUnequal ? (
            <div>
              {variableRows.map((row, i) => (
                <div key={`var-${i}`} className="storeroom-dim-row">
                  <label className="storeroom-field">
                    <span>Pack {i + 1} ({uomLabel})</span>
                    <input
                      className="kitwe-form-control kitwe-form-control--qty"
                      type="number"
                      min={0}
                      step="any"
                      value={row.base_qty || ''}
                      onChange={(e) => {
                        const next = [...variableRows];
                        next[i] = { ...next[i], base_qty: e.target.value };
                        emitStock(derivedQtyByLevel, loose, next);
                      }}
                    />
                  </label>
                </div>
              ))}
              <button
                type="button"
                className="kitwe-btn-secondary"
                onClick={() => emitStock(derivedQtyByLevel, loose, [...variableRows, { base_qty: '' }])}
              >
                Add pack
              </button>
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );

  if (!showSections) {
    return (
      <div className="storeroom-packaging-fields">
        {storageBlock}
        {configBlock}
        {stockBlock}
        {showStock ? summary : null}
      </div>
    );
  }

  return (
    <div className="storeroom-packaging-fields">
      <Step n={2} title="Storage and packaging">
        {storageBlock}
        {configBlock}
      </Step>
      <Step n={3} title={stockMode === 'edit' ? 'Current stock' : 'Opening stock'}>
        {stockBlock}
      </Step>
      <Step n={4} title="Dimensions and occupied space">
        <div className="storeroom-dim-summary">
          {enabled ? levels.map((lvl) => {
            const volEach = storageEnvelopeVolumeM3(lvl);
            const entered = dimsEntered(lvl);
            return (
              <div key={lvl.id} className="storeroom-dim-summary__row">
                <strong>{packagingTypeLabel(lvl.type, lvl.custom_name)}</strong>
                {entered ? (
                  <span>
                    {lvl.length} × {lvl.width} × {lvl.height} {lvl.dim_unit || 'cm'}
                    <em>{formatVolumeM3(volEach)} m³</em>
                  </span>
                ) : (
                  <span>Dimensions not entered</span>
                )}
                <button
                  type="button"
                  className="storeroom-link-btn"
                  onClick={() => {
                    setOpenDimId(lvl.id);
                    requestAnimationFrame(() => {
                      document.getElementById(`pack-dims-${lvl.id}`)?.scrollIntoView({ block: 'center' });
                    });
                  }}
                >
                  {entered ? 'Edit' : 'Add dimensions'}
                </button>
              </div>
            );
          }) : null}
          <div className="storeroom-dim-summary__row">
            <strong>{pieceDimTitle(uomLabel)}</strong>
            {dimsEntered(unitDims) ? (
              <span>
                {unitDims.length} × {unitDims.width} × {unitDims.height} {unitDims.dim_unit || 'mm'}
                <em>{formatVolumeM3(storageEnvelopeVolumeM3(unitDims))} m³</em>
              </span>
            ) : (
              <span>Dimensions not entered</span>
            )}
            <button type="button" className="storeroom-link-btn" onClick={focusUnitDims}>
              {dimsEntered(unitDims) ? 'Edit' : 'Add dimensions'}
            </button>
          </div>
        </div>
      </Step>
      <Step n={5} title="Stock summary">
        {summary}
      </Step>
    </div>
  );
}
