/**
 * Canonical print destinations. defineLabelPrintJob is the only registration
 * helper; the settings API lists these dynamically. Do not register from UI
 * strings or observed traffic.
 */

const JOBS = [];
const BY_ID = new Map();

export function defineLabelPrintJob(def) {
  const id = String(def?.id || '').trim();
  if (!id) throw new Error('label print job requires id');
  if (BY_ID.has(id)) throw new Error(`duplicate label print job id: ${id}`);
  const job = Object.freeze({
    id,
    name: String(def.name || id),
    department: String(def.department || 'Warehouse'),
    labelKind: String(def.labelKind || 'storeroom'),
    scope: String(def.scope || 'site'),
    capabilities: Object.freeze([...(def.capabilities || ['zpl'])]),
    bindings: Object.freeze([...(def.bindings || [])]),
    handler: String(def.handler || ''),
    defaultTemplateId: def.defaultTemplateId || null,
    pausedByDefault: def.pausedByDefault === true,
    deviceLocal: def.deviceLocal === true,
    exportOnly: def.exportOnly === true,
    sharedEndpoint: def.sharedEndpoint || null,
    notes: String(def.notes || ''),
    discoveryMock: def.discoveryMock === true,
  });
  JOBS.push(job);
  BY_ID.set(id, job);
  return job;
}

const STOREROOM_BINDINGS = [
  'company.name', 'room.name', 'product.name', 'product.variant', 'product.size',
  'product.uom', 'product.packaging', 'product.sku', 'product.photoQr', 'print.timestamp',
];
const PRODUCTION_BINDINGS = [
  ...STOREROOM_BINDINGS, 'product.color', 'product.catalogNumber', 'product.dimensions',
];
const CUSTOMER_BINDINGS = [
  'product.name', 'product.sku', 'order.quoteNumber', 'customer.name', 'customer.phone', 'print.timestamp',
];
const STORAGE_BINDINGS = [
  'product.name', 'product.sku', 'customer.name', 'customer.phone', 'sale.receipt', 'sale.set', 'print.timestamp',
];
const PRODUCTION_TEMPLATE = 'builtin-warehouse-production-80x68';
const CUSTOMER_TEMPLATE = 'builtin-customer-order-80x68';
const STORAGE_TEMPLATE = 'builtin-sales-storage-80x68';

defineLabelPrintJob({
  id: 'storeroom.material.print',
  name: 'Storeroom · Material label',
  department: 'Storeroom',
  labelKind: 'storeroom',
  handler: 'storeroom-label-print',
  defaultTemplateId: 'storeroom-classic-80x68',
  bindings: STOREROOM_BINDINGS,
  notes: 'Portal storeroom Print dialog, single and batch.',
});

defineLabelPrintJob({
  id: 'warehouse.catalog.print',
  name: 'Warehouse catalog · Product label',
  department: 'Warehouse',
  labelKind: 'warehouse_production',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
  notes: 'Original warehouse production 80×68 ZPL. Shared production-label-print when floor cannot be verified.',
});

defineLabelPrintJob({
  id: 'warehouse.catalog.bulk',
  name: 'Warehouse catalog · Bulk labels',
  department: 'Warehouse',
  labelKind: 'warehouse_production',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
});

defineLabelPrintJob({
  id: 'warehouse.farm.catalog.print',
  name: 'Farm warehouse · Catalog label',
  department: 'Farm warehouse',
  labelKind: 'warehouse_production',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
});

defineLabelPrintJob({
  id: 'warehouse.kitwe.catalog.print',
  name: 'Kitwe · Catalog label',
  department: 'Kitwe',
  labelKind: 'warehouse_production',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
});

defineLabelPrintJob({
  id: 'workshop.carpentry.catalog.print',
  name: 'Carpentry · Catalog / new product',
  department: 'Carpentry',
  labelKind: 'warehouse_production',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
});

defineLabelPrintJob({
  id: 'workshop.upholstery.catalog.print',
  name: 'Upholstery · Catalog / new product',
  department: 'Upholstery',
  labelKind: 'warehouse_production',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
});

defineLabelPrintJob({
  id: 'production.packet.create',
  name: 'Production · New packet',
  department: 'Production',
  labelKind: 'warehouse_production',
  handler: 'production-packet-create',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
});

defineLabelPrintJob({
  id: 'production.stock.increase',
  name: 'Production · Stock increase',
  department: 'Production',
  labelKind: 'warehouse_production',
  handler: 'production-stock-increase',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
});

defineLabelPrintJob({
  id: 'orders.customer.completion',
  name: 'Orders · Customer completion label',
  department: 'Orders',
  labelKind: 'customer_order',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: CUSTOMER_TEMPLATE,
  bindings: CUSTOMER_BINDINGS,
});

defineLabelPrintJob({
  id: 'returns.customer.pickup',
  name: 'Returns · Customer pickup label',
  department: 'Returns',
  labelKind: 'customer_order',
  handler: 'return-order-customer-label-print',
  defaultTemplateId: CUSTOMER_TEMPLATE,
  bindings: CUSTOMER_BINDINGS,
});

defineLabelPrintJob({
  id: 'sales.storage',
  name: 'Sales storage · Sold item label',
  department: 'Sales storage',
  labelKind: 'storage_sale',
  handler: 'orders-storage-label-test',
  defaultTemplateId: STORAGE_TEMPLATE,
  bindings: STORAGE_BINDINGS,
});

defineLabelPrintJob({
  id: 'retail.price.tag',
  name: 'Retail · Price tag',
  department: 'Retail',
  labelKind: 'price_tag',
  handler: 'price-label-queue',
  exportOnly: false,
  defaultTemplateId: 'retail-price-tag-50x30',
  bindings: ['product.name', 'product.sku', 'product.price'],
  notes: 'Portal price labels; portable 50×30 template, or thermal PDF until assigned.',
});

defineLabelPrintJob({
  id: 'production.completion.customer_delivery',
  name: 'Production · Customer delivery completion',
  department: 'Production',
  labelKind: 'customer_order',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: CUSTOMER_TEMPLATE,
  bindings: CUSTOMER_BINDINGS,
  notes: 'labelKind=customer_delivery uses return-customer ZPL (QT#, customer).',
});

defineLabelPrintJob({
  id: 'production.completion.customer_painting',
  name: 'Production · Customer painting completion',
  department: 'Production',
  labelKind: 'customer_order',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: CUSTOMER_TEMPLATE,
  bindings: CUSTOMER_BINDINGS,
  notes: 'labelKind=customer_painting. Same original customer ZPL with painting banner.',
});

defineLabelPrintJob({
  id: 'production.completion.temp_floor1',
  name: 'Production · Temporary Floor 1 customer reserve',
  department: 'Production',
  labelKind: 'warehouse_production',
  handler: 'production-label-print',
  sharedEndpoint: 'production-label-print',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
  notes: 'labelKind=temp_customer_floor1 uses warehouse production ZPL with reserve line.',
});

defineLabelPrintJob({
  id: 'workshop.aluminum.catalog.print',
  name: 'Aluminium · Workshop (no independent thermal label)',
  department: 'Aluminium',
  labelKind: 'warehouse_production',
  handler: 'aluminum-stock-list',
  defaultTemplateId: PRODUCTION_TEMPLATE,
  bindings: PRODUCTION_BINDINGS,
  notes: 'No dedicated label print op. Catalog/stock only; do not guess carpentry vs upholstery.',
});

defineLabelPrintJob({
  id: 'qa.discovery.temp',
  name: 'QA · Discovery probe',
  department: 'QA',
  labelKind: 'storeroom',
  handler: 'storeroom-label-print',
  defaultTemplateId: 'storeroom-classic-80x68',
  discoveryMock: true,
  notes: 'Visible only when LABEL_PRINT_DISCOVERY_MOCK=1. Not a production destination.',
});

export function listLabelPrintJobs({ includeDiscoveryMock = false } = {}) {
  const allowMock = includeDiscoveryMock
    || String(process.env.LABEL_PRINT_DISCOVERY_MOCK || '').trim() === '1';
  return JOBS.filter((job) => allowMock || !job.discoveryMock);
}

export function getLabelPrintJob(id) {
  return BY_ID.get(String(id || '').trim()) || null;
}

export function deriveLabelPrintRoute({ source, labelKind, handler } = {}) {
  const src = String(source || '').toLowerCase();
  const kind = String(labelKind || '').toLowerCase();
  const op = String(handler || '').toLowerCase();
  if (op.includes('storeroom-label') || src.includes('storeroom')) return 'storeroom.material.print';
  if (kind === 'customer_painting') return 'production.completion.customer_painting';
  if (kind === 'customer_delivery') return 'production.completion.customer_delivery';
  if (kind === 'temp_customer_floor1') return 'production.completion.temp_floor1';
  if (kind === 'permanent_floor1') return 'warehouse.catalog.print';
  if (op.includes('return-order-customer') || (kind.includes('customer') && src.includes('return'))) {
    return 'returns.customer.pickup';
  }
  if (kind.includes('customer')) return 'orders.customer.completion';
  if (src.includes('storage') || op.includes('storage')) return 'sales.storage';
  if (src.includes('kitwe')) return 'warehouse.kitwe.catalog.print';
  if (src.includes('farm')) return 'warehouse.farm.catalog.print';
  if (src.includes('aluminum') || src.includes('aluminium')) return 'workshop.aluminum.catalog.print';
  if (src.includes('upholstery')) return 'workshop.upholstery.catalog.print';
  if (src.includes('carpentry') || src.includes('floor2')) return 'workshop.carpentry.catalog.print';
  if (src.includes('bulk')) return 'warehouse.catalog.bulk';
  if (op.includes('packet-create')) return 'production.packet.create';
  if (op.includes('stock-increase')) return 'production.stock.increase';
  if (op.includes('price')) return 'retail.price.tag';
  if (op.includes('production-label') || src.includes('warehouse') || src.includes('catalog') || src.includes('kiosk')) {
    return 'warehouse.catalog.print';
  }
  if (!src && !kind && !op) return null;
  return null;
}
