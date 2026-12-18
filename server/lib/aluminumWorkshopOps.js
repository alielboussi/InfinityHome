import { getFirestore } from './firestoreDb.js';
import { newUuid } from './uuid.js';
import { sectionTotalM2 } from '../../src/utils/aluminumMeasurementCalc.js';
import { fetchCatalogForMobile } from './warehouseCatalogMobile.js';
import { WAREHOUSE_FACTORY_LOCATION_ID } from '../../src/constants/warehouseShowroomLocations.js';
import {
  aluminumCatalogImageUrl,
  aluminumCatalogSourceKind,
  aluminumCatalogUom,
  isAluminumCatalogSelected,
  qtyForAluminumAssembly,
} from '../../src/utils/aluminumCatalogView.js';
import { allocateAluminumJobDocumentNumber } from './aluminumJobCompletionNumber.js';
import { getLoginAccessRecord } from './loginAccess.js';

const SESSIONS = 'aluminum_measurement_sessions';
const COMPLETIONS = 'aluminum_job_completions';
const PRICE_KEYS = new Set([
  'price', 'cost', 'cost_price', 'sell_price', 'selling_price', 'purchase_price',
  'unit_price', 'wholesale_price', 'margin', 'vat',
]);

function stripPrices(row) {
  if (!row || typeof row !== 'object') return row;
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (PRICE_KEYS.has(String(k).toLowerCase())) continue;
    if (k === 'metadata' && v && typeof v === 'object') {
      const meta = { ...v };
      PRICE_KEYS.forEach((pk) => { delete meta[pk]; });
      out.metadata = meta;
      continue;
    }
    out[k] = v;
  }
  return out;
}

function qtyFromAssembly(row) {
  const n = Number(row?.warehouse_qty ?? row?.qty_on_hand ?? row?.quantity ?? row?.packet_count ?? 0);
  return Number.isFinite(n) ? n : 0;
}

export async function listAluminumWarehouseStock(sb) {
  const catalog = await fetchCatalogForMobile(sb, { packetLoad: 'linked', includeColors: false });
  const assemblies = catalog.assemblies || catalog.products || [];
  const selected = assemblies.filter((row) => isAluminumCatalogSelected(row));
  const inventory = catalog.assemblyInventory || catalog.inventory || [];
  const locations = catalog.locations || [];
  const items = selected.map((row) => {
    const clean = stripPrices(row);
    const qty = qtyForAluminumAssembly(clean, inventory, locations);
    const fallback = qtyFromAssembly(clean);
    return {
      id: clean.id,
      name: clean.name || clean.turkish_name || '—',
      sku: clean.family_sku || clean.sku || '',
      image_url: aluminumCatalogImageUrl(clean),
      qty: qty > 0 ? qty : fallback,
      uom: aluminumCatalogUom(clean),
      source_kind: aluminumCatalogSourceKind(clean),
      location_id: WAREHOUSE_FACTORY_LOCATION_ID,
    };
  }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return { items, location_id: WAREHOUSE_FACTORY_LOCATION_ID };
}

function sanitizeMeasurementImages(images) {
  return (images || []).map((img) => {
    const url = String(img?.url || img?.originalImageReference || '').trim();
    const isRemote = /^https?:\/\//i.test(url);
    return {
      id: img?.id || img?.image_id,
      url: isRemote ? url : '',
      originalImageReference: isRemote ? url : '',
      annotations: Array.isArray(img?.annotations) ? img.annotations : [],
      quantity: Math.max(1, Number(img?.quantity) || 1),
    };
  }).filter((img) => img.url);
}

export async function uploadAluminumMeasurementPhoto(user, body) {
  const db = getFirestore();
  if (!db) throw new Error('Firebase admin not configured');
  const sessionId = String(body.id || body.session_id || body.sessionId || '').trim();
  if (!sessionId) throw new Error('session_id required');
  const imageBase64 = String(body.image_base64 || body.imageBase64 || '').trim();
  if (!imageBase64) throw new Error('Photo is required.');
  if (imageBase64.length > 3_200_000) {
    throw new Error('Photo is too large. Retake closer to the opening.');
  }
  const ref = db.collection(SESSIONS).doc(sessionId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Measurement session not found.');
  if (snap.data()?.status === 'submitted') throw new Error('Measurement session already submitted.');

  const { jpegBufferFromCatalogDirectUpload } = await import('./catalogDirectPhotoUpload.js');
  const { firebaseStoragePublicUrl, uploadBufferToFirebaseStorage } = await import('./firebaseStorage.js');
  const jpeg = await jpegBufferFromCatalogDirectUpload(imageBase64);
  const imageId = newUuid();
  const objectPath = `aluminum-measurements/${sessionId}/${imageId}.jpg`;
  await uploadBufferToFirebaseStorage({
    bucketFolder: 'productimages',
    objectPath,
    buffer: jpeg,
    contentType: 'image/jpeg',
    cacheControl: '86400',
  });
  const publicUrl = firebaseStoragePublicUrl('productimages', objectPath);
  if (!publicUrl) throw new Error('Failed to resolve public image URL.');
  return { image_id: imageId, image_url: publicUrl, session_id: sessionId };
}

function recalcSession(session) {
  const sections = Array.isArray(session.sections) ? session.sections : [];
  const computed = sections.map((sec) => {
    const row = sectionTotalM2({
      width: sec.width,
      widthUnit: sec.width_unit || sec.widthUnit,
      height: sec.height,
      heightUnit: sec.height_unit || sec.heightUnit,
      quantity: sec.quantity,
      deductionAreaM2: sec.deduction_area_m2 || sec.deductionAreaM2 || 0,
    });
    return {
      ...sec,
      shape: 'RECTANGLE',
      gross_area_m2: row.grossAreaM2,
      deduction_area_m2: row.deductionAreaM2,
      net_area_m2: row.netAreaM2,
      section_total_m2: row.sectionTotalM2,
      quantity: row.quantity,
    };
  });
  return {
    ...session,
    sections: computed,
    total_area_m2: computed.reduce((sum, s) => sum + Number(s.section_total_m2 || 0), 0),
  };
}

export async function upsertAluminumMeasurementSession(user, body) {
  const db = getFirestore();
  if (!db) throw new Error('Firebase admin not configured');
  const id = String(body.id || body.session_id || '').trim() || newUuid();
  const ref = db.collection(SESSIONS).doc(id);
  const existing = await ref.get();
  if (existing.exists && existing.data()?.status === 'submitted') {
    throw new Error('Measurement session already submitted.');
  }
  const record = await getLoginAccessRecord(user?.id).catch(() => null);
  const alias = record?.mobile_display_name || record?.display_name || user?.full_name || user?.email || '';
  const draft = recalcSession({
    id,
    title: String(body.title || body.project_reference || body.projectReference || '').trim() || 'Measurements',
    project_reference: String(body.project_reference || body.projectReference || body.title || '').trim(),
    notes: String(body.notes != null ? body.notes : (existing.exists ? existing.data()?.notes : '') || '').slice(0, 8000),
    quote_id: String(body.quote_id || body.quoteId || '').trim(),
    order_reference: String(body.order_reference || '').trim(),
    images: sanitizeMeasurementImages(Array.isArray(body.images) ? body.images : []),
    sections: Array.isArray(body.sections) ? body.sections : [],
    workshop: String(body.workshop || (existing.exists ? existing.data()?.workshop : '') || 'aluminum').toLowerCase() === 'carpentry'
      ? 'carpentry'
      : 'aluminum',
    status: 'draft',
    created_by_user_id: user?.id || user?.uid || null,
    created_by_alias: alias,
    created_at: existing.exists ? existing.data()?.created_at : new Date().toISOString(),
    updated_at: new Date().toISOString(),
  });
  await ref.set(draft, { merge: true });
  return { session: draft };
}

export async function submitAluminumMeasurementSession(user, body) {
  const db = getFirestore();
  if (!db) throw new Error('Firebase admin not configured');
  const id = String(body.id || body.session_id || '').trim();
  if (!id) throw new Error('session_id required');
  const ref = db.collection(SESSIONS).doc(id);
  const snap = await ref.get();
  if (!snap.exists) throw new Error('Measurement session not found.');
  const current = snap.data() || {};
  if (current.status === 'submitted') {
    return { session: current, already_submitted: true };
  }
  const merged = recalcSession({
    ...current,
    notes: body.notes != null ? String(body.notes).slice(0, 8000) : current.notes,
    images: Array.isArray(body.images) ? sanitizeMeasurementImages(body.images) : current.images,
    sections: Array.isArray(body.sections) ? body.sections : current.sections,
  });
  if (!merged.sections.length) throw new Error('Add at least one measured section.');
  if (!(merged.images || []).length) throw new Error('Add at least one photograph.');
  const submitted = {
    ...merged,
    status: 'submitted',
    submitted_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
  await ref.set(submitted, { merge: true });
  return { session: submitted };
}

export async function listAluminumMeasurementSessions({ submittedOnly = true, limit = 100 } = {}) {
  const db = getFirestore();
  if (!db) throw new Error('Firebase admin not configured');
  let query = db.collection(SESSIONS);
  if (submittedOnly) query = query.where('status', '==', 'submitted');
  const snap = await query.limit(Math.min(300, Math.max(1, Number(limit) || 100))).get();
  const rows = [];
  snap.forEach((doc) => rows.push({ id: doc.id, ...doc.data() }));
  rows.sort((a, b) => String(b.submitted_at || b.created_at || '').localeCompare(String(a.submitted_at || a.created_at || '')));
  return { sessions: rows };
}

export async function getAluminumMeasurementSession(id) {
  const db = getFirestore();
  if (!db) throw new Error('Firebase admin not configured');
  const snap = await db.collection(SESSIONS).doc(String(id || '').trim()).get();
  if (!snap.exists) throw new Error('Measurement session not found.');
  return { session: { id: snap.id, ...snap.data() } };
}

export async function completeAluminumQuoteWithAck(sb, {
  quoteId,
  user,
  customerFullName,
  customerPhone,
  signaturePngBase64,
  producedBy = '',
} = {}) {
  const qid = String(quoteId || '').trim();
  if (!qid) throw new Error('quote_id required');
  const name = String(customerFullName || '').trim();
  const phone = String(customerPhone || '').trim();
  const sig = String(signaturePngBase64 || '').trim();
  if (!name) throw new Error('Customer full name is required.');
  if (!phone) throw new Error('Customer phone number is required.');
  if (!sig || sig.length < 80) throw new Error('Customer signature is required.');

  const db = getFirestore();
  if (!db) throw new Error('Firebase admin not configured');
  const existingSnap = await db.collection(COMPLETIONS).where('quote_id', '==', qid).limit(1).get();
  let walm = '';
  let already = false;
  if (!existingSnap.empty) {
    already = true;
    walm = String(existingSnap.docs[0].data()?.walm_number || '');
  }

  const { completeQuoteProductionOrder } = await import('./quoteProductionRouting.js');
  const result = await completeQuoteProductionOrder(sb, {
    quoteId: qid,
    userId: user?.id || user?.uid,
    producedBy,
    destination: 'delivery',
  });

  if (!walm) {
    walm = await allocateAluminumJobDocumentNumber();
  }

  const { data: quoteRow } = await sb.from('quotations').select('id, quote_number').eq('id', qid).maybeSingle();
  const { data: routingRow } = await sb.from('quote_production_routing').select('metadata, route').eq('quote_id', qid).maybeSingle();
  const lines = Array.isArray(routingRow?.metadata?.lines) ? routingRow.metadata.lines : [];
  const pdfBase64 = await buildAluminumCompletionPdfBase64({
    walm,
    quoteNumber: quoteRow?.quote_number || '',
    customerName: name,
    customerPhone: phone,
    generatedBy: producedBy,
    lines,
    signaturePngBase64: sig,
    completedAt: result.completed_at || new Date().toISOString(),
  });

  const completion = {
    quote_id: qid,
    walm_number: walm,
    customer_full_name: name,
    customer_phone: phone,
    signature_png_base64: sig.slice(0, 900000),
    generated_by_alias: producedBy,
    generated_by_user_id: user?.id || user?.uid || null,
    pdf_base64: pdfBase64,
    created_at: new Date().toISOString(),
    already_completed: already || result.already_completed === true,
  };
  await db.collection(COMPLETIONS).doc(walm).set(completion, { merge: true });

  try {
    const { deliverFactoryOrderGroupMessage } = await import('../../api/notify.js');
    await deliverFactoryOrderGroupMessage({
      message: `INFINITY HOME\nAluminum production order\nDocument: ${walm}\nQuote: ${quoteRow?.quote_number || qid}\nCustomer: ${name}`,
      pdfBase64,
      pdfFilename: `${walm}.pdf`,
      route: 'aluminum',
      quote_id: qid,
      targetKinds: ['productionAluminum'],
      skipIllustration: true,
    });
  } catch (waErr) {
    console.warn('[aluminum-complete] WhatsApp PDF failed:', waErr?.message || waErr);
  }

  return {
    ...result,
    walm_number: walm,
    pdf_filename: `${walm}.pdf`,
  };
}

async function buildAluminumCompletionPdfBase64({
  walm,
  quoteNumber,
  customerName,
  customerPhone,
  generatedBy,
  lines,
  signaturePngBase64,
  completedAt,
}) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF('p', 'mm', 'a4');
  let y = 18;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('ALUMINUM JOB COMPLETION', 105, y, { align: 'center' });
  y += 10;
  doc.setFontSize(11);
  doc.setFont('helvetica', 'normal');
  doc.text('From: Aluminum Department', 20, y);
  y += 6;
  doc.text(`To: ${customerName}`, 20, y);
  y += 10;
  doc.text(`Document Reference: ${walm}`, 20, y);
  y += 6;
  doc.text(`Order Reference: ${quoteNumber || '—'}`, 20, y);
  y += 6;
  doc.text(`Completion Date: ${String(completedAt || '').slice(0, 10)}`, 20, y);
  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.text('CUSTOMER INFORMATION', 20, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.text(`Customer Name: ${customerName}`, 20, y);
  y += 6;
  doc.text(`Phone Number: ${customerPhone}`, 20, y);
  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.text('DEPARTMENT INFORMATION', 20, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.text('Department: Aluminum Department', 20, y);
  y += 6;
  doc.text(`Generated By: ${generatedBy || '—'}`, 20, y);
  y += 10;
  doc.setFont('helvetica', 'bold');
  doc.text('COMPLETED WORK', 20, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  const items = (lines || []).slice(0, 20);
  if (!items.length) {
    doc.text('See original aluminum order.', 20, y);
    y += 6;
  }
  items.forEach((line, idx) => {
    const nm = String(line.name || line.product_name || 'Item').trim();
    const qty = Math.max(1, Math.floor(Number(line.quantity || line.qty) || 1));
    doc.text(`${idx + 1}. ${nm}    Quantity: ${qty}`, 20, y);
    y += 6;
    if (y > 250) {
      doc.addPage();
      y = 20;
    }
  });
  y += 6;
  doc.setFont('helvetica', 'bold');
  doc.text('CUSTOMER ACKNOWLEDGMENT', 20, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.text('I acknowledge that the work described above has been completed.', 20, y);
  y += 8;
  doc.text(`Customer Name: ${customerName}`, 20, y);
  y += 8;
  const raw = String(signaturePngBase64 || '');
  const dataUri = raw.startsWith('data:') ? raw : `data:image/png;base64,${raw}`;
  try {
    doc.addImage(dataUri, 'PNG', 20, y, 70, 28);
    y += 32;
  } catch {
    doc.text('[Signature on file]', 20, y);
    y += 8;
  }
  doc.text(`Date: ${String(completedAt || '').slice(0, 10)}`, 20, y);
  const b64 = doc.output('datauristring').split(',')[1] || '';
  return b64;
}
