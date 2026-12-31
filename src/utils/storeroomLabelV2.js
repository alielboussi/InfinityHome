/** Storeroom Zebra label V2 — 80×68 mm face. Browser-safe geometry and copy rules. */

export const STOREROOM_LABEL_KIND = 'storeroom';
export const STOREROOM_LABEL_FACE_WIDTH_MM = 80;
export const STOREROOM_LABEL_FACE_HEIGHT_MM = 68;
export const STOREROOM_LABEL_GAP_MM = 3;
export const STOREROOM_LABEL_MIN_INSET_MM = 2;
export const STOREROOM_LABEL_MAX_COPIES = 99_999_999; // Zebra ^PQ quantity range
export const STOREROOM_LABEL_REF_DPMM = 8;

/** 203 dpi Zebra heads are treated as 8 dots/mm so the face is 640×544. */
export function storeroomLabelDotsPerMm(dpi = 203) {
  const n = Number(dpi);
  if (!Number.isFinite(n) || n <= 0) return STOREROOM_LABEL_REF_DPMM;
  if (Math.round(n) === 203) return STOREROOM_LABEL_REF_DPMM;
  return n / 25.4;
}

export function mmToStoreroomDots(mm, dpmm = STOREROOM_LABEL_REF_DPMM) {
  return Math.round(Number(mm) * Number(dpmm));
}

export function storeroomLabelFaceDots(dpmm = STOREROOM_LABEL_REF_DPMM) {
  return {
    width: mmToStoreroomDots(STOREROOM_LABEL_FACE_WIDTH_MM, dpmm),
    height: mmToStoreroomDots(STOREROOM_LABEL_FACE_HEIGHT_MM, dpmm),
    gap: mmToStoreroomDots(STOREROOM_LABEL_GAP_MM, dpmm),
    inset: mmToStoreroomDots(STOREROOM_LABEL_MIN_INSET_MM, dpmm),
  };
}

export function storeroomLabelPitchDots(dpmm = STOREROOM_LABEL_REF_DPMM) {
  const face = storeroomLabelFaceDots(dpmm);
  return face.height + face.gap;
}

/** Zones from the 640×544 reference, scaled to printer dpmm. Top-left origin. */
export function storeroomLabelV2Zones(dpmm = STOREROOM_LABEL_REF_DPMM) {
  const s = Number(dpmm) / STOREROOM_LABEL_REF_DPMM;
  const z = (n) => Math.round(n * s);
  return {
    header: { x: z(16), y: z(20), w: z(608), h: z(52) },
    details: { x: z(26), y: z(84), w: z(374), h: z(219) },
    qrPanel: { x: z(414), y: z(79), w: z(205), h: z(226) },
    sepTop: { y: z(316) },
    barcode: { x: z(26), y: z(337), w: z(588), h: z(82) },
    skuText: { x: z(26), y: z(430), w: z(588), h: z(40) },
    sepBottom: { y: z(483) },
    footer: { x: z(16), y: z(494), w: z(608), h: z(31) },
    face: storeroomLabelFaceDots(dpmm),
  };
}

export function storeroomLabelPitchMm() {
  return STOREROOM_LABEL_FACE_HEIGHT_MM + STOREROOM_LABEL_GAP_MM;
}

export function validateStoreroomLabelCopies(raw) {
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new Error('Copies must be a positive whole number.');
  }
  if (n > STOREROOM_LABEL_MAX_COPIES) {
    throw new Error(`Copies cannot exceed ${STOREROOM_LABEL_MAX_COPIES}.`);
  }
  return n;
}

/** Fallback for callers without a stock balance. */
export function defaultStoreroomLabelCopies() {
  return 1;
}

export function dedupeStoreroomLabelSelections(items = []) {
  const seen = new Set();
  const out = [];
  for (const item of items) {
    const id = String(item?.assembly_id || item?.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(item);
  }
  return out;
}

export function totalStoreroomPhysicalLabels(items = []) {
  return (items || []).reduce((sum, row) => {
    try {
      return sum + validateStoreroomLabelCopies(row.copies ?? 1);
    } catch {
      return sum;
    }
  }, 0);
}

export function formatStoreroomLabelCatStamp(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) throw new Error('Invalid printedAt');
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Lusaka',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const pick = (type) => parts.find((p) => p.type === type)?.value ?? '';
  const month = pick('month').replace('.', '').toUpperCase();
  return `${pick('day')} ${month} ${pick('year')} ${pick('hour')}:${pick('minute')} CAT`;
}

function positiveMeasure(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * SIZE line. Never invent units or fill blanks with zero.
 * @returns {{ line: string, ambiguous: boolean, omitted: boolean }}
 */
export function formatStoreroomLabelSize(input = {}) {
  const unit = String(input.unit || input.dim_unit || '').trim();
  const diameter = positiveMeasure(input.diameter ?? input.dim_diameter);
  const length = positiveMeasure(input.length ?? input.dim_length);
  const width = positiveMeasure(input.width ?? input.dim_width);
  const height = positiveMeasure(input.height ?? input.dim_height);
  const thickness = positiveMeasure(input.thickness ?? input.dim_thickness);
  const known = [diameter, length, width, height, thickness].filter((v) => v != null);
  if (!known.length) return { line: '', omitted: true, ambiguous: false };
  if (!unit) {
    return { line: '', omitted: true, ambiguous: true };
  }
  const fmt = (n) => String(n);
  if (diameter != null && length == null && width == null && height == null && thickness == null) {
    return { line: `Ø ${fmt(diameter)} ${unit}`, omitted: false, ambiguous: false };
  }
  if (known.length === 1 && height != null) {
    return { line: `${fmt(height)} ${unit} (H)`, omitted: false, ambiguous: false };
  }
  if (known.length === 1 && length != null) {
    return { line: `${fmt(length)} ${unit} (L)`, omitted: false, ambiguous: false };
  }
  if (known.length === 1 && width != null) {
    return { line: `${fmt(width)} ${unit} (W)`, omitted: false, ambiguous: false };
  }
  if (known.length === 1 && thickness != null) {
    return { line: `${fmt(thickness)} ${unit} (T)`, omitted: false, ambiguous: false };
  }
  if (width != null && height != null && length == null && thickness == null && diameter == null) {
    return { line: `${fmt(width)} × ${fmt(height)} ${unit} (W × H)`, omitted: false, ambiguous: false };
  }
  if (length != null && width != null && thickness != null && height == null) {
    return { line: `${fmt(length)} × ${fmt(width)} × ${fmt(thickness)} ${unit} (L × W × T)`, omitted: false, ambiguous: false };
  }
  if (length != null && width != null && height != null) {
    return { line: `${fmt(length)} × ${fmt(width)} × ${fmt(height)} ${unit} (L × W × H)`, omitted: false, ambiguous: false };
  }
  if (length != null && width != null) {
    return { line: `${fmt(length)} × ${fmt(width)} ${unit} (L × W)`, omitted: false, ambiguous: false };
  }
  return { line: '', omitted: true, ambiguous: true };
}

export function wrapStoreroomLabelText(text, maxChars, maxLines) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const width = Math.max(8, Math.floor(Number(maxChars) || 24));
  const lines = [];
  const words = raw.split(/\s+/);
  let cur = '';
  for (const word of words) {
    const next = cur ? `${cur} ${word}` : word;
    if (next.length <= width) {
      cur = next;
      continue;
    }
    if (cur) lines.push(cur);
    if (word.length > width) {
      for (let i = 0; i < word.length; i += width) {
        lines.push(word.slice(i, i + width));
      }
      cur = '';
    } else {
      cur = word;
    }
  }
  if (cur) lines.push(cur);
  const cap = Math.max(1, Math.floor(Number(maxLines) || 2));
  if (lines.length > cap) {
    const err = new Error('Name does not fit the label.');
    err.code = 'label-fit';
    err.field = 'name';
    throw err;
  }
  return lines;
}

export function exactStoreroomLabelSku(raw) {
  return String(raw ?? '');
}

const UOM_DISPLAY = {
  pcs: 'Piece (PCS)',
  piece: 'Piece (PCS)',
  ea: 'Piece (PCS)',
  each: 'Piece (PCS)',
  m: 'Meter (m)',
  meter: 'Meter (m)',
  metre: 'Meter (m)',
  l: 'Liter (L)',
  liter: 'Liter (L)',
  litre: 'Liter (L)',
  kg: 'Kilogram (kg)',
  kilogram: 'Kilogram (kg)',
  sheet: 'Sheet',
  roll: 'Roll',
  set: 'Set',
  pair: 'Pair',
};

export function formatStoreroomLabelUom(code, label) {
  const slug = String(code || '').trim().toLowerCase();
  if (UOM_DISPLAY[slug]) return UOM_DISPLAY[slug];
  const pretty = String(label || '').trim();
  const c = String(code || '').trim();
  if (pretty && c && pretty.toLowerCase() !== c.toLowerCase()) {
    return `${pretty} (${c.toUpperCase()})`;
  }
  if (pretty) return pretty;
  return c;
}

export function checkboxHeaderState(pageIds, selected) {
  const ids = (pageIds || []).map((id) => String(id));
  const n = ids.filter((id) => selected?.has?.(id)).length;
  return {
    checked: ids.length > 0 && n === ids.length,
    indeterminate: n > 0 && n < ids.length,
    selectedOnPage: n,
  };
}
