/** Storeroom packaging config. Authoritative stock is always base units. */

export const STOREROOM_PACKAGING_SCHEMA_VERSION = 2;

export const STOREROOM_PACKAGING_MODES = Object.freeze({
  UNIT: 'unit',
  PACKET_UNIT: 'packet_unit',
  BOX_UNIT: 'box_unit',
  BOX_PACKET_UNIT: 'box_packet_unit',
});

export const PACKAGING_CONTAINER_TYPES = Object.freeze({
  UNIT: 'unit',
  PACKET: 'packet',
  BOX: 'box',
  BAG: 'bag',
  CARRIER_BAG: 'carrier_bag',
  SACK: 'sack',
  BUNDLE: 'bundle',
  CARTON: 'carton',
  ROLL: 'roll',
  PALLET: 'pallet',
  CRATE: 'crate',
  DRUM: 'drum',
  CONTAINER: 'container',
  CUSTOM: 'custom',
});

export const PACKAGING_OCCUPANCY = Object.freeze({
  RIGID: 'rigid',
  FLEXIBLE: 'flexible',
  LOOSE: 'loose',
});

export const PACKAGING_PRESETS = Object.freeze({
  INDIVIDUAL_UNITS: 'individual_units',
  PACKETS_UNITS: 'packets_units',
  BOXES_UNITS: 'boxes_units',
  BOXES_PACKETS_UNITS: 'boxes_packets_units',
  BAGS_UNITS: 'bags_units',
  BAGS_PACKETS_UNITS: 'bags_packets_units',
  CARRIER_BAGS_UNITS: 'carrier_bags_units',
  SACKS_UNITS: 'sacks_units',
  BUNDLES_UNITS: 'bundles_units',
  CARTONS_BOXES_UNITS: 'cartons_boxes_units',
  CARTONS_BOXES_PACKETS_UNITS: 'cartons_boxes_packets_units',
  ROLLS_BASE: 'rolls_base',
  PALLETS_BOXES_UNITS: 'pallets_boxes_units',
  CUSTOM: 'custom',
});

const RIGID_TYPES = new Set([
  PACKAGING_CONTAINER_TYPES.BOX,
  PACKAGING_CONTAINER_TYPES.CARTON,
  PACKAGING_CONTAINER_TYPES.CRATE,
  PACKAGING_CONTAINER_TYPES.DRUM,
  PACKAGING_CONTAINER_TYPES.PALLET,
  PACKAGING_CONTAINER_TYPES.CONTAINER,
]);

const FLEXIBLE_TYPES = new Set([
  PACKAGING_CONTAINER_TYPES.PACKET,
  PACKAGING_CONTAINER_TYPES.BAG,
  PACKAGING_CONTAINER_TYPES.CARRIER_BAG,
  PACKAGING_CONTAINER_TYPES.SACK,
  PACKAGING_CONTAINER_TYPES.BUNDLE,
]);

export const PACKAGING_TYPE_LABELS = Object.freeze({
  [PACKAGING_CONTAINER_TYPES.UNIT]: 'Individual unit',
  [PACKAGING_CONTAINER_TYPES.PACKET]: 'Packet',
  [PACKAGING_CONTAINER_TYPES.BOX]: 'Box',
  [PACKAGING_CONTAINER_TYPES.BAG]: 'Bag',
  [PACKAGING_CONTAINER_TYPES.CARRIER_BAG]: 'Carrier bag',
  [PACKAGING_CONTAINER_TYPES.SACK]: 'Sack',
  [PACKAGING_CONTAINER_TYPES.BUNDLE]: 'Bundle',
  [PACKAGING_CONTAINER_TYPES.CARTON]: 'Carton',
  [PACKAGING_CONTAINER_TYPES.ROLL]: 'Roll',
  [PACKAGING_CONTAINER_TYPES.PALLET]: 'Pallet',
  [PACKAGING_CONTAINER_TYPES.CRATE]: 'Crate',
  [PACKAGING_CONTAINER_TYPES.DRUM]: 'Drum',
  [PACKAGING_CONTAINER_TYPES.CONTAINER]: 'Container',
  [PACKAGING_CONTAINER_TYPES.CUSTOM]: 'Custom',
});

export const PACKAGING_PRESET_OPTIONS = Object.freeze([
  { id: PACKAGING_PRESETS.PACKETS_UNITS, label: 'Packets', types: ['packet'], description: 'Each packet contains loose individual pieces.' },
  { id: PACKAGING_PRESETS.BOXES_UNITS, label: 'Boxes', types: ['box'], description: 'Each box contains loose individual pieces.' },
  { id: PACKAGING_PRESETS.BOXES_PACKETS_UNITS, label: 'Boxes + Packets', types: ['box', 'packet'], description: '1 Box contains multiple packets.' },
  { id: PACKAGING_PRESETS.BAGS_UNITS, label: 'Bags', types: ['bag'], description: 'Each bag contains loose individual pieces.' },
  { id: PACKAGING_PRESETS.BAGS_PACKETS_UNITS, label: 'Bags + Packets', types: ['bag', 'packet'], description: '1 Bag contains multiple packets.' },
  { id: PACKAGING_PRESETS.CARRIER_BAGS_UNITS, label: 'Carrier Bags', types: ['carrier_bag'], description: 'Each carrier bag contains loose individual pieces.' },
  { id: PACKAGING_PRESETS.SACKS_UNITS, label: 'Sacks', types: ['sack'], description: 'Each sack contains loose individual pieces.' },
  { id: PACKAGING_PRESETS.BUNDLES_UNITS, label: 'Bundles', types: ['bundle'], description: 'Each bundle contains loose individual pieces.' },
  { id: PACKAGING_PRESETS.ROLLS_BASE, label: 'Rolls', types: ['roll'], description: 'Each roll is counted in base units of length or quantity.' },
  { id: PACKAGING_PRESETS.CARTONS_BOXES_UNITS, label: 'Cartons + Boxes', types: ['carton', 'box'], description: '1 Carton contains multiple boxes.' },
  { id: PACKAGING_PRESETS.CARTONS_BOXES_PACKETS_UNITS, label: 'Cartons + Boxes + Packets', types: ['carton', 'box', 'packet'], description: 'Cartons contain boxes, and boxes contain packets.' },
  { id: PACKAGING_PRESETS.PALLETS_BOXES_UNITS, label: 'Pallets + Boxes', types: ['pallet', 'box'], description: '1 Pallet contains multiple boxes.' },
  { id: PACKAGING_PRESETS.CUSTOM, label: 'Custom Packaging', types: [], description: 'Create your own packaging hierarchy.' },
]);

export const PACKAGING_SUPPLY_OPTIONS = Object.freeze([
  {
    id: PACKAGING_PRESETS.INDIVIDUAL_UNITS,
    label: 'Individual Units',
    description: 'Each item is stored as a loose piece.',
    types: [],
  },
  ...PACKAGING_PRESET_OPTIONS,
]);

function positiveInt(value, fallback = 0) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

function parseNonNegNumber(raw, label, { allowZero = true, allowFraction = true } = {}) {
  if (raw == null || raw === '') {
    if (allowZero) return 0;
    throw new Error(`${label} is required.`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${label} must be a valid number.`);
  if (n < 0) throw new Error(`${label} cannot be negative.`);
  if (!allowFraction && n !== Math.trunc(n)) throw new Error(`${label} must be a whole number.`);
  if (!allowZero && n === 0) throw new Error(`${label} must be greater than zero.`);
  return n;
}

function assertWholeNumber(raw, label, { allowZero = false } = {}) {
  return parseNonNegNumber(raw, label, { allowZero, allowFraction: false });
}

function occupancyForType(type) {
  if (RIGID_TYPES.has(type)) return PACKAGING_OCCUPANCY.RIGID;
  if (type === PACKAGING_CONTAINER_TYPES.UNIT) return PACKAGING_OCCUPANCY.LOOSE;
  if (FLEXIBLE_TYPES.has(type) || type === PACKAGING_CONTAINER_TYPES.ROLL) return PACKAGING_OCCUPANCY.FLEXIBLE;
  return PACKAGING_OCCUPANCY.RIGID;
}

export function packagingTypeLabel(type, customName = '') {
  if (type === PACKAGING_CONTAINER_TYPES.CUSTOM && String(customName || '').trim()) {
    return String(customName).trim();
  }
  return PACKAGING_TYPE_LABELS[type] || PACKAGING_TYPE_LABELS.custom;
}

function emptyDims() {
  return {
    length: '',
    width: '',
    height: '',
    dim_unit: 'cm',
    shape: 'rect',
    diameter: '',
    storage_method: 'bounding_box',
  };
}

function normalizeDims(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const unit = String(src.dim_unit || src.unit || 'cm').toLowerCase();
  const dim_unit = unit === 'mm' || unit === 'm' ? unit : 'cm';
  const shape = src.shape === 'cylinder' ? 'cylinder' : 'rect';
  const storage_method = src.storage_method === 'cylinder_geometric' ? 'cylinder_geometric' : 'bounding_box';
  const numOrBlank = (v) => {
    if (v == null || v === '') return '';
    const n = Number(v);
    if (!Number.isFinite(n)) return '';
    if (n < 0) return '';
    return n;
  };
  return {
    length: numOrBlank(src.length ?? src.dim_length),
    width: numOrBlank(src.width ?? src.dim_width),
    height: numOrBlank(src.height ?? src.dim_height),
    dim_unit,
    shape,
    diameter: numOrBlank(src.diameter),
    storage_method,
  };
}

function makeLevel({ id, type, child_count, custom_name, occupancy, dims }) {
  const t = Object.values(PACKAGING_CONTAINER_TYPES).includes(type) ? type : PACKAGING_CONTAINER_TYPES.CUSTOM;
  return {
    id: String(id || `lvl_${t}`),
    type: t,
    custom_name: t === PACKAGING_CONTAINER_TYPES.CUSTOM ? String(custom_name || '').trim() : '',
    child_count: Number(child_count) > 0 ? Number(child_count) : 0,
    occupancy: occupancy || occupancyForType(t),
    ...emptyDims(),
    ...normalizeDims(dims || {}),
  };
}

export function packagingIsEnabled(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return src.enabled === true || src.enabled === 'true';
}

export function emptyStoreroomPackaging() {
  return {
    enabled: false,
    version: STOREROOM_PACKAGING_SCHEMA_VERSION,
    preset: PACKAGING_PRESETS.INDIVIDUAL_UNITS,
    mode: STOREROOM_PACKAGING_MODES.UNIT,
    packets_per_box: 0,
    units_per_packet: 0,
    units_per_box: 0,
    levels: [],
  };
}

function legacyModeFromPreset(preset) {
  if (preset === PACKAGING_PRESETS.PACKETS_UNITS
    || preset === PACKAGING_PRESETS.BAGS_UNITS
    || preset === PACKAGING_PRESETS.CARRIER_BAGS_UNITS
    || preset === PACKAGING_PRESETS.SACKS_UNITS
    || preset === PACKAGING_PRESETS.BUNDLES_UNITS
    || preset === PACKAGING_PRESETS.ROLLS_BASE) {
    return STOREROOM_PACKAGING_MODES.PACKET_UNIT;
  }
  if (preset === PACKAGING_PRESETS.BOXES_PACKETS_UNITS
    || preset === PACKAGING_PRESETS.BAGS_PACKETS_UNITS
    || preset === PACKAGING_PRESETS.CARTONS_BOXES_PACKETS_UNITS) {
    return STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT;
  }
  if (preset === PACKAGING_PRESETS.INDIVIDUAL_UNITS) return STOREROOM_PACKAGING_MODES.UNIT;
  return STOREROOM_PACKAGING_MODES.BOX_UNIT;
}

export function levelsFromPreset(presetId, ratios = {}) {
  const preset = String(presetId || '');
  const upp = Number(ratios.units_per_packet) || 0;
  const ppb = Number(ratios.packets_per_box) || 0;
  const upb = Number(ratios.units_per_box) || 0;
  const bpc = Number(ratios.boxes_per_carton) || 0;
  const cpp = Number(ratios.cartons_per_pallet) || 0;
  if (preset === PACKAGING_PRESETS.PACKETS_UNITS) {
    return [makeLevel({ id: 'lvl_packet', type: 'packet', child_count: upp })];
  }
  if (preset === PACKAGING_PRESETS.BOXES_UNITS) {
    return [makeLevel({ id: 'lvl_box', type: 'box', child_count: upb })];
  }
  if (preset === PACKAGING_PRESETS.BOXES_PACKETS_UNITS) {
    return [
      makeLevel({ id: 'lvl_box', type: 'box', child_count: ppb }),
      makeLevel({ id: 'lvl_packet', type: 'packet', child_count: upp }),
    ];
  }
  if (preset === PACKAGING_PRESETS.BAGS_UNITS) {
    return [makeLevel({ id: 'lvl_bag', type: 'bag', child_count: upp || upb })];
  }
  if (preset === PACKAGING_PRESETS.BAGS_PACKETS_UNITS) {
    return [
      makeLevel({ id: 'lvl_bag', type: 'bag', child_count: ppb }),
      makeLevel({ id: 'lvl_packet', type: 'packet', child_count: upp }),
    ];
  }
  if (preset === PACKAGING_PRESETS.CARRIER_BAGS_UNITS) {
    return [makeLevel({ id: 'lvl_carrier_bag', type: 'carrier_bag', child_count: upp || upb })];
  }
  if (preset === PACKAGING_PRESETS.SACKS_UNITS) {
    return [makeLevel({ id: 'lvl_sack', type: 'sack', child_count: upp || upb })];
  }
  if (preset === PACKAGING_PRESETS.BUNDLES_UNITS) {
    return [makeLevel({ id: 'lvl_bundle', type: 'bundle', child_count: upp || upb })];
  }
  if (preset === PACKAGING_PRESETS.ROLLS_BASE) {
    return [makeLevel({
      id: 'lvl_roll',
      type: 'roll',
      child_count: upp || upb,
      occupancy: PACKAGING_OCCUPANCY.FLEXIBLE,
    })];
  }
  if (preset === PACKAGING_PRESETS.CARTONS_BOXES_UNITS) {
    return [
      makeLevel({ id: 'lvl_carton', type: 'carton', child_count: bpc || ppb }),
      makeLevel({ id: 'lvl_box', type: 'box', child_count: upb }),
    ];
  }
  if (preset === PACKAGING_PRESETS.CARTONS_BOXES_PACKETS_UNITS) {
    return [
      makeLevel({ id: 'lvl_carton', type: 'carton', child_count: bpc || 1 }),
      makeLevel({ id: 'lvl_box', type: 'box', child_count: ppb }),
      makeLevel({ id: 'lvl_packet', type: 'packet', child_count: upp }),
    ];
  }
  if (preset === PACKAGING_PRESETS.PALLETS_BOXES_UNITS) {
    return [
      makeLevel({ id: 'lvl_pallet', type: 'pallet', child_count: cpp || ppb }),
      makeLevel({ id: 'lvl_box', type: 'box', child_count: upb }),
    ];
  }
  return [];
}

function levelsFromLegacy(mode, packetsPerBox, unitsPerPacket, unitsPerBox) {
  if (mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) {
    return levelsFromPreset(PACKAGING_PRESETS.PACKETS_UNITS, { units_per_packet: unitsPerPacket });
  }
  if (mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) {
    return levelsFromPreset(PACKAGING_PRESETS.BOXES_UNITS, { units_per_box: unitsPerBox });
  }
  if (mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT) {
    return levelsFromPreset(PACKAGING_PRESETS.BOXES_PACKETS_UNITS, {
      packets_per_box: packetsPerBox,
      units_per_packet: unitsPerPacket,
    });
  }
  return [];
}

function presetFromLegacyMode(mode) {
  if (mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) return PACKAGING_PRESETS.PACKETS_UNITS;
  if (mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) return PACKAGING_PRESETS.BOXES_UNITS;
  if (mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT) return PACKAGING_PRESETS.BOXES_PACKETS_UNITS;
  return PACKAGING_PRESETS.INDIVIDUAL_UNITS;
}

function seenTypeCycle(levels) {
  const seen = new Set();
  for (const lvl of levels) {
    const key = `${lvl.type}:${lvl.id}`;
    if (seen.has(key)) return true;
    seen.add(key);
  }
  const ids = levels.map((l) => l.id);
  return new Set(ids).size !== ids.length;
}

export function packagingLevels(raw) {
  return normalizeStoreroomPackaging(raw).levels || [];
}

export function unitsPerContainer(levels, index) {
  const list = Array.isArray(levels) ? levels : [];
  let units = 1;
  for (let i = index; i < list.length; i += 1) {
    const n = Number(list[i].child_count) || 0;
    if (n <= 0) return 0;
    units *= n;
  }
  return units;
}

function mirrorLegacyFields(levels) {
  const packet = levels.find((l) => l.type === 'packet');
  const box = levels.find((l) => l.type === 'box');
  const outer = levels[0];
  const packets_per_box = box && packet ? Number(box.child_count) || 0 : 0;
  const units_per_packet = packet ? Number(packet.child_count) || 0 : 0;
  let units_per_box = 0;
  if (box && packet) units_per_box = packets_per_box * units_per_packet;
  else if (box) units_per_box = Number(box.child_count) || 0;
  else if (outer && outer.type !== 'packet') units_per_box = Number(outer.child_count) || 0;
  const units_per_outer = levels.length ? unitsPerContainer(levels, 0) : 0;
  return { packets_per_box, units_per_packet, units_per_box, units_per_outer };
}

export function normalizeStoreroomPackaging(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const enabled = src.enabled === true || src.enabled === 'true';
  if (!enabled) return { ...emptyStoreroomPackaging() };

  let mode = String(src.mode || '').trim();
  if (!Object.values(STOREROOM_PACKAGING_MODES).includes(mode)) {
    mode = STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT;
  }
  const packetsPerBox = positiveInt(src.packets_per_box ?? src.packetsPerBox, 0);
  const unitsPerPacket = positiveInt(src.units_per_packet ?? src.unitsPerPacket, 0);
  let unitsPerBox = positiveInt(src.units_per_box ?? src.unitsPerBox, 0);
  if (mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT && packetsPerBox > 0 && unitsPerPacket > 0) {
    unitsPerBox = packetsPerBox * unitsPerPacket;
  }
  if (mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) unitsPerBox = 0;
  if (mode === STOREROOM_PACKAGING_MODES.BOX_UNIT && unitsPerBox < 1 && unitsPerPacket > 0) {
    unitsPerBox = unitsPerPacket;
  }

  let levels = Array.isArray(src.levels) ? src.levels.map((lvl, i) => makeLevel({
    id: lvl.id || `lvl_${i}`,
    type: lvl.type,
    child_count: lvl.child_count ?? lvl.childCount,
    custom_name: lvl.custom_name,
    occupancy: lvl.occupancy,
    dims: lvl,
  })) : [];
  if (seenTypeCycle(levels)) {
    throw new Error('Packaging levels cannot repeat the same identifier.');
  }

  let preset = String(src.preset || '').trim();
  if (!Object.values(PACKAGING_PRESETS).includes(preset)) {
    preset = src.version >= 2 && levels.length
      ? PACKAGING_PRESETS.CUSTOM
      : presetFromLegacyMode(mode);
  }

  if (!levels.length && mode !== STOREROOM_PACKAGING_MODES.UNIT) {
    levels = levelsFromLegacy(mode, packetsPerBox, unitsPerPacket, unitsPerBox);
  }

  if (mode === STOREROOM_PACKAGING_MODES.UNIT && !levels.length) {
    return { ...emptyStoreroomPackaging() };
  }

  const mirrored = mirrorLegacyFields(levels);
  const resolvedMode = levels.length ? (
    levels.length === 1 && levels[0].type === 'packet' ? STOREROOM_PACKAGING_MODES.PACKET_UNIT
      : levels.some((l) => l.type === 'packet') && levels.some((l) => l.type === 'box')
        ? STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT
        : levels.length === 1 ? (levels[0].type === 'packet' ? STOREROOM_PACKAGING_MODES.PACKET_UNIT : STOREROOM_PACKAGING_MODES.BOX_UNIT)
          : legacyModeFromPreset(preset)
  ) : mode;

  return {
    enabled: true,
    version: STOREROOM_PACKAGING_SCHEMA_VERSION,
    preset,
    mode: resolvedMode,
    packets_per_box: mirrored.packets_per_box || packetsPerBox,
    units_per_packet: mirrored.units_per_packet || unitsPerPacket,
    units_per_box: mirrored.units_per_box || unitsPerBox,
    units_per_outer: mirrored.units_per_outer,
    levels,
  };
}

export function assertStoreroomPackaging(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  if (!packagingIsEnabled(src)) return emptyStoreroomPackaging();
  if (src.packets_per_box != null && src.packets_per_box !== '') {
    assertWholeNumber(src.packets_per_box, 'Packets per box', { allowZero: true });
  }
  if (src.units_per_packet != null && src.units_per_packet !== '') {
    assertWholeNumber(src.units_per_packet, 'Units per packet', { allowZero: true });
  }
  if (src.units_per_box != null && src.units_per_box !== '') {
    assertWholeNumber(src.units_per_box, 'Units per box', { allowZero: true });
  }
  const pkg = normalizeStoreroomPackaging(raw);
  if (!pkg.enabled || (pkg.mode === STOREROOM_PACKAGING_MODES.UNIT && !pkg.levels.length)) return pkg;
  if (pkg.preset === PACKAGING_PRESETS.CUSTOM && pkg.levels.length < 1) {
    throw new Error('Custom packaging requires at least one level.');
  }
  const rawLevels = Array.isArray(src.levels) ? src.levels : [];
  rawLevels.forEach((lvl) => {
    ['length', 'width', 'height', 'diameter'].forEach((key) => {
      if (lvl[key] === '' || lvl[key] == null) return;
      const n = Number(lvl[key]);
      if (Number.isFinite(n) && n < 0) throw new Error('Dimensions cannot be negative.');
    });
  });
  pkg.levels.forEach((lvl, i) => {
    ['length', 'width', 'height', 'diameter'].forEach((key) => {
      const n = Number(lvl[key]);
      if (lvl[key] !== '' && lvl[key] != null && Number.isFinite(n) && n < 0) {
        throw new Error('Dimensions cannot be negative.');
      }
    });
    if (lvl.type === PACKAGING_CONTAINER_TYPES.CUSTOM && !lvl.custom_name) {
      throw new Error('Custom packaging levels need a name.');
    }
    const allowFraction = lvl.type === PACKAGING_CONTAINER_TYPES.ROLL;
    parseNonNegNumber(lvl.child_count, `${packagingTypeLabel(lvl.type, lvl.custom_name)} contents`, {
      allowZero: false,
      allowFraction,
    });
    const next = pkg.levels[i + 1];
    if (next && lvl.id === next.id) throw new Error('Invalid packaging hierarchy.');
  });
  if (!pkg.levels.length) {
    if (pkg.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) {
      assertWholeNumber(src.units_per_packet ?? src.unitsPerPacket, 'Units per packet');
    }
    if (pkg.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) {
      assertWholeNumber(src.units_per_box ?? src.unitsPerBox ?? src.units_per_packet, 'Units per box');
    }
    if (pkg.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT) {
      assertWholeNumber(src.packets_per_box ?? src.packetsPerBox, 'Packets per box');
      assertWholeNumber(src.units_per_packet ?? src.unitsPerPacket, 'Units per packet');
    }
  }
  return pkg;
}

export function packagingFromAssembly(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const store = meta.storeroom && typeof meta.storeroom === 'object' ? meta.storeroom : {};
  const fromMeta = normalizeStoreroomPackaging(store.packaging || meta.packaging || row?.packaging);
  const canonicalRaw = String(row?.packaging_canonical || '').trim();
  if (!canonicalRaw) return fromMeta;
  try {
    const fromLock = normalizeStoreroomPackaging(JSON.parse(canonicalRaw));
    const lockFp = String(row?.packaging_lock || packagingFingerprint(fromLock));
    const metaFp = packagingFingerprint(fromMeta);
    if (fromMeta?.version >= 2 && metaFp === lockFp) return fromMeta;
    return fromLock;
  } catch {
    return fromMeta;
  }
}

function packagingPayloadPresent(input) {
  if (input == null || typeof input !== 'object') return false;
  return ('enabled' in input)
    || ('mode' in input)
    || ('levels' in input)
    || ('preset' in input)
    || ('clear_packaging' in input);
}

function incomingIsLegacyShaped(src) {
  return src && typeof src === 'object'
    && !Array.isArray(src.levels)
    && src.preset == null
    && (src.version == null || Number(src.version) < 2);
}

function overlayLegacyRatiosOnLevels(prevPkg, incoming) {
  const next = normalizeStoreroomPackaging({
    ...prevPkg,
    enabled: true,
    packets_per_box: incoming.packets_per_box ?? prevPkg.packets_per_box,
    units_per_packet: incoming.units_per_packet ?? prevPkg.units_per_packet,
    units_per_box: incoming.units_per_box ?? prevPkg.units_per_box,
    levels: (prevPkg.levels || []).map((lvl) => ({ ...lvl })),
  });
  if (next.levels.length === 2 && next.levels[0] && next.levels[1]) {
    const ppb = Number(incoming.packets_per_box);
    const upp = Number(incoming.units_per_packet);
    if (ppb > 0) next.levels[0].child_count = ppb;
    if (upp > 0) next.levels[1].child_count = upp;
  } else if (next.levels.length === 1) {
    const n = Number(incoming.units_per_box || incoming.units_per_packet);
    if (n > 0) next.levels[0].child_count = n;
  }
  return next;
}

export const PACKAGING_HISTORY_COLLECTION = 'warehouse_packaging_history';
export const PACKAGING_HISTORY_CACHE_LIMIT = 25;
export const PACKAGING_HISTORY_INDEX_LIMIT = 400;

function fnv1aHex(text) {
  let h = 2166136261;
  const s = String(text || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

export function stablePackagingOperationId(context, prev, nextPkg) {
  const given = String(context?.operation_id || context?.stock_op_id || '').trim();
  if (given) return given;
  return `pkg_${fnv1aHex(JSON.stringify({
    assembly_id: context?.assembly_id || '',
    variation_id: context?.variation_id || '',
    sku: context?.sku || '',
    previous: prev || null,
    next: nextPkg || null,
  }))}`;
}

export function buildPackagingHistoryRecord(store, prev, nextPkg, context = {}) {
  const at = context.at || new Date().toISOString();
  const operationId = stablePackagingOperationId({ ...context, sku: context.sku || store.sku }, prev, nextPkg);
  return {
    operation_id: operationId,
    assembly_id: String(context.assembly_id || store.assembly_id || '').trim(),
    variation_id: String(context.variation_id || store.variation_id || '').trim(),
    sku: String(context.sku || store.sku || '').trim(),
    previous: prev && Object.keys(prev).length ? prev : null,
    next: nextPkg,
    actor: context.actor || '',
    at,
    version: nextPkg?.version || STOREROOM_PACKAGING_SCHEMA_VERSION,
  };
}

function historyHasOperation(store, operationId) {
  const op = String(operationId || '');
  if (!op) return false;
  const ids = Array.isArray(store.packaging_history_ids) ? store.packaging_history_ids.map(String) : [];
  const hist = Array.isArray(store.packaging_history) ? store.packaging_history : [];
  return ids.includes(op) || hist.some((row) => String(row?.operation_id) === op);
}

function appendPackagingHistory(store, prev, nextPkg, context = {}) {
  const same = JSON.stringify(prev || {}) === JSON.stringify(nextPkg || {});
  if (same) return null;
  const record = buildPackagingHistoryRecord(store, prev, nextPkg, context);
  if (historyHasOperation(store, record.operation_id)) {
    return { duplicate: true };
  }
  const ids = Array.isArray(store.packaging_history_ids) ? store.packaging_history_ids.map(String) : [];
  const hist = Array.isArray(store.packaging_history) ? [...store.packaging_history] : [];
  hist.push(record);
  ids.push(record.operation_id);
  store.packaging_history = hist.slice(-PACKAGING_HISTORY_CACHE_LIMIT);
  store.packaging_history_ids = ids.slice(-PACKAGING_HISTORY_INDEX_LIMIT);
  store.packaging_previous = prev && Object.keys(prev).length ? prev : store.packaging_previous;
  store.packaging_history_pending = record;
  return record;
}

export function takePendingPackagingHistory(meta) {
  const store = meta?.storeroom;
  if (!store || typeof store !== 'object') return { metadata: meta, historyRecord: null };
  const historyRecord = store.packaging_history_pending || null;
  if (!historyRecord) return { metadata: meta, historyRecord: null };
  const nextStore = { ...store };
  delete nextStore.packaging_history_pending;
  return { metadata: { ...meta, storeroom: nextStore }, historyRecord };
}

export function packagingHistoryContentKey(record) {
  return JSON.stringify({
    assembly_id: record?.assembly_id || '',
    variation_id: record?.variation_id || '',
    sku: record?.sku || '',
    previous: record?.previous || null,
    next: record?.next || null,
    version: record?.version || null,
  });
}

export async function persistPackagingHistoryRecord(sb, historyRecord) {
  if (!historyRecord?.operation_id) {
    return { ok: false, error: 'Packaging history operation id is required.' };
  }
  if (!sb) {
    return { ok: false, error: 'Database adapter is required to save packaging history.' };
  }
  const id = String(historyRecord.operation_id);
  const existingRes = await sb.from(PACKAGING_HISTORY_COLLECTION).select('*').eq('id', id).maybeSingle();
  const existing = existingRes?.data || null;
  if (existingRes?.error && !/not found|missing|no document/i.test(String(existingRes.error.message || ''))) {
    return { ok: false, error: existingRes.error.message || String(existingRes.error) };
  }
  if (existing) {
    if (packagingHistoryContentKey(existing) !== packagingHistoryContentKey(historyRecord)) {
      return {
        ok: false,
        error: 'Packaging history operation id already used for a different configuration change.',
      };
    }
    return { ok: true, duplicate: true };
  }
  const { error } = await sb.from(PACKAGING_HISTORY_COLLECTION).insert({
    ...historyRecord,
    id,
  });
  if (error) {
    if (/already|exists/i.test(String(error.message || ''))) {
      const retry = await sb.from(PACKAGING_HISTORY_COLLECTION).select('*').eq('id', id).maybeSingle();
      if (retry?.data && packagingHistoryContentKey(retry.data) === packagingHistoryContentKey(historyRecord)) {
        return { ok: true, duplicate: true };
      }
      return {
        ok: false,
        error: 'Packaging history operation id already used for a different configuration change.',
      };
    }
    return { ok: false, error: error.message || String(error) };
  }
  return { ok: true };
}

export async function persistPackagingChangeOrThrow(sb, {
  assemblyId,
  metadata,
  historyRecord,
  updatedAt,
  createRow,
  assemblyPatch,
  expectedPackagingFingerprint,
} = {}) {
  if (historyRecord) {
    if (typeof sb?.commitPackagingAssemblyAndHistory !== 'function') {
      throw new Error(
        'Packaging history requires an atomic Firestore transaction. Configuration was not saved.',
      );
    }
    return sb.commitPackagingAssemblyAndHistory({
      assemblyId,
      metadata,
      historyRecord,
      updatedAt,
      createRow,
      assemblyPatch,
      expectedPackagingFingerprint: expectedPackagingFingerprint
        || packagingFingerprint(historyRecord.previous),
    });
  }
  const { error } = await sb.from('warehouse_assemblies').update({
    metadata,
    updated_at: updatedAt || new Date().toISOString(),
  }).eq('id', assemblyId);
  if (error) throw new Error(error.message || 'Failed to update packaging');
}

export function mergeAssemblyMetadataPreservingStoreroomPackaging(existingMeta, nextMeta) {
  const existing = existingMeta && typeof existingMeta === 'object' ? existingMeta : {};
  const next = nextMeta && typeof nextMeta === 'object' ? { ...nextMeta } : {};
  const exStore = existing.storeroom && typeof existing.storeroom === 'object' ? existing.storeroom : {};
  const nxStore = next.storeroom && typeof next.storeroom === 'object' ? { ...next.storeroom } : {};
  const incomingPkg = nxStore.packaging && typeof nxStore.packaging === 'object' ? nxStore.packaging : null;
  const incomingHasV2 = Boolean(
    incomingPkg
    && (
      Number(incomingPkg.version) >= 2
      || (Array.isArray(incomingPkg.levels) && incomingPkg.levels.length)
    ),
  );
  if (!incomingHasV2 && exStore.packaging) nxStore.packaging = exStore.packaging;
  if (!Array.isArray(nxStore.packaging_history) && Array.isArray(exStore.packaging_history)) {
    nxStore.packaging_history = exStore.packaging_history;
  }
  if (!Array.isArray(nxStore.packaging_history_ids) && Array.isArray(exStore.packaging_history_ids)) {
    nxStore.packaging_history_ids = exStore.packaging_history_ids;
  }
  if (nxStore.packaging_previous == null && exStore.packaging_previous != null) {
    nxStore.packaging_previous = exStore.packaging_previous;
  }
  if (nxStore.physical_occupancy == null && exStore.physical_occupancy != null) {
    nxStore.physical_occupancy = exStore.physical_occupancy;
  }
  if (existing.storeroom || next.storeroom) next.storeroom = nxStore;
  return next;
}

export function normalizeUnitDims(unitDims = null) {
  if (!unitDims || typeof unitDims !== 'object') return null;
  const length = unitDims.length ?? unitDims.dim_length ?? null;
  const width = unitDims.width ?? unitDims.dim_width ?? null;
  const height = unitDims.height ?? unitDims.dim_height ?? null;
  if (length === '' && width === '' && height === '') return null;
  if (length == null && width == null && height == null) return null;
  return {
    length: length ?? null,
    width: width ?? null,
    height: height ?? null,
    dim_unit: unitDims.dim_unit || unitDims.unit || 'mm',
  };
}

export function packagingFingerprint(pkg, unitDims = null) {
  const conf = normalizeStoreroomPackaging(pkg);
  const unit = normalizeUnitDims(unitDims);
  return JSON.stringify({
    enabled: Boolean(conf.enabled),
    preset: conf.preset || '',
    levels: (conf.levels || []).map((lvl) => ({
      id: lvl.id,
      type: lvl.type,
      custom_name: lvl.custom_name || '',
      child_count: lvl.child_count,
      length: lvl.length ?? null,
      width: lvl.width ?? null,
      height: lvl.height ?? null,
      dim_unit: lvl.dim_unit || 'cm',
    })),
    unit,
  });
}

export function occupancyIsValid(occ, {
  qty,
  pkg,
  unitDims,
  inventoryRevision,
} = {}) {
  if (!occ || typeof occ !== 'object') return false;
  if (!Number.isFinite(Number(occ.base_qty)) || Number(occ.base_qty) !== Number(qty)) return false;
  if (occ.invalidated === true) return false;
  if (occ.inventory_revision == null || Number(occ.inventory_revision) !== Number(inventoryRevision)) {
    return false;
  }
  if (occ.packaging_fingerprint !== packagingFingerprint(pkg, unitDims)) return false;
  return true;
}

export function buildPhysicalOccupancyRecord(entry = {}, baseQty, extras = {}) {
  const fp = extras.packaging_fingerprint
    || (extras.pkg || extras.packaging
      ? packagingFingerprint(extras.pkg || extras.packaging, extras.unitDims)
      : '');
  return {
    base_qty: Number(baseQty),
    boxes: entry.boxes ?? null,
    packets: entry.packets ?? null,
    loose: entry.loose ?? null,
    qty_by_level: entry.qty_by_level || null,
    variable_containers: entry.variable_containers || null,
    recorded_at: extras.recorded_at || new Date().toISOString(),
    stock_op_id: extras.stock_op_id || extras.operation_id || '',
    inventory_revision: extras.inventory_revision ?? null,
    packaging_fingerprint: fp,
  };
}

function occupancyHasVariables(entry) {
  return Array.isArray(entry?.variable_containers)
    && entry.variable_containers.some((row) => String(row?.base_qty ?? row?.qty ?? '').trim() !== '');
}

function occupancyHasFixedCounts(pkg, entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (hasQtyByLevel(entry)) return true;
  if (entry.boxes != null && String(entry.boxes).trim() !== '') return true;
  if (entry.packets != null && String(entry.packets).trim() !== '') return true;
  const conf = normalizeStoreroomPackaging(pkg);
  return (conf.levels || []).some((lvl, index) => {
    const raw = countForLegacyLevel(conf, entry, lvl, index);
    return Number(raw) > 0;
  });
}

function normalizeOccupancyAllocation(pkg, entry = {}) {
  const conf = normalizeStoreroomPackaging(pkg);
  const qty_by_level = {};
  (conf.levels || []).forEach((lvl, index) => {
    qty_by_level[lvl.id] = Number(countForLegacyLevel(conf, entry, lvl, index)) || 0;
  });
  const loose = Number(entry.loose) || 0;
  const legacy = legacyFieldsFromQtyByLevel(pkg, qty_by_level, loose);
  return {
    qty_by_level,
    boxes: Number(legacy.boxes) || 0,
    packets: Number(legacy.packets) || 0,
    loose,
    variable_containers: occupancyHasVariables(entry) ? entry.variable_containers : [],
  };
}

export function combinePhysicalOccupancy(previous, addition, {
  pkg,
  unitDims,
  nextQty,
  liveQty,
  inventoryRevision,
} = {}) {
  const add = addition && typeof addition === 'object' ? addition : {};
  const hasAdd = Boolean(
    hasQtyByLevel(add)
    || occupancyHasVariables(add)
    || add.boxes != null
    || add.packets != null
    || add.loose != null,
  );
  if (!hasAdd) return null;
  const prevValid = occupancyIsValid(previous, {
    qty: liveQty,
    pkg,
    unitDims,
    inventoryRevision,
  });
  if (!prevValid) return null;
  const prevFixed = occupancyHasFixedCounts(pkg, previous);
  const addFixed = occupancyHasFixedCounts(pkg, add);
  const prevVar = occupancyHasVariables(previous);
  const addVar = occupancyHasVariables(add);
  if ((prevVar && addFixed) || (addVar && prevFixed)) return null;

  let combined;
  if (prevVar || addVar) {
    combined = {
      variable_containers: [
        ...(Array.isArray(previous.variable_containers) ? previous.variable_containers : []),
        ...(Array.isArray(add.variable_containers) ? add.variable_containers : []),
      ],
      loose: (Number(previous.loose) || 0) + (Number(add.loose) || 0),
    };
  } else {
    const prevN = normalizeOccupancyAllocation(pkg, previous);
    const addN = normalizeOccupancyAllocation(pkg, add);
    const qty_by_level = {};
    Object.keys({ ...prevN.qty_by_level, ...addN.qty_by_level }).forEach((id) => {
      qty_by_level[id] = (Number(prevN.qty_by_level[id]) || 0) + (Number(addN.qty_by_level[id]) || 0);
    });
    const loose = prevN.loose + addN.loose;
    const legacy = legacyFieldsFromQtyByLevel(pkg, qty_by_level, loose);
    combined = {
      qty_by_level,
      boxes: Number(legacy.boxes) || 0,
      packets: Number(legacy.packets) || 0,
      loose,
    };
  }
  try {
    const reconstructed = unitsFromPackagingEntry(pkg, combined);
    if (nextQty != null && Number.isFinite(Number(nextQty)) && Number(reconstructed) !== Number(nextQty)) {
      return null;
    }
  } catch {
    return null;
  }
  return buildPhysicalOccupancyRecord(combined, nextQty, {
    pkg,
    unitDims,
    inventory_revision: inventoryRevision,
    stock_op_id: add.stock_op_id,
  });
}

function packPluralLabel(label) {
  const raw = String(label || '').trim();
  const lower = raw.toLowerCase();
  if (lower === 'box') return 'boxes';
  if (lower === 'packet') return 'packets';
  if (lower.endsWith('s')) return raw;
  return `${raw}s`;
}

export function formatOccupancyBreakdown(pkg, occ, qty, uomLabel = 'units', extras = {}) {
  const conf = normalizeStoreroomPackaging(pkg);
  const total = Number(qty);
  const word = String(uomLabel || 'units');
  const totalText = `${Number.isFinite(total) ? total.toLocaleString() : '0'} ${word}`;
  if (!conf.enabled) return totalText;
  const recorded = occupancyIsValid(occ, {
    qty,
    pkg,
    unitDims: extras.unitDims,
    inventoryRevision: extras.inventoryRevision,
  });
  const parts = [];
  if (recorded && Array.isArray(occ.variable_containers) && occ.variable_containers.length) {
    occ.variable_containers.forEach((row, i) => {
      const n = Number(row.base_qty ?? row.qty ?? 0);
      if (!n) return;
      parts.push(`${n.toLocaleString()} ${word} in pack ${i + 1}`);
    });
  } else {
    const broken = breakdownFromBaseUnits(Number.isFinite(total) ? total : 0, conf);
    (conf.levels || []).forEach((lvl) => {
      const n = recorded && occ.qty_by_level
        ? Number(occ.qty_by_level[lvl.id] || 0)
        : Number(broken.counts?.[lvl.id] || 0);
      if (!n) return;
      const label = packagingTypeLabel(lvl.type, lvl.custom_name);
      parts.push(`${n.toLocaleString()} ${n === 1 ? label : packPluralLabel(label)}`);
    });
    const loose = recorded ? Number(occ.loose || 0) : Number(broken.loose || 0);
    if (loose) parts.push(`${loose.toLocaleString()} Loose ${word}`);
  }
  if (!parts.length) return totalText;
  return `${parts.join(' + ')} · ${totalText} total`;
}

export function baseUomAllowsFraction(uom) {
  const u = String(uom || '').trim().toLowerCase().replace(/\s+/g, '_');
  if (!u) return false;
  if (/(piece|pcs|pc|unit|each|ea)s?$/.test(u)) return false;
  if (/(metre|meter|kg|kilo|gram|litre|liter|^m$|^l$|^g$|mm|cm|m2)/.test(u)) return true;
  return false;
}

export function assertAuthoritativeBaseQuantity(qty, uom, {
  allowZero = false,
  allowBlank = false,
  label = 'Quantity',
} = {}) {
  if (qty === '' || qty == null) {
    if (allowBlank) return null;
    throw new Error(`${label} is required.`);
  }
  const n = Number(qty);
  if (!Number.isFinite(n)) throw new Error(`${label} is invalid.`);
  if (n < 0) throw new Error(`${label} cannot be negative.`);
  if (!allowZero && n === 0) throw new Error(`${label} must be greater than zero.`);
  if (!baseUomAllowsFraction(uom) && n !== Math.trunc(n)) {
    throw new Error('This unit of measure requires a whole-number quantity.');
  }
  return n;
}

export function hasPackagingQuantityFields(body = {}) {
  const filled = (v) => v != null && String(v).trim() !== '';
  return filled(body.boxes)
    || filled(body.packets)
    || filled(body.loose)
    || (body.qty_by_level && typeof body.qty_by_level === 'object' && Object.keys(body.qty_by_level).length > 0)
    || (Array.isArray(body.variable_containers) && body.variable_containers.length > 0);
}

export function normalizeStoreroomQuantityBody(body = {}, pkg) {
  const quantity = body.quantity ?? body.delta ?? body.qty;
  const entry = body.quantity_entry || body.entry_mode;
  const hasPack = hasPackagingQuantityFields(body);
  const hasDirect = quantity !== '' && quantity != null && String(quantity).trim() !== '';
  if (packagingIsEnabled(pkg) && !entry && hasDirect && hasPack) {
    throw new Error('Quantity is ambiguous. Refresh the app and enter packaging or a single total.');
  }
  if (packagingIsEnabled(pkg) && !entry && hasDirect && !hasPack) {
    return {
      ...body,
      quantity_entry: 'direct',
      quantity,
    };
  }
  return { ...body, quantity };
}

export function occupancyEntryFromAssembly(row) {
  const locId = row?.location_id;
  const byLoc = row?.occupancy_by_location && locId
    ? row.occupancy_by_location[String(locId)]
    : null;
  const occ = row?.physical_occupancy
    || byLoc
    || row?.metadata?.storeroom?.physical_occupancy
    || row?.storeroom?.physical_occupancy;
  if (!occ || typeof occ !== 'object') return null;
  return occ;
}

export function applyPackagingToStoreroomMetadata(meta, packagingInput, context = {}) {
  const next = meta && typeof meta === 'object' ? { ...meta } : {};
  const store = next.storeroom && typeof next.storeroom === 'object' ? { ...next.storeroom } : {};
  if (!packagingPayloadPresent(packagingInput)) {
    next.storeroom = store;
    return next;
  }
  const prev = store.packaging && typeof store.packaging === 'object' ? store.packaging : {};
  const intentionalClear = packagingInput.clear_packaging === true
    || (packagingInput.enabled === false && packagingInput.replace === true)
    || (packagingInput.enabled === false && packagingInput.mode === 'unit' && !Array.isArray(packagingInput.levels));
  if (intentionalClear && packagingInput.enabled === false) {
    const cleared = emptyStoreroomPackaging();
    const histResult = appendPackagingHistory(store, prev, cleared, context);
    if (!histResult?.duplicate) store.packaging = cleared;
    next.storeroom = store;
    return next;
  }
  let resolvedInput = packagingInput;
  if (incomingIsLegacyShaped(packagingInput) && Array.isArray(prev.levels) && prev.levels.length) {
    resolvedInput = overlayLegacyRatiosOnLevels(prev, packagingInput);
  } else if (incomingIsLegacyShaped(packagingInput) && prev.version >= 2) {
    resolvedInput = {
      ...prev,
      ...packagingInput,
      levels: prev.levels,
      preset: prev.preset,
      version: prev.version,
    };
  }
  const nextPkg = assertStoreroomPackaging(resolvedInput);
  if (prev.levels && !nextPkg.levels?.length && nextPkg.enabled) {
    nextPkg.levels = prev.levels;
    nextPkg.preset = prev.preset || nextPkg.preset;
  }
  const histResult = appendPackagingHistory(store, prev, nextPkg, context);
  if (!histResult?.duplicate) store.packaging = nextPkg;
  next.storeroom = store;
  return next;
}

export function hasQtyByLevel(entry) {
  const map = entry?.qty_by_level;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return false;
  return Object.values(map).some((v) => v !== '' && v != null && String(v).trim() !== '');
}

export function legacyFieldsFromQtyByLevel(pkg, qtyByLevel = {}, loose) {
  const conf = normalizeStoreroomPackaging(pkg);
  const levels = conf.levels || [];
  const outer = levels[0];
  const inner = levels[1];
  const outerQty = outer ? (qtyByLevel[outer.id] ?? '') : '';
  const innerQty = inner ? (qtyByLevel[inner.id] ?? '') : '';
  const outerIsInnerKind = outer && (
    outer.type === 'packet' || outer.type === 'bag' || outer.type === 'carrier_bag'
    || outer.type === 'sack' || outer.type === 'bundle'
  );
  return {
    boxes: outer && !outerIsInnerKind ? outerQty : (inner ? outerQty : '0'),
    packets: inner ? innerQty : (outerIsInnerKind ? outerQty : '0'),
    loose: loose ?? '',
  };
}

function countForLegacyLevel(conf, entry, lvl, index) {
  if (hasQtyByLevel(entry)) {
    const byId = entry.qty_by_level[lvl.id];
    if (byId != null && byId !== '') return byId;
    return 0;
  }
  if (index === 0) {
    if (lvl.type === 'packet' || lvl.type === 'bag' || lvl.type === 'carrier_bag' || lvl.type === 'sack' || lvl.type === 'bundle') {
      return entry.packets ?? entry.bags ?? entry.boxes ?? 0;
    }
    return entry.boxes ?? entry.rolls ?? entry.bags ?? entry.pallets ?? entry.cartons ?? 0;
  }
  if (lvl.type === 'packet' || lvl.type === 'bag' || lvl.type === 'carrier_bag') {
    return entry.packets ?? entry.bags ?? 0;
  }
  return 0;
}

export function packagingQuantityFieldsFromBody(body = {}) {
  return {
    boxes: body.boxes,
    packets: body.packets,
    loose: body.loose,
    qty_by_level: body.qty_by_level,
    variable_containers: body.variable_containers,
    quantity_entry: body.quantity_entry || body.entry_mode,
    quantity: body.quantity,
  };
}

export function unitsFromPackagingEntry(pkg, entry = {}, { uom } = {}) {
  const conf = assertStoreroomPackaging(pkg);
  const allowBaseFraction = (uom == null || String(uom).trim() === '')
    ? true
    : baseUomAllowsFraction(uom);
  const loose = parseNonNegNumber(entry.loose ?? 0, 'Loose units', {
    allowZero: true,
    allowFraction: allowBaseFraction,
  });
  if (!conf.enabled || (!conf.levels.length && conf.mode === STOREROOM_PACKAGING_MODES.UNIT)) {
    if (uom == null || String(uom).trim() === '') {
      const n = Number(entry.loose ?? 0);
      if (!Number.isFinite(n) || n < 0) throw new Error('Quantity must be a valid number.');
      return n;
    }
    return assertAuthoritativeBaseQuantity(entry.loose ?? 0, uom, { allowZero: true, label: 'Quantity' });
  }

  const variable = Array.isArray(entry.variable_containers) ? entry.variable_containers : [];
  let fromVariable = 0;
  variable.forEach((row, i) => {
    fromVariable += parseNonNegNumber(row.base_qty ?? row.qty ?? row.pieces, `Container ${i + 1} quantity`, {
      allowZero: true,
      allowFraction: allowBaseFraction,
    });
  });
  const useVariableOnly = fromVariable > 0 || variable.some((row) => String(row?.base_qty ?? '').trim() !== '');

  if (conf.levels.length) {
    let total = loose + fromVariable;
    if (useVariableOnly) return total;
    conf.levels.forEach((lvl, index) => {
      const raw = countForLegacyLevel(conf, entry, lvl, index);
      const allowFraction = lvl.type === PACKAGING_CONTAINER_TYPES.ROLL;
      const count = parseNonNegNumber(raw ?? 0, packagingTypeLabel(lvl.type, lvl.custom_name), {
        allowZero: true,
        allowFraction,
      });
      const per = unitsPerContainer(conf.levels, index);
      if (count && per <= 0) throw new Error('Enter packaging quantities to calculate totals.');
      total += count * per;
    });
    return total;
  }

  const b = assertWholeNumber(entry.boxes ?? 0, 'Boxes', { allowZero: true });
  const p = assertWholeNumber(entry.packets ?? 0, 'Packets', { allowZero: true });
  const u = assertWholeNumber(entry.loose ?? 0, 'Loose units', { allowZero: true });
  if (conf.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) {
    return (p * conf.units_per_packet) + u + fromVariable;
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) {
    return (b * conf.units_per_box) + u + fromVariable;
  }
  return (b * conf.packets_per_box * conf.units_per_packet) + (p * conf.units_per_packet) + u + fromVariable;
}

export function buildStoreroomOpeningPayload({
  packaging,
  quantity,
  boxes,
  packets,
  loose,
  quantityEntry = 'packaging',
  qty_by_level,
  variable_containers,
} = {}) {
  if (!packagingIsEnabled(packaging)) {
    return { packaging: { enabled: false }, quantity };
  }
  if (String(quantityEntry || '') === 'direct') {
    return {
      packaging,
      quantity_entry: 'direct',
      quantity,
    };
  }
  return {
    packaging,
    quantity_entry: 'packaging',
    boxes,
    packets,
    loose,
    qty_by_level,
    variable_containers,
  };
}

export function stockEntryHasExplicitQuantity({
  packaging,
  quantityEntry,
  quantity,
  boxes,
  packets,
  loose,
  qty_by_level,
  variable_containers,
} = {}) {
  if (!packagingIsEnabled(packaging) || String(quantityEntry || '') === 'direct') {
    return quantity !== '' && quantity != null && String(quantity).trim() !== '';
  }
  const vals = [
    boxes,
    packets,
    loose,
    ...Object.values(qty_by_level || {}),
    ...(Array.isArray(variable_containers) ? variable_containers.map((row) => row?.base_qty) : []),
  ];
  return vals.some((v) => v !== '' && v != null && String(v).trim() !== '');
}

export function openingBaseQuantityFromBody(body = {}) {
  const pkg = body.packaging;
  const uom = body.default_uom || body.uom;
  const normalized = normalizeStoreroomQuantityBody(body, pkg);
  if (!packagingIsEnabled(pkg)) {
    const raw = normalized.quantity ?? 0;
    if (raw === '' || raw == null) return 0;
    if (!uom) {
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) throw new Error('Opening quantity is invalid.');
      return n;
    }
    return assertAuthoritativeBaseQuantity(raw, uom, { allowZero: true, label: 'Opening quantity' });
  }
  if (String(normalized.quantity_entry || '') === 'direct') {
    if (!uom) {
      const n = Number(normalized.quantity);
      if (!Number.isFinite(n) || n < 0) throw new Error('Opening quantity is invalid.');
      return n;
    }
    return assertAuthoritativeBaseQuantity(normalized.quantity, uom, {
      allowZero: true,
      label: 'Opening quantity',
    });
  }
  return unitsFromPackagingEntry(pkg, {
    boxes: normalized.boxes,
    packets: normalized.packets,
    loose: normalized.loose,
    qty_by_level: normalized.qty_by_level,
    variable_containers: normalized.variable_containers,
  }, { uom });
}

export function resolveCatalogStoreroomQtyFields(body = {}, pkg) {
  const qtyFields = packagingQuantityFieldsFromBody(
    normalizeStoreroomQuantityBody({
      ...body,
      quantity: body.delta ?? body.quantity,
    }, pkg),
  );
  const quantity = openingBaseQuantityFromBody({
    packaging: pkg,
    default_uom: body.default_uom || body.uom,
    ...qtyFields,
    quantity: qtyFields.quantity,
  });
  return { ...qtyFields, quantity };
}

export function breakdownFromBaseUnits(totalUnits, pkg) {
  const conf = normalizeStoreroomPackaging(pkg);
  const total = Math.max(0, Number(totalUnits) || 0);
  if (!conf.enabled || (!conf.levels.length && conf.mode === STOREROOM_PACKAGING_MODES.UNIT)) {
    return {
      boxes: 0,
      packets: 0,
      loose: total,
      total,
      units_per_box: 0,
      packets_per_box: 0,
      units_per_packet: 0,
      enabled: false,
      mode: STOREROOM_PACKAGING_MODES.UNIT,
      counts: {},
    };
  }
  if (conf.levels.length) {
    let remaining = total;
    const counts = {};
    conf.levels.forEach((lvl, index) => {
      const per = unitsPerContainer(conf.levels, index);
      const n = per > 0 ? Math.floor(remaining / per) : 0;
      counts[lvl.id] = n;
      remaining -= n * per;
    });
    const box = conf.levels.find((l) => l.type === 'box');
    const packet = conf.levels.find((l) => l.type === 'packet');
    return {
      boxes: box ? counts[box.id] : (conf.levels[0] ? counts[conf.levels[0].id] : 0),
      packets: packet ? counts[packet.id] : 0,
      loose: remaining,
      total,
      units_per_box: conf.units_per_box,
      packets_per_box: conf.packets_per_box,
      units_per_packet: conf.units_per_packet,
      enabled: true,
      mode: conf.mode,
      counts,
    };
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) {
    const upp = Math.max(1, conf.units_per_packet);
    const packets = Math.floor(total / upp);
    const loose = total % upp;
    return {
      boxes: 0, packets, loose, total,
      units_per_box: 0, packets_per_box: 0, units_per_packet: upp,
      enabled: true, mode: conf.mode, counts: {},
    };
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) {
    const upb = Math.max(1, conf.units_per_box);
    const boxes = Math.floor(total / upb);
    const loose = total % upb;
    return {
      boxes, packets: 0, loose, total,
      units_per_box: upb, packets_per_box: 0, units_per_packet: 0,
      enabled: true, mode: conf.mode, counts: {},
    };
  }
  const packetsPerBox = Math.max(1, conf.packets_per_box);
  const unitsPerPacket = Math.max(1, conf.units_per_packet);
  const unitsPerBox = packetsPerBox * unitsPerPacket;
  const boxes = Math.floor(total / unitsPerBox);
  const remaining = total % unitsPerBox;
  const packets = Math.floor(remaining / unitsPerPacket);
  const loose = remaining % unitsPerPacket;
  return {
    boxes, packets, loose, total,
    units_per_box: unitsPerBox, packets_per_box: packetsPerBox, units_per_packet: unitsPerPacket,
    enabled: true, mode: conf.mode, counts: {},
  };
}

export function formatStoreroomPackagingSummary(pkg, uomLabel = 'units') {
  const conf = normalizeStoreroomPackaging(pkg);
  if (!conf.enabled) return '';
  const lines = packagingHierarchyLines(conf, uomLabel);
  if (!lines.length) return 'Enter packaging quantities to calculate totals.';
  return lines.join(' · ');
}

export function packagingHierarchyLines(pkg, uomLabel = 'units') {
  const conf = normalizeStoreroomPackaging(pkg);
  if (!conf.enabled) return [];
  const word = String(uomLabel || 'Units').split(' ')[0] || 'Units';
  if (conf.levels.length) {
    const lines = [];
    conf.levels.forEach((lvl, i) => {
      const n = Number(lvl.child_count) || 0;
      if (n <= 0) return;
      const parent = packagingTypeLabel(lvl.type, lvl.custom_name);
      const child = conf.levels[i + 1]
        ? packagingTypeLabel(conf.levels[i + 1].type, conf.levels[i + 1].custom_name)
        : word;
      const childWord = n === 1 ? child : `${child}s`.replace(/ss$/, 's');
      lines.push(`1 ${parent} = ${n} ${childWord}`);
    });
    return lines;
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT && conf.units_per_packet > 0) {
    return [`1 Packet = ${conf.units_per_packet} ${word}`];
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT && conf.units_per_box > 0) {
    return [`1 Box = ${conf.units_per_box} ${word}`];
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT
    && conf.packets_per_box > 0 && conf.units_per_packet > 0) {
    return [
      `1 Box = ${conf.packets_per_box} Packets`,
      `1 Packet = ${conf.units_per_packet} ${word}`,
    ];
  }
  return [];
}

export function packagingConfigReady(pkg) {
  const conf = normalizeStoreroomPackaging(pkg);
  if (!conf.enabled) return true;
  if (conf.levels.length) return conf.levels.every((l) => Number(l.child_count) > 0);
  if (conf.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) return conf.units_per_packet > 0;
  if (conf.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) return conf.units_per_box > 0;
  if (conf.mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT) {
    return conf.packets_per_box > 0 && conf.units_per_packet > 0;
  }
  return false;
}

export function applyPresetToPackaging(current, presetId) {
  const prev = current && typeof current === 'object' ? current : emptyStoreroomPackaging();
  if (presetId === PACKAGING_PRESETS.INDIVIDUAL_UNITS || !presetId) {
    return emptyStoreroomPackaging();
  }
  const ratios = {
    packets_per_box: prev.packets_per_box,
    units_per_packet: prev.units_per_packet,
    units_per_box: prev.units_per_box,
  };
  const levels = levelsFromPreset(presetId, ratios);
  return normalizeStoreroomPackaging({
    enabled: true,
    preset: presetId,
    levels,
    packets_per_box: prev.packets_per_box,
    units_per_packet: prev.units_per_packet,
    units_per_box: prev.units_per_box,
  });
}

export function storeroomDisplayImageUrl(row, parentImageUrl = '') {
  const own = String(row?.image_url || row?.metadata?.storeroom?.image_url || '').trim();
  if (own) return own;
  return String(parentImageUrl || row?.metadata?.parent_image_url || '').trim();
}
