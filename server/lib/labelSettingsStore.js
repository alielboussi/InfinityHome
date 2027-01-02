import {
  classicStoreroomTemplate, nativeWarehouseProductionTemplate, nativeCustomerOrderTemplate,
  nativeSalesStorageTemplate, portablePriceTagTemplate, printerDpiReadonly,
} from '../../src/utils/labelTemplateContract.js';

const originals = [classicStoreroomTemplate(), nativeWarehouseProductionTemplate(),
  nativeCustomerOrderTemplate(), nativeSalesStorageTemplate(), portablePriceTagTemplate()];
const roll = { id: 'roll-classic-80x68', name: 'Classic 80 × 68 mm', widthMm: 80, heightMm: 68, gapMm: 3 };
const routes = 'warehouse_label_assignments';
const templates = 'warehouse_label_templates';
const mocks = new Map();
const mockMode = () => process.env.LABEL_SETTINGS_MOCK === '1';

async function read(sb, table, id) {
  if (mockMode()) {
    const rows = table === routes ? [...mocks.values()] : [];
    return id ? rows.find(row => row.id === id) : rows;
  }
  const query = sb.from(table).select('*');
  const { data, error } = await (id ? query.eq('id', id).maybeSingle() : query);
  if (error) throw new Error(error.message || 'Label settings unavailable');
  return data || (id ? null : []);
}

function usable(row) {
  return row && !row.deleted && !row.testOnly && row.template && !row.template.testOnly
    && !row.template.nativeRenderer && !originals.some(t => t.id === row.id);
}

export async function getTemplate(sb, id) {
  const original = originals.find(t => t.id === id);
  if (original) return { id, template: original, revision: 1 };
  const row = await read(sb, templates, id);
  if (!usable(row)) throw Object.assign(new Error('Assigned layout unavailable.'), { status: 409 });
  return row;
}

export async function listLabelLibrary(sb) {
  const custom = (await read(sb, templates)).filter(usable);
  const all = [...originals.map(template => ({ id: template.id, template, revision: 1 })), ...custom];
  const printer_id = 'default-zebra';
  return {
    printer_id, dpi: printerDpiReadonly(), rolls: [roll],
    printer: { id: printer_id, roll_id: roll.id, revision: 1 },
    templates: all.map(({id, template, revision}) => ({
      id, name: template.name, labelKind: template.labelKind, revision, face: template.face,
    })),
  };
}

export async function listRouteAssignments(sb) {
  return Object.fromEntries((await read(sb, routes)).map(row => [row.route_id || row.id, row]));
}

export async function saveRouteAssignment(sb, row) {
  const saved = { ...row, id: row.route_id };
  if (mockMode()) return mocks.set(saved.id, saved);
  const { error } = await sb.from(routes).upsert([saved]).select('id').single();
  if (error) throw new Error(error.message || 'Could not save assignment');
}

export async function readPrintRoute(sb, id, defaultId) {
  const row = await read(sb, routes, id);
  if (row?.paused) throw Object.assign(new Error('Print destination paused.'), {status: 409});
  const tmpl = await getTemplate(sb, row?.template_id || defaultId);
  return { tmpl, roll, printer_id: 'default-zebra', dpi: printerDpiReadonly() };
}
