import { templateCompatibleWithRoll } from '../../src/utils/labelTemplateContract.js';
import {
  deriveLabelPrintRoute,
  getLabelPrintJob,
  listLabelPrintJobs,
} from '../../src/utils/labelPrintJobs.js';
import {
  getTemplate,
  readPrintRoute,
  listLabelLibrary,
  listRouteAssignments,
  saveRouteAssignment,
} from './labelSettingsStore.js';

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
    const readOnly = job.id === 'retail.price.tag' || job.id === 'workshop.aluminum.catalog.print' || job.deviceLocal || job.exportOnly;
    if (job.id === 'workshop.aluminum.catalog.print') {
      templateId = null;
      status = 'No print route';
      reason = 'No separate thermal print job exists for this workshop.';
    } else if (job.id === 'retail.price.tag') {
      status = 'Separate queue';
      reason = '50 × 30 mm reference only. Retail prints through the price label queue.';
    } else if (job.deviceLocal) {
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
      id: job.id, defaultTemplateId: job.defaultTemplateId, readOnly, updatedAt: asg?.updated_at || null,
      name: job.name,
      department: job.department,
      labelKind: job.labelKind,
      printerId,
      printerName: 'Warehouse printer',
      templateId,
      templateName: job.id === 'workshop.aluminum.catalog.print' ? 'No independent label' : tmplRow?.name || (source === 'built-in' ? 'Built-in production layout' : 'Unverified'),
      templateRevision: tmplRow?.revision || 1,
      face: templateId ? tmplRow?.face || null : null,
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
  if (!Array.isArray(changes) || changes.length !== 1) throw Object.assign(new Error('Save one assignment at a time.'), {status: 400});
  const applied = [];
  for (const change of changes || []) {
    const job = getLabelPrintJob(change.route_id);
    if (!job) {
      const err = new Error('Unknown print job. Register it with defineLabelPrintJob.');
      err.status = 400;
      throw err;
    }
    const existing = (await getAssignmentMap(sb))[job.id];
    if ((existing?.updated_at || null) !== (change.expected_updated_at || null)) {
      throw Object.assign(new Error('Assignment changed. Reload before saving.'), {status: 409});
    }
    if (job.deviceLocal || job.exportOnly || job.discoveryMock || ['retail.price.tag', 'workshop.aluminum.catalog.print'].includes(job.id)) {
      throw Object.assign(new Error('This route does not support assignments.'), {status: 409});
    }
    if (change.template_id && dangling(change.template_id, lib)) {
      const err = new Error('Cannot assign a template that is not in the library.');
      err.status = 400;
      throw err;
    }
    if (change.template_id) {
      const selected = await getTemplate(sb, change.template_id);
      assertTemplateKind(selected.template, job);
      if (!templateCompatibleWithRoll(selected.template, lib.rolls[0]).ok) {
        throw Object.assign(new Error('This template does not fit the loaded roll.'), { status: 409 });
      }
    }
    const row = {
      route_id: job.id,
      printer_id: lib.printer_id,
      template_id: change.template_id || null,
      paused: existing?.paused === true,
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
  const { tmpl, roll, dpi, printer_id } = await readPrintRoute(sb, id, job.defaultTemplateId);
  assertTemplateKind(tmpl.template, job);
  const compatible = templateCompatibleWithRoll(tmpl.template, roll);
  if (!compatible.ok) throw Object.assign(new Error(compatible.reason), { status: 409, code: 'label-incompatible' });
  return {
    routeId: id, job, printer_id, roll,
    layout: { template: tmpl.template, template_id: tmpl.id, template_revision: tmpl.revision,
      roll, dpi, printer_id, original: tmpl.id === job.defaultTemplateId },
  };
}
