import { CLASSIC_TEMPLATE_ID, templateCompatibleWithRoll } from '../../src/utils/labelTemplateContract.js';
import {
  deriveLabelPrintRoute,
  getLabelPrintJob,
  listLabelPrintJobs,
} from '../../src/utils/labelPrintJobs.js';
import {
  getTemplate,
  listLabelLibrary,
  listRouteAssignments,
  saveRouteAssignment,
} from './labelSettingsStore.js';

const ASSIGNMENTS = 'warehouse_label_assignments';
const HISTORY = 'warehouse_label_assignment_history';

function siteScope() {
  return 'site:default';
}

export async function getAssignmentMap(sb) {
  return listRouteAssignments(sb);
}

function dangling(templateId, lib) {
  if (!templateId) return false;
  return !(lib.templates || []).some((t) => t.id === templateId);
}

export async function listPrintDestinations(sb, { includeDiscoveryMock = false } = {}) {
  const lib = await listLabelLibrary(sb);
  const assignments = await getAssignmentMap(sb);
  const jobs = listLabelPrintJobs({ includeDiscoveryMock });
  const rows = [];
  for (const job of jobs) {
    const asg = assignments[job.id] || null;
    let source = 'built-in';
    const activeId = lib.printer?.assignments?.[job.labelKind];
    let templateId = activeId || job.defaultTemplateId || null;
    let paused = job.pausedByDefault;
    let printerId = lib.printer_id;
    if (asg?.template_id) {
      templateId = asg.template_id;
      source = 'assigned';
      paused = asg.paused === true;
      if (asg.printer_id) printerId = asg.printer_id;
    } else if (templateId) {
      source = 'inherited';
    } else {
      source = 'built-in';
      templateId = null;
    }
    if (asg?.paused === true) paused = true;
    const tmplRow = (lib.templates || []).find((t) => t.id === templateId) || null;
    const roll = (lib.rolls || []).find((r) => r.id === lib.printer?.roll_id) || null;
    let status = 'Active';
    let reason = '';
    if (job.deviceLocal) {
      status = 'Device controlled';
      reason = 'This destination prints from the device, not this page.';
    } else if (job.exportOnly) {
      status = 'Export only';
    } else if (paused) {
      status = 'Paused';
    } else if (job.discoveryMock && !asg?.template_id) {
      status = 'New · Needs assignment';
      reason = 'Hold printing until a template is assigned.';
    } else if (templateId && (!tmplRow || !roll || !tmplRow.face)) {
      status = 'Needs attention';
      reason = 'The template or loaded roll is unavailable. Review this assignment.';
    } else if (!tmplRow && source === 'built-in') {
      status = 'Active';
      reason = 'Using the built-in layout until a template is assigned.';
    } else if (tmplRow && roll && tmplRow.face) {
      const compat = templateCompatibleWithRoll({
        format: 'infinityhome.label',
        schemaVersion: job.labelKind === 'storeroom' && Number(tmplRow.face.widthMm) !== 50 ? 1 : 2,
        name: tmplRow.name,
        labelKind: job.labelKind || 'storeroom',
        face: tmplRow.face,
        recommendedGapMm: tmplRow.recommendedGapMm ?? 3,
        safeInsetMm: 2,
        elements: [{ id: 'x', type: 'rect', box: { xMm: 1, yMm: 1, widthMm: 8, heightMm: 8 } }],
      }, roll);
      if (!compat.ok) {
        status = 'Needs attention';
        reason = 'This layout does not match the loaded label size.';
      }
    }
    rows.push({
      id: job.id,
      name: job.name,
      department: job.department,
      labelKind: job.labelKind,
      printerId,
      printerName: printerId === 'default-zebra' ? 'Warehouse printer' : printerId,
      templateId,
      templateName: tmplRow?.name || (source === 'built-in' ? 'Built-in production layout' : 'Unverified'),
      templateRevision: tmplRow?.revision || 1,
      face: tmplRow?.face || null,
      roll: roll ? { id: roll.id, name: roll.name, widthMm: roll.widthMm, heightMm: roll.heightMm, gapMm: roll.gapMm } : null,
      source,
      inheritedFrom: source === 'inherited' ? (activeId ? 'printer' : 'job default') : (source === 'built-in' ? 'system Classic' : null),
      status,
      reason,
      paused,
      deviceLocal: job.deviceLocal === true,
      exportOnly: job.exportOnly === true,
      sharedEndpoint: job.sharedEndpoint,
      bindings: job.bindings,
    });
  }
  return {
    dpi: lib.dpi,
    printer: lib.printer,
    printer_id: lib.printer_id,
    rolls: lib.rolls,
    templates: lib.templates,
    destinations: rows,
    revision: lib.printer?.revision || 1,
  };
}

function assertTemplateKind(template, job) {
  if (!template || template.labelKind !== job.labelKind) {
    throw Object.assign(new Error('Select a ' + job.labelKind + ' layout for this print job.'), {
      status: 409, code: 'label-incompatible',
    });
  }
}

export async function saveAssignments(sb, { changes, expectedRevision, actor }) {
  const lib = await listLabelLibrary(sb);
  if (expectedRevision != null && Number(lib.printer?.revision) !== Number(expectedRevision)) {
    const err = new Error('Assignments were updated by someone else. Reload and try again.');
    err.status = 409;
    throw err;
  }
  const applied = [];
  for (const change of changes || []) {
    const job = getLabelPrintJob(change.route_id);
    if (!job) {
      const err = new Error('Unknown print job. Register it with defineLabelPrintJob.');
      err.status = 400;
      throw err;
    }
    if (change.template_id && dangling(change.template_id, lib)) {
      const err = new Error('Cannot assign a template that is not in the library.');
      err.status = 400;
      throw err;
    }
    if (change.template_id) {
      const selected = await getTemplate(sb, change.template_id);
      assertTemplateKind(selected.template, job);
    }
    const row = {
      route_id: job.id,
      printer_id: String(change.printer_id || lib.printer_id),
      template_id: change.template_id || null,
      paused: change.paused === true,
      updated_at: new Date().toISOString(),
      updated_by: String(actor || ''),
    };
    await saveRouteAssignment(sb, row);
    applied.push(row);
  }
  return { ok: true, applied, revision: Number(lib.printer?.revision || 1) };
}

export async function resolveRouteLayout(sb, { routeId, source, labelKind, handler }) {
  const id = routeId || deriveLabelPrintRoute({ source, labelKind, handler });
  if (!id) {
    const err = new Error('Ambiguous print destination. Send route_id or a trusted client_source.');
    err.status = 409;
    err.code = 'label-route-ambiguous';
    throw err;
  }
  const job = getLabelPrintJob(id);
  if (!job) {
    const err = new Error(`Unregistered print destination "${id}". Add defineLabelPrintJob.`);
    err.status = 400;
    err.code = 'label-route-unregistered';
    throw err;
  }
  const catalog = await listPrintDestinations(sb);
  const dest = catalog.destinations.find((d) => d.id === id);
  if (dest?.status === 'New · Needs assignment' || dest?.paused) {
    const err = new Error(dest.reason || 'This print job is not assigned.');
    err.status = 409;
    err.code = 'label-unassigned';
    throw err;
  }
  if (dest?.status === 'Needs attention') {
    const err = new Error(dest.reason || 'Label size does not match this layout.');
    err.status = 409;
    err.code = 'label-incompatible';
    throw err;
  }
  if (!dest?.templateId) {
    throw Object.assign(new Error('This print job needs a layout.'), { status: 409, code: 'label-unassigned' });
  }
  const tmpl = await getTemplate(sb, dest.templateId);
  assertTemplateKind(tmpl.template, job);
  const compat = templateCompatibleWithRoll(tmpl.template, dest.roll);
  if (!compat.ok) {
    throw Object.assign(new Error(compat.reason), { status: 409, code: 'label-incompatible' });
  }
  const layout = {
    dpi: catalog.dpi,
    printer_revision: catalog.revision,
    printer_id: dest.printerId,
    template: tmpl.template,
    template_id: tmpl.id,
    template_revision: tmpl.revision,
    source: dest.source,
    roll: dest.roll,
  };
  return {
    routeId: id,
    job,
    destination: dest,
    layout,
    printer_id: dest?.printerId,
    roll: dest?.roll || layout?.roll,
  };
}

export async function renderAssignedLabel(sb, {
  routeId,
  source,
  handler,
  labelKind,
  input,
}) {
  const resolved = await resolveRouteLayout(sb, { routeId, source, handler, labelKind });
  if (!resolved.layout?.template) return { resolved, rendered: null, builtin: true };
  const { renderResolvedLabel } = await import('./labelTemplateRender.js');
  const rendered = await renderResolvedLabel({
    template: resolved.layout.template,
    roll: resolved.layout.roll || resolved.roll,
    input,
  });
  if (!String(rendered?.zpl || '').trim()) {
    const empty = new Error('Assigned template produced empty ZPL. Refusing generic substitute.');
    empty.code = 'label-assigned-zpl-missing';
    empty.status = 500;
    throw empty;
  }
  return { resolved, rendered, builtin: false };
}

export async function dispatchLabelSettingsTestPrint(sb, body = {}) {
  const {
    classicStoreroomTemplate,
    validateLabelTemplate,
    validateRollProfile,
  } = await import('../../src/utils/labelTemplateContract.js');
  const { renderResolvedLabel } = await import('./labelTemplateRender.js');
  const { isZebraWeblinkPrintConfigured, sendZplToZebraPrinter } = await import('./zebraSendFileToPrinter.js');
  const store = await import('./labelSettingsStore.js');

  const templateId = String(body.template_id || '').trim();
  if (!templateId) {
    const err = new Error('Choose a template before printing a test label.');
    err.status = 400;
    throw err;
  }

  await store.ensureLabelDefaults(sb);
  let template;
  try {
    const row = await store.getTemplate(sb, templateId);
    template = validateLabelTemplate(row.template);
  } catch (err) {
    if (templateId === CLASSIC_TEMPLATE_ID) template = classicStoreroomTemplate();
    else throw err;
  }

  const lib = await store.listLabelLibrary(sb);
  const rollId = String(body.roll_id || '').trim();
  const rollRow = (lib.rolls || []).find((r) => r.id === rollId);
  if (!rollRow) {
    const err = new Error('Choose a label size before printing a test label.');
    err.status = 400;
    throw err;
  }
  const roll = validateRollProfile({
    name: rollRow.name,
    widthMm: rollRow.widthMm,
    heightMm: rollRow.heightMm,
    gapMm: rollRow.gapMm,
  });

  const compat = templateCompatibleWithRoll(template, roll);
  if (!compat.ok) {
    throw Object.assign(new Error(compat.reason), { status: 409, code: 'label-incompatible' });
  }
  const isMock = String(process.env.LABEL_PRINT_MOCK || '').trim() === '1';
  if (!isMock && rollRow.id !== lib.printer?.roll_id) {
    throw Object.assign(new Error('Select the currently loaded roll to print a test label. Other sizes can still be previewed.'), {
      status: 409, code: 'label-roll-not-loaded',
    });
  }

  const sample = body.sample || {
    sku: '0000000000001037',
    product_name: 'Gate hinge pin',
    variation_name: '250 mm',
    room_name: 'Storeroom 1',
    defaultUom: 'pcs',
    printed_at: body.printed_at || new Date().toISOString(),
    skip_qr: body.skip_qr === true,
  };
  const rendered = await renderResolvedLabel({
    template,
    roll,
    input: { ...sample, copies: 1 },
  });
  const zpl = String(rendered?.zpl || '').trim();
  if (!zpl) {
    const empty = new Error('Test print produced empty ZPL. The draft was not activated.');
    empty.status = 500;
    empty.code = 'label-test-zpl-missing';
    throw empty;
  }

  let channel = '';
  if (isMock) {
    channel = 'mock-printer';
  } else if (isZebraWeblinkPrintConfigured()) {
    await sendZplToZebraPrinter({ zpl });
    channel = 'zebra-weblink';
  } else {
    const err = new Error('Test print requires a mock printer locally or a configured Zebra Weblink printer. The draft was not activated.');
    err.status = 503;
    throw err;
  }

  return {
    status: 'sent',
    channel,
    job_id: channel,
    copies: 1,
    decoded_sku: rendered.decoded_sku || sample.sku || '',
    template_id: templateId,
    roll_id: rollRow.id,
    activated: false,
    mock: channel === 'mock-printer',
  };
}

export { ASSIGNMENTS, HISTORY, siteScope };
