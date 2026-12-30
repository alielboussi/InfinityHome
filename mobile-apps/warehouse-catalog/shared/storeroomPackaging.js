/** Storeroom packaging config. Authoritative stock is always base units. */

export const STOREROOM_PACKAGING_MODES = Object.freeze({
  UNIT: 'unit',
  PACKET_UNIT: 'packet_unit',
  BOX_UNIT: 'box_unit',
  BOX_PACKET_UNIT: 'box_packet_unit',
});

function positiveInt(value, fallback = 0) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
}

function assertWholeNumber(raw, label, { allowZero = false } = {}) {
  if (raw == null || raw === '') {
    if (allowZero) return 0;
    throw new Error(`${label} must be a positive whole number.`);
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new Error(`${label} must be a valid number.`);
  if (n !== Math.trunc(n)) throw new Error(`${label} must be a whole number.`);
  if (n < 0) throw new Error(`${label} cannot be negative.`);
  if (!allowZero && n < 1) throw new Error(`${label} must be a positive whole number.`);
  return n;
}

export function packagingIsEnabled(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return src.enabled === true || src.enabled === 'true';
}

export function emptyStoreroomPackaging() {
  return {
    enabled: false,
    mode: STOREROOM_PACKAGING_MODES.UNIT,
    packets_per_box: 0,
    units_per_packet: 0,
    units_per_box: 0,
  };
}

export function normalizeStoreroomPackaging(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const enabled = src.enabled === true || src.enabled === 'true';
  let mode = String(src.mode || '').trim();
  if (!Object.values(STOREROOM_PACKAGING_MODES).includes(mode)) {
    mode = enabled ? STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT : STOREROOM_PACKAGING_MODES.UNIT;
  }
  const packetsPerBox = positiveInt(src.packets_per_box ?? src.packetsPerBox, 0);
  const unitsPerPacket = positiveInt(src.units_per_packet ?? src.unitsPerPacket, 0);
  let unitsPerBox = positiveInt(src.units_per_box ?? src.unitsPerBox, 0);
  if (mode === STOREROOM_PACKAGING_MODES.BOX_PACKET_UNIT && packetsPerBox > 0 && unitsPerPacket > 0) {
    unitsPerBox = packetsPerBox * unitsPerPacket;
  }
  if (mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) {
    unitsPerBox = 0;
  }
  if (mode === STOREROOM_PACKAGING_MODES.BOX_UNIT && unitsPerBox < 1 && unitsPerPacket > 0) {
    unitsPerBox = unitsPerPacket;
  }
  const next = {
    enabled,
    mode,
    packets_per_box: packetsPerBox,
    units_per_packet: unitsPerPacket,
    units_per_box: unitsPerBox,
  };
  if (!enabled || mode === STOREROOM_PACKAGING_MODES.UNIT) {
    return { ...emptyStoreroomPackaging() };
  }
  return next;
}

export function assertStoreroomPackaging(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  if (!packagingIsEnabled(src)) return emptyStoreroomPackaging();
  const pkg = normalizeStoreroomPackaging(raw);
  if (!pkg.enabled || pkg.mode === STOREROOM_PACKAGING_MODES.UNIT) return pkg;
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
  return pkg;
}

export function packagingFromAssembly(row) {
  const meta = row?.metadata && typeof row.metadata === 'object' ? row.metadata : {};
  const store = meta.storeroom && typeof meta.storeroom === 'object' ? meta.storeroom : {};
  return normalizeStoreroomPackaging(store.packaging || meta.packaging || row?.packaging);
}

export function applyPackagingToStoreroomMetadata(meta, packagingInput) {
  const next = meta && typeof meta === 'object' ? { ...meta } : {};
  const store = next.storeroom && typeof next.storeroom === 'object' ? { ...next.storeroom } : {};
  if (packagingInput == null) return next;
  store.packaging = assertStoreroomPackaging(packagingInput);
  next.storeroom = store;
  return next;
}

export function unitsFromPackagingEntry(pkg, { boxes = 0, packets = 0, loose = 0 } = {}) {
  const conf = assertStoreroomPackaging(pkg);
  if (!conf.enabled || conf.mode === STOREROOM_PACKAGING_MODES.UNIT) {
    const n = Number(loose ?? 0);
    if (!Number.isFinite(n) || n < 0) throw new Error('Quantity must be a valid number.');
    return n;
  }
  const b = assertWholeNumber(boxes ?? 0, 'Boxes', { allowZero: true });
  const p = assertWholeNumber(packets ?? 0, 'Packets', { allowZero: true });
  const u = assertWholeNumber(loose ?? 0, 'Loose units', { allowZero: true });
  if (conf.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) {
    return (p * conf.units_per_packet) + u;
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) {
    return (b * conf.units_per_box) + u;
  }
  return (b * conf.packets_per_box * conf.units_per_packet) + (p * conf.units_per_packet) + u;
}

/** Form payload: packaging-off never carries hidden box/packet/loose counts. */
export function buildStoreroomOpeningPayload({
  packaging,
  quantity,
  boxes,
  packets,
  loose,
  quantityEntry = 'packaging',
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
  };
}

/** Opening/create quantity: packaging-off uses base quantity only. */
export function openingBaseQuantityFromBody(body = {}) {
  const pkg = body.packaging;
  if (!packagingIsEnabled(pkg)) {
    const raw = body.quantity ?? body.qty ?? 0;
    if (raw === '' || raw == null) return 0;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) throw new Error('Opening quantity is invalid.');
    return n;
  }
  if (String(body.quantity_entry || body.entry_mode || '') === 'direct') {
    const n = Number(body.quantity);
    if (!Number.isFinite(n) || n < 0) throw new Error('Opening quantity is invalid.');
    return n;
  }
  return unitsFromPackagingEntry(pkg, {
    boxes: body.boxes,
    packets: body.packets,
    loose: body.loose,
  });
}

export function breakdownFromBaseUnits(totalUnits, pkg) {
  const conf = normalizeStoreroomPackaging(pkg);
  const total = Math.max(0, Number(totalUnits) || 0);
  if (!conf.enabled || conf.mode === STOREROOM_PACKAGING_MODES.UNIT) {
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
    };
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) {
    const upp = Math.max(1, conf.units_per_packet);
    const packets = Math.floor(total / upp);
    const loose = total % upp;
    return {
      boxes: 0,
      packets,
      loose,
      total,
      units_per_box: 0,
      packets_per_box: 0,
      units_per_packet: upp,
      enabled: true,
      mode: conf.mode,
    };
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) {
    const upb = Math.max(1, conf.units_per_box);
    const boxes = Math.floor(total / upb);
    const loose = total % upb;
    return {
      boxes,
      packets: 0,
      loose,
      total,
      units_per_box: upb,
      packets_per_box: 0,
      units_per_packet: 0,
      enabled: true,
      mode: conf.mode,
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
    boxes,
    packets,
    loose,
    total,
    units_per_box: unitsPerBox,
    packets_per_box: packetsPerBox,
    units_per_packet: unitsPerPacket,
    enabled: true,
    mode: conf.mode,
  };
}

export function formatStoreroomPackagingSummary(pkg) {
  const conf = normalizeStoreroomPackaging(pkg);
  if (!conf.enabled || conf.mode === STOREROOM_PACKAGING_MODES.UNIT) return '';
  if (conf.mode === STOREROOM_PACKAGING_MODES.PACKET_UNIT) {
    return `1 packet = ${conf.units_per_packet} units`;
  }
  if (conf.mode === STOREROOM_PACKAGING_MODES.BOX_UNIT) {
    return `1 box = ${conf.units_per_box} units`;
  }
  return `1 box = ${conf.packets_per_box} packets · 1 packet = ${conf.units_per_packet} units · 1 box = ${conf.packets_per_box * conf.units_per_packet} units`;
}

export function storeroomDisplayImageUrl(row, parentImageUrl = '') {
  const own = String(row?.image_url || row?.metadata?.storeroom?.image_url || '').trim();
  if (own) return own;
  return String(parentImageUrl || row?.metadata?.parent_image_url || '').trim();
}
