import { buildWarehouseStorageSaleLabelZpl } from './zebraWarehouseStorageSaleLabelZpl.js';
import {
  isZebraWeblinkPrintConfigured,
  sendZplToZebraPrinter,
} from './zebraSendFileToPrinter.js';

export async function printWarehouseStorageSaleLabel(db, {
  name,
  sku,
  customerName,
  customerPhone,
  qty = 1,
  saleDate,
  receiptNumber,
  setName,
  printedBy,
}) {
  const labelName = String(name || '').trim();
  const labelSku = String(sku || '').trim();
  const custName = String(customerName || '').trim() || '—';
  const custPhone = String(customerPhone || '').trim() || '—';
  const parentSetName = String(setName || '').trim();
  const copies = Math.max(1, Math.floor(Number(qty) || 1));
  if (!labelName || !labelSku) throw new Error('Product name and SKU are required for label.');

  try {
    const routing = await import('./labelPrintRouting.js');
    const assigned = await routing.renderAssignedLabel(db, {
      routeId: 'sales.storage',
      handler: 'orders-storage-label-test',
      source: 'warehouse_storage_send',
      input: { sku: labelSku, product_name: labelName, copies, skip_qr: true },
    });
    if (assigned?.rendered && String(process.env.LABEL_PRINT_MOCK || '').trim() === '1') {
      return { channel: 'mock-printer', copies, decoded_sku: assigned.rendered.decoded_sku, assigned: true };
    }
    if (assigned?.rendered && isZebraWeblinkPrintConfigured()) {
      await sendZplToZebraPrinter({ zpl: assigned.rendered.zpl });
      return { channel: 'zebra-weblink', copies, assigned: true };
    }
    if (assigned?.rendered && String(process.env.WAREHOUSE_LABEL_CLOUD_ONLY || 'true').trim().toLowerCase() === 'false') {
      const queued = await db.from('label_print_jobs').insert([{
        payload: {
          job_type: 'warehouse_storage_sale',
          source: 'warehouse_storage_send',
          assigned_template_id: assigned.resolved?.layout?.template_id || null,
          items: [{ name: labelName, sku: labelSku, qty: copies, zpl: assigned.rendered.zpl }],
        },
      }]).select('id').single();
      if (queued.error) throw queued.error;
      return { channel: 'label-worker', copies, assigned: true, id: queued.data?.id };
    }
  } catch (err) {
    if (err?.code === 'label-route-unregistered') throw err;
  }

  const zpl = buildWarehouseStorageSaleLabelZpl({
    name: labelName,
    sku: labelSku,
    customerName: custName,
    customerPhone: custPhone,
    copies,
    saleDate: saleDate || new Date(),
    receiptNumber: String(receiptNumber || '').trim(),
    setName: parentSetName,
  });

  if (isZebraWeblinkPrintConfigured()) {
    await sendZplToZebraPrinter({ zpl });
    return { channel: 'zebra-weblink', copies };
  }

  const preferCloudOnly = String(process.env.WAREHOUSE_LABEL_CLOUD_ONLY || 'true').trim().toLowerCase() !== 'false';
  if (preferCloudOnly) {
    throw new Error('Zebra printer is not configured on the server.');
  }

  const payload = {
    job_type: 'warehouse_storage_sale',
    source: 'warehouse_storage_send',
    printed_by: String(printedBy || '').trim() || 'Warehouse Storage',
    items: [{
      name: labelName,
      sku: labelSku,
      qty: copies,
      zpl,
      customer_name: custName,
      customer_phone: custPhone,
    }],
  };

  const { data, error } = await db
    .from('label_print_jobs')
    .insert([{ payload }])
    .select('id')
    .single();
  if (error) throw new Error(error.message || 'Label queue failed.');
  return { channel: 'label_print_jobs', job_id: data?.id, copies };
}
