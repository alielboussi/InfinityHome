import { newUuid } from './uuid.js';

export const STOREROOM_SCAN_OUT_EVENTS = 'storeroom_scan_out_events';
export const LEGACY_MATERIAL_USAGE = 'carpentry_production_material_usage';

const DEPT = new Set(['upholstery', 'carpentry', 'painting', 'aluminum', 'repair', 'quote']);

export function normalizeScanOutDepartment(raw, fallback = 'carpentry') {
  const d = String(raw || '').trim().toLowerCase();
  if (d === 'aluminium') return 'aluminum';
  if (DEPT.has(d)) return d;
  if (d === 'quote') return fallback || 'quote';
  return fallback || 'unknown';
}

export function unavailableLabel(value) {
  const s = String(value ?? '').trim();
  return s || 'Unavailable';
}

function userAliasFrom(user) {
  return String(
    user?.user_metadata?.full_name
    || user?.full_name
    || user?.displayName
    || user?.name
    || user?.email
    || '',
  ).trim();
}

export async function recordStoreroomScanOutEvents(sb, rows, context = {}) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return [];
  const now = String(context.scanned_at || new Date().toISOString());
  const department = normalizeScanOutDepartment(context.department, 'carpentry');
  const userId = String(context.user_id || context.user?.id || context.user?.uid || '').trim();
  const userAlias = userAliasFrom(context.user) || String(context.user_alias || '').trim();
  const userEmail = String(context.user_email || context.user?.email || '').trim();
  const recorded = [];

  for (const row of list) {
    const qty = Number(row.quantity);
    if (!(qty > 0)) continue;
    const id = String(row.event_id || row.id || newUuid()).trim();
    const idem = String(row.idempotency_key || id).trim();
    const { data: existing } = await sb
      .from(STOREROOM_SCAN_OUT_EVENTS)
      .select('id')
      .eq('idempotency_key', idem)
      .maybeSingle();
    if (existing?.id) continue;

    const doc = {
      id,
      idempotency_key: idem,
      scanned_at: now,
      department,
      material_assembly_id: String(row.material_assembly_id || '').trim() || null,
      material_name: String(row.name || row.material_name || '').trim() || null,
      sku: String(row.family_sku || row.sku || row.barcode || '').trim() || null,
      barcode: String(row.barcode || row.family_sku || row.sku || '').trim() || null,
      quantity: qty,
      uom: String(row.uom || '').trim() || null,
      uom_label: String(row.uom_label || '').trim() || null,
      warehouse_location_id: String(row.warehouse_location_id || '').trim() || null,
      warehouse_name: String(row.storeroom_label || row.warehouse_name || '').trim() || null,
      user_id: userId || null,
      user_alias: userAlias || null,
      user_email: userEmail || null,
      job_id: String(context.job_id || '').trim() || null,
      job_kind: String(context.job_kind || '').trim() || null,
      job_number: String(context.job_number || row.job_number || '').trim() || null,
      work_order: String(context.work_order || row.work_order || '').trim() || null,
      transaction_ref: String(context.transaction_ref || row.transaction_ref || '').trim() || null,
      remarks: String(context.remarks || row.remarks || '').trim() || null,
      material_category: String(row.material_category || context.material_category || '').trim() || null,
      qty_before: row.qty_before != null ? Number(row.qty_before) : null,
      qty_after: row.qty_after != null ? Number(row.qty_after) : null,
      reversed: false,
      created_at: now,
    };
    const { error } = await sb.from(STOREROOM_SCAN_OUT_EVENTS).insert(doc);
    if (error) {
      console.warn('[storeroom-scan-out] insert failed:', error.message || error);
      continue;
    }
    recorded.push(doc);
  }
  return recorded;
}

function inLusakaRange(iso, startMs, endMs) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return false;
  if (startMs != null && t < startMs) return false;
  if (endMs != null && t > endMs) return false;
  return true;
}

function parseLusakaBound(dateStr, timeStr, endOfDay) {
  const d = String(dateStr || '').trim();
  if (!d) return null;
  const t = String(timeStr || '').trim() || (endOfDay ? '23:59:59' : '00:00:00');
  const isoGuess = `${d}T${t.length === 5 ? `${t}:00` : t}`;
  const asLusaka = Date.parse(`${isoGuess}+02:00`);
  if (!Number.isNaN(asLusaka)) return asLusaka;
  const n = Date.parse(isoGuess);
  return Number.isNaN(n) ? null : n;
}

function haystack(row) {
  return [
    row.material_name, row.sku, row.barcode, row.warehouse_name, row.user_alias,
    row.job_number, row.work_order, row.department, row.uom, row.transaction_id,
    row.material_category, row.remarks,
  ].join(' ').toLowerCase();
}

function mapEventRow(row, { historical = false } = {}) {
  const scannedAt = row.scanned_at || row.created_at || null;
  return {
    transaction_id: row.id,
    scanned_at: scannedAt,
    timestamp_available: Boolean(scannedAt) && !historical,
    historical,
    department: normalizeScanOutDepartment(row.department, 'unknown'),
    material_name: unavailableLabel(row.material_name || row.name),
    sku: unavailableLabel(row.sku || row.family_sku || row.barcode),
    barcode: unavailableLabel(row.barcode || row.sku),
    quantity: Number(row.quantity) || 0,
    uom: unavailableLabel(row.uom_label || row.uom),
    warehouse: unavailableLabel(row.warehouse_name),
    warehouse_location_id: row.warehouse_location_id || null,
    user_alias: unavailableLabel(row.user_alias),
    job_number: unavailableLabel(row.job_number),
    work_order: unavailableLabel(row.work_order),
    remarks: row.remarks || '',
    qty_before: row.qty_before == null ? null : Number(row.qty_before),
    qty_after: row.qty_after == null ? null : Number(row.qty_after),
    material_category: unavailableLabel(row.material_category),
    related_job: unavailableLabel(row.job_id),
    reversed: row.reversed === true,
  };
}

function matchesFilters(row, f) {
  if (f.department && f.department !== 'all' && row.department !== f.department) return false;
  if (f.warehouse) {
    const w = String(f.warehouse).toLowerCase();
    if (!String(row.warehouse || '').toLowerCase().includes(w)) return false;
  }
  if (f.user_alias) {
    const u = String(f.user_alias).toLowerCase();
    if (!String(row.user_alias || '').toLowerCase().includes(u)) return false;
  }
  if (f.material_name) {
    const m = String(f.material_name).toLowerCase();
    if (!String(row.material_name || '').toLowerCase().includes(m)) return false;
  }
  if (f.material_category) {
    const c = String(f.material_category).toLowerCase();
    if (!String(row.material_category || '').toLowerCase().includes(c)) return false;
  }
  if (f.sku) {
    const s = String(f.sku).toLowerCase();
    if (!`${row.sku} ${row.barcode}`.toLowerCase().includes(s)) return false;
  }
  if (f.uom) {
    const u = String(f.uom).toLowerCase();
    if (!String(row.uom || '').toLowerCase().includes(u)) return false;
  }
  if (f.job_number) {
    const j = String(f.job_number).toLowerCase();
    if (!String(row.job_number || '').toLowerCase().includes(j)) return false;
  }
  if (f.work_order) {
    const w = String(f.work_order).toLowerCase();
    if (!String(row.work_order || '').toLowerCase().includes(w)) return false;
  }
  if (f.q) {
    const q = String(f.q).toLowerCase();
    if (!haystack(row).includes(q)) return false;
  }
  const startMs = parseLusakaBound(f.start_date, f.start_time, false);
  const endMs = parseLusakaBound(f.end_date, f.end_time, true);
  if ((startMs != null || endMs != null) && row.scanned_at) {
    if (!inLusakaRange(row.scanned_at, startMs, endMs)) return false;
  } else if ((startMs != null || endMs != null) && !row.scanned_at) {
    return false;
  }
  return true;
}

function summarize(rows) {
  const now = new Date();
  const lusakaYmd = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Lusaka',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const depts = new Set();
  const warehouses = new Set();
  const users = new Set();
  const materials = new Set();
  const byDept = {
    upholstery: 0, carpentry: 0, painting: 0, aluminum: 0, repair: 0, quote: 0, unknown: 0,
  };
  let today = 0;
  const qtyByUom = {};
  for (const r of rows) {
    depts.add(r.department);
    if (r.warehouse && r.warehouse !== 'Unavailable') warehouses.add(r.warehouse);
    if (r.user_alias && r.user_alias !== 'Unavailable') users.add(r.user_alias);
    if (r.sku && r.sku !== 'Unavailable') materials.add(r.sku);
    else if (r.material_name && r.material_name !== 'Unavailable') materials.add(r.material_name);
    if (byDept[r.department] != null) byDept[r.department] += 1;
    else byDept.unknown += 1;
    if (r.scanned_at) {
      const ymd = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Lusaka',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date(r.scanned_at));
      if (ymd === lusakaYmd) today += 1;
    }
    const uom = r.uom && r.uom !== 'Unavailable' ? r.uom : 'unspecified';
    qtyByUom[uom] = (qtyByUom[uom] || 0) + (Number(r.quantity) || 0);
  }
  return {
    total_transactions: rows.length,
    total_today: today,
    unique_materials: materials.size,
    active_departments: depts.size,
    active_warehouses: warehouses.size,
    unique_users: users.size,
    by_department: byDept,
    quantity_by_uom: qtyByUom,
  };
}

async function loadLegacyUsage(sb) {
  const { data, error } = await sb
    .from(LEGACY_MATERIAL_USAGE)
    .select('id, run_id, material_assembly_id, warehouse_location_id, quantity, uom, created_at')
    .order('created_at', { ascending: false })
    .limit(2000);
  if (error) return [];
  return (data || []).map((row) => mapEventRow({
    id: `legacy-usage-${row.id}`,
    scanned_at: row.created_at || null,
    department: 'carpentry',
    material_assembly_id: row.material_assembly_id,
    material_name: '',
    sku: '',
    quantity: row.quantity,
    uom: row.uom,
    warehouse_location_id: row.warehouse_location_id,
    warehouse_name: '',
    user_alias: '',
    job_number: '',
    work_order: row.run_id || '',
    remarks: 'Historical production usage (timestamp is usage row created_at)',
    qty_before: null,
    qty_after: null,
  }, { historical: !row.created_at }));
}

export async function listStoreroomScanOutEvents(sb, filters = {}) {
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(100, Math.max(10, Number(filters.page_size) || 50));
  const sort = String(filters.sort || 'scanned_at').trim();
  const dir = String(filters.dir || 'desc').toLowerCase() === 'asc' ? 1 : -1;

  const { data, error } = await sb
    .from(STOREROOM_SCAN_OUT_EVENTS)
    .select('*')
    .order('scanned_at', { ascending: false })
    .limit(5000);
  if (error) throw new Error(error.message || 'Failed to load scan-out events');

  let rows = (data || []).map((r) => mapEventRow(r));
  const includeLegacy = filters.include_legacy !== false;
  if (includeLegacy) {
    const legacy = await loadLegacyUsage(sb);
    const seen = new Set(rows.map((r) => r.transaction_id));
    for (const row of legacy) {
      if (seen.has(row.transaction_id)) continue;
      rows.push(row);
    }
  }

  rows = rows.filter((r) => matchesFilters(r, filters));
  rows.sort((a, b) => {
    const av = a[sort] ?? a.scanned_at ?? '';
    const bv = b[sort] ?? b.scanned_at ?? '';
    if (av < bv) return -1 * dir;
    if (av > bv) return 1 * dir;
    return 0;
  });

  const summary = summarize(rows);
  const total = rows.length;
  const start = (page - 1) * pageSize;
  const pageRows = rows.slice(start, start + pageSize);
  return {
    rows: pageRows,
    total,
    page,
    page_size: pageSize,
    summary,
  };
}

export async function listStoreroomScanOutEventsForExport(sb, filters = {}) {
  const payload = await listStoreroomScanOutEvents(sb, { ...filters, page: 1, page_size: 100 });
  if (payload.total <= 100) return payload.rows;
  const all = await listStoreroomScanOutEvents(sb, { ...filters, page: 1, page_size: Math.min(5000, payload.total) });
  return all.rows;
}
