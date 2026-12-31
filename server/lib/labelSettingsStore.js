/**
 * Named roll profiles and immutable template revisions.
 * Production uses the Firestore-backed data client. LABEL_SETTINGS_MOCK=1 uses
 * an in-process mock; set LABEL_SETTINGS_PERSIST_FILE to survive API restarts.
 */
import fs from 'fs';
import path from 'path';
import { newUuid } from './uuid.js';
import {
  CLASSIC_TEMPLATE_ID,
  classicStoreroomTemplate,
  nativeCustomerOrderTemplate,
  nativeSalesStorageTemplate,
  nativeWarehouseProductionTemplate,
  NATIVE_CUSTOMER_TEMPLATE_ID,
  NATIVE_PRODUCTION_TEMPLATE_ID,
  NATIVE_STORAGE_TEMPLATE_ID,
  portablePriceTagTemplate,
  PRICE_TEMPLATE_ID,
  printerDpiReadonly,
  printerIdentity,
  templateCompatibleWithRoll,
  testOffsetTemplate,
  validateLabelTemplate,
  validateRollProfile,
} from '../../src/utils/labelTemplateContract.js';

const ROLLS = 'warehouse_label_rolls';
const TEMPLATES = 'warehouse_label_templates';
const PRINTERS = 'warehouse_label_printers';
const JOBS = 'warehouse_label_jobs';

const mock = {
  rolls: new Map(),
  templates: new Map(),
  printers: new Map(),
  jobs: new Map(),
  assignments: new Map(),
};

const deletedTemplates = new Map();
let hydrated = false;

function useMock() {
  return String(process.env.LABEL_SETTINGS_MOCK || '').trim() === '1';
}

function persistFile() {
  return String(process.env.LABEL_SETTINGS_PERSIST_FILE || '').trim();
}

function hydrateMock() {
  if (!useMock() || hydrated) return;
  hydrated = true;
  const file = persistFile();
  if (!file) return;
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    ['rolls', 'templates', 'printers', 'jobs', 'assignments'].forEach((key) => {
      (data[key] || []).forEach((row) => {
        const id = row.id || row.route_id;
        if (id) mock[key].set(id, row);
      });
    });
    (data.deleted || []).forEach((row) => {
      if (row?.id) deletedTemplates.set(row.id, row);
    });
  } catch {
    /* first run */
  }
}

function flushMock() {
  const file = persistFile();
  if (!useMock() || !file) return;
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const pack = (m) => [...m.values()];
    fs.writeFileSync(file, `${JSON.stringify({
      rolls: pack(mock.rolls),
      templates: pack(mock.templates),
      printers: pack(mock.printers),
      jobs: pack(mock.jobs),
      assignments: pack(mock.assignments),
      deleted: [...deletedTemplates.values()],
    }, null, 2)}\n`);
  } catch {
    /* ignore */
  }
}

async function tableGet(sb, table, id) {
  if (useMock()) {
    hydrateMock();
    const row = mock[tableKey(table)]?.get(id) || null;
    return row;
  }
  const { data, error } = await sb.from(table).select('*').eq('id', id).maybeSingle();
  if (error) throw new Error(error.message || `Failed to load ${table}`);
  return data || null;
}

async function tableList(sb, table) {
  if (useMock()) {
    hydrateMock();
    return [...(mock[tableKey(table)]?.values() || [])];
  }
  const { data, error } = await sb.from(table).select('*');
  if (error) throw new Error(error.message || `Failed to list ${table}`);
  return data || [];
}

async function tableUpsert(sb, table, row) {
  if (useMock()) {
    hydrateMock();
    const key = row.id || row.route_id;
    mock[tableKey(table)].set(key, { ...row });
    flushMock();
    return row;
  }
  const { data, error } = await sb.from(table).upsert([row]).select('*').single();
  if (error) throw new Error(error.message || `Failed to save ${table}`);
  return data;
}

async function tableDelete(sb, table, id) {
  if (useMock()) {
    hydrateMock();
    mock[tableKey(table)]?.delete(id);
    flushMock();
    return;
  }
  const { error } = await sb.from(table).delete().eq('id', id);
  if (error) throw new Error(error.message || `Failed to delete ${table}`);
}

function tableKey(table) {
  if (table === ROLLS) return 'rolls';
  if (table === TEMPLATES) return 'templates';
  if (table === PRINTERS) return 'printers';
  if (table === JOBS) return 'jobs';
  if (table === 'warehouse_label_assignments') return 'assignments';
  throw new Error('unknown table');
}

function defaultClassicRoll() {
  return {
    id: 'roll-classic-80x68',
    name: 'Loaded Classic 80 × 68 mm',
    widthMm: 80,
    heightMm: 68,
    gapMm: 3,
    system: true,
    created_at: '2026-01-01T00:00:00.000Z',
  };
}

export async function ensureLabelDefaults(sb) {
  hydrateMock();
  const classic = classicStoreroomTemplate();
  const test = testOffsetTemplate();
  const existingClassic = await tableGet(sb, TEMPLATES, CLASSIC_TEMPLATE_ID);
  await tableUpsert(sb, TEMPLATES, {
    id: CLASSIC_TEMPLATE_ID,
    revision: existingClassic?.revision || 1,
    immutable: true,
    system: true,
    testOnly: false,
    template: classic,
    created_at: existingClassic?.created_at || new Date().toISOString(),
  });
  const existingTest = await tableGet(sb, TEMPLATES, test.id);
  if (!existingTest) {
    await tableUpsert(sb, TEMPLATES, {
      id: test.id,
      revision: 1,
      immutable: true,
      system: false,
      testOnly: true,
      template: test,
      created_at: new Date().toISOString(),
    });
  }
  const price = portablePriceTagTemplate();
  const existingPrice = await tableGet(sb, TEMPLATES, PRICE_TEMPLATE_ID);
  if (!existingPrice) {
    await tableUpsert(sb, TEMPLATES, {
      id: PRICE_TEMPLATE_ID,
      revision: 1,
      immutable: true,
      system: true,
      testOnly: false,
      template: price,
      created_at: new Date().toISOString(),
    });
  }
  const natives = [
    [NATIVE_PRODUCTION_TEMPLATE_ID, nativeWarehouseProductionTemplate()],
    [NATIVE_CUSTOMER_TEMPLATE_ID, nativeCustomerOrderTemplate()],
    [NATIVE_STORAGE_TEMPLATE_ID, nativeSalesStorageTemplate()],
  ];
  for (const [id, template] of natives) {
    const existing = await tableGet(sb, TEMPLATES, id);
    await tableUpsert(sb, TEMPLATES, {
      id,
      revision: existing?.revision || 1,
      immutable: true,
      system: true,
      testOnly: false,
      template,
      created_at: existing?.created_at || new Date().toISOString(),
    });
  }
  const roll = await tableGet(sb, ROLLS, defaultClassicRoll().id);
  if (!roll) await tableUpsert(sb, ROLLS, defaultClassicRoll());
  const printerId = printerIdentity();
  const printer = await tableGet(sb, PRINTERS, printerId);
  if (!printer) {
    await tableUpsert(sb, PRINTERS, {
      id: printerId,
      roll_id: defaultClassicRoll().id,
      assignments: { storeroom: CLASSIC_TEMPLATE_ID },
      dpi: printerDpiReadonly(),
      revision: 1,
      updated_at: new Date().toISOString(),
    });
  }
}


export async function saveRollProfile(sb, body) {
  await ensureLabelDefaults(sb);
  const profile = validateRollProfile(body);
  const id = String(body.id || newUuid());
  const existing = await tableGet(sb, ROLLS, id);
  if (existing?.system) throw Object.assign(new Error('System roll profiles cannot be overwritten.'), { status: 400 });
  const row = {
    id,
    ...profile,
    system: false,
    created_at: existing?.created_at || new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  return tableUpsert(sb, ROLLS, row);
}

export async function deleteRollProfile(sb, id) {
  await ensureLabelDefaults(sb);
  const rollId = String(id || '').trim();
  const existing = await tableGet(sb, ROLLS, rollId);
  if (!existing) throw Object.assign(new Error('Label size not found.'), { status: 404 });
  if (existing.system) {
    throw Object.assign(new Error('The original label size cannot be deleted.'), { status: 400 });
  }
  const printer = await tableGet(sb, PRINTERS, printerIdentity());
  if (printer?.roll_id === rollId) {
    throw Object.assign(new Error('This size is currently loaded on the printer. Choose another size before deleting it.'), { status: 400 });
  }
  await tableDelete(sb, ROLLS, rollId);
  return { ok: true, id: rollId };
}

export async function importTemplateRevision(sb, rawJson, { actor } = {}) {
  await ensureLabelDefaults(sb);
  const template = validateLabelTemplate(rawJson, { allowSystem: false });
  if (template.testOnly !== true && template.id === CLASSIC_TEMPLATE_ID) {
    throw Object.assign(new Error('Import Classic under a new name; the original stays read-only.'), { status: 400 });
  }
  const id = newUuid();
  const row = {
    id,
    revision: 1,
    immutable: true,
    system: false,
    testOnly: template.testOnly === true,
    imported: true,
    actor: String(actor || ''),
    template: { ...template, id, system: false },
    created_at: new Date().toISOString(),
  };
  await tableUpsert(sb, TEMPLATES, row);
  return { id, revision: 1, template: row.template, active: false };
}

export async function duplicateTemplate(sb, templateId, name) {
  await ensureLabelDefaults(sb);
  const src = await tableGet(sb, TEMPLATES, templateId);
  if (!src?.template) throw Object.assign(new Error('Template not found.'), { status: 404 });
  const copy = validateLabelTemplate({
    ...src.template,
    id: undefined,
    system: false,
    testOnly: false,
    name: String(name || `${src.template.name} copy`).trim(),
  });
  const id = newUuid();
  const row = {
    id,
    revision: 1,
    immutable: true,
    system: false,
    template: { ...copy, id },
    created_at: new Date().toISOString(),
  };
  await tableUpsert(sb, TEMPLATES, row);
  return row;
}

export async function getTemplate(sb, id) {
  await ensureLabelDefaults(sb);
  const row = await tableGet(sb, TEMPLATES, id);
  if (!row || row.deleted) throw Object.assign(new Error('Template not found.'), { status: 404 });
  return row;
}

export async function saveTemplateRevision(sb, { templateId, template, actor, asNew }) {
  await ensureLabelDefaults(sb);
  const validated = validateLabelTemplate({ ...template, system: false, id: asNew ? undefined : template.id });
  if (asNew) {
    return importTemplateRevision(sb, { ...validated, id: undefined, name: validated.name }, { actor });
  }
  const existing = await tableGet(sb, TEMPLATES, templateId);
  if (!existing) throw Object.assign(new Error('Template not found.'), { status: 404 });
  if (existing.system || existing.immutable && existing.id === CLASSIC_TEMPLATE_ID) {
    return importTemplateRevision(sb, { ...validated, id: undefined, name: `${validated.name} (edit)` }, { actor });
  }
  const row = {
    ...existing,
    revision: Number(existing.revision || 1) + 1,
    template: { ...validated, id: existing.id, system: false },
    updated_at: new Date().toISOString(),
    updated_by: String(actor || ''),
  };
  return tableUpsert(sb, TEMPLATES, row);
}

export async function softDeleteTemplate(sb, templateId, { actor } = {}) {
  await ensureLabelDefaults(sb);
  const existing = await tableGet(sb, TEMPLATES, templateId);
  if (!existing) throw Object.assign(new Error('Template not found.'), { status: 404 });
  if (existing.system) {
    throw Object.assign(new Error('The original template cannot be deleted.'), { status: 400 });
  }
  const printer = await tableGet(sb, PRINTERS, printerIdentity());
  const assigned = printer?.assignments && Object.values(printer.assignments).includes(templateId);
  const routes = await tableList(sb, 'warehouse_label_assignments');
  const routeHit = routes.some((row) => row.template_id === templateId);
  if (assigned || routeHit) {
    throw Object.assign(new Error('This layout is in use. Assign another layout first.'), { status: 409 });
  }
  const snapshot = { ...existing, deleted_at: new Date().toISOString(), deleted_by: String(actor || '') };
  deletedTemplates.set(templateId, snapshot);
  await tableDelete(sb, TEMPLATES, templateId);
  flushMock();
  return { ok: true, id: templateId };
}

export async function restoreTemplate(sb, templateId) {
  const snap = deletedTemplates.get(templateId);
  if (!snap) throw Object.assign(new Error('Nothing to restore.'), { status: 404 });
  delete snap.deleted_at;
  await tableUpsert(sb, TEMPLATES, snap);
  deletedTemplates.delete(templateId);
  flushMock();
  return snap;
}

export function listDeletedTemplates() {
  return [...deletedTemplates.values()].map((row) => ({
    id: row.id,
    name: row.template?.name,
    deleted_at: row.deleted_at,
  }));
}

export async function listLabelLibrary(sb) {
  await ensureLabelDefaults(sb);
  return {
    dpi: printerDpiReadonly(),
    printer_id: printerIdentity(),
    rolls: await tableList(sb, ROLLS),
    templates: (await tableList(sb, TEMPLATES)).filter((row) => !row.deleted).map((row) => ({
      id: row.id,
      name: row.template?.name,
      revision: row.revision,
      system: row.system === true,
      testOnly: row.testOnly === true,
      face: row.template?.face,
      recommendedGapMm: row.template?.recommendedGapMm,
    })),
    printer: await tableGet(sb, PRINTERS, printerIdentity()),
    deleted: listDeletedTemplates(),
  };
}

export async function activateOnPrinter(sb, { rollId, templateId, labelKind = 'storeroom', expectedRevision, actor }) {
  await ensureLabelDefaults(sb);
  const printerId = printerIdentity();
  const printer = await tableGet(sb, PRINTERS, printerId);
  if (!printer) throw new Error('Printer record missing.');
  if (expectedRevision != null && Number(printer.revision) !== Number(expectedRevision)) {
    throw Object.assign(new Error('This printer was updated by someone else. Reload before activating.'), { status: 409 });
  }
  const roll = await tableGet(sb, ROLLS, rollId);
  if (!roll) throw Object.assign(new Error('Roll profile not found.'), { status: 404 });
  const tmpl = await tableGet(sb, TEMPLATES, templateId);
  if (!tmpl?.template) throw Object.assign(new Error('Template not found.'), { status: 404 });
  if (tmpl.testOnly) {
    throw Object.assign(new Error('The offset test template must not be activated as the live default.'), { status: 400 });
  }
  const compat = templateCompatibleWithRoll(tmpl.template, roll);
  if (!compat.ok) throw Object.assign(new Error(compat.reason), { status: 400 });
  const affected = Object.keys(printer.assignments || { storeroom: true });
  const next = {
    ...printer,
    roll_id: roll.id,
    assignments: { ...(printer.assignments || {}), [labelKind]: tmpl.id },
    revision: Number(printer.revision || 1) + 1,
    updated_at: new Date().toISOString(),
    updated_by: String(actor || ''),
  };
  await tableUpsert(sb, PRINTERS, next);
  return { printer: next, roll, template: tmpl, affected_kinds: affected };
}

export async function resolveActivePrintLayout(sb, { labelKind = 'storeroom' } = {}) {
  await ensureLabelDefaults(sb);
  const printer = await tableGet(sb, PRINTERS, printerIdentity());
  if (!printer) {
    return {
      source: 'defaults',
      dpi: printerDpiReadonly(),
      roll: defaultClassicRoll(),
      template: classicStoreroomTemplate(),
      printer_id: printerIdentity(),
    };
  }
  const roll = (await tableGet(sb, ROLLS, printer.roll_id)) || defaultClassicRoll();
  const templateId = printer.assignments?.[labelKind] || CLASSIC_TEMPLATE_ID;
  const tmplRow = await tableGet(sb, TEMPLATES, templateId);
  const template = tmplRow?.template || classicStoreroomTemplate();
  const compat = templateCompatibleWithRoll(template, roll);
  if (!compat.ok) {
    throw Object.assign(new Error(compat.reason), { status: 409, code: 'label-incompatible' });
  }
  return {
    source: 'printer',
    dpi: printerDpiReadonly(),
    printer_id: printer.id,
    printer_revision: printer.revision,
    roll,
    template,
    template_id: tmplRow?.id || CLASSIC_TEMPLATE_ID,
    template_revision: tmplRow?.revision || 1,
  };
}

export async function snapshotLabelJob(sb, snapshot) {
  const id = newUuid();
  const row = { id, ...snapshot, created_at: new Date().toISOString() };
  await tableUpsert(sb, JOBS, row);
  return row;
}

export async function listRouteAssignments(sb) {
  hydrateMock();
  const rows = await tableList(sb, 'warehouse_label_assignments');
  const out = {};
  rows.forEach((row) => {
    const id = row.route_id || row.id;
    if (id) out[id] = row;
  });
  return out;
}

export async function saveRouteAssignment(sb, row) {
  const id = String(row.route_id || row.id || '').trim();
  if (!id) throw new Error('route_id required');
  return tableUpsert(sb, 'warehouse_label_assignments', { ...row, id, route_id: id });
}
