export const LABEL_SAMPLE_DEFAULT = {
  sku: '0000000000001037',
  product_name: 'Gate hinge pin',
  variation_name: '250 mm',
  room_name: 'Storeroom 1',
  defaultUom: 'pcs',
  uom_display: 'Piece (PCS)',
  size_line: '250 mm',
  company_name: 'BESTREST FURNITURE',
  printed_at: '2026-12-31T10:00:00.000Z',
  printed_stamp: '31 DEC 2026 12:00 CAT',
};

const NAMES = {
  'company.name': 'Company Name',
  'room.name': 'Storeroom Badge',
  'product.name': 'Product Name',
  'product.variant': 'Variant',
  'product.size': 'Product Dimensions',
  'product.uom': 'UOM',
  'product.packaging': 'Packaging',
  'product.sku': 'SKU Number',
  'product.photoQr': 'Product Photo QR',
  'print.timestamp': 'Printed Date',
  'product.price': 'Price',
  'product.color': 'Colour',
  barcode_code128: 'SKU Barcode',
  qr: 'Product Photo QR',
  line: 'Separator',
  rect: 'Rectangle',
  roundrect: 'Rounded Rectangle',
  ellipse: 'Ellipse',
  triangle: 'Triangle',
  branding: 'Company Name',
  text: 'Text',
};

export function displayTemplateName(name) {
  return String(name || '')
    .replace(/\uFFFD/g, '×')
    .replace(/100\s*[^\w\s×]\s*100/g, '100 × 100')
    .replace(/\s+×\s+/g, ' × ');
}

export function friendlyLayerName(el) {
  if (el?.type === 'barcode_code128') return 'SKU Barcode';
  if (el?.type === 'qr' || el?.binding === 'product.photoQr') return 'Product Photo QR';
  if (el?.type === 'line') return 'Separator';
  if (el?.staticText === 'PRINTED') return 'Printed Label';
  if (el?.binding && NAMES[el.binding]) return NAMES[el.binding];
  if (el?.staticText) return el.staticText;
  return NAMES[el?.type] || 'Object';
}

export function explodeGroups(template) {
  const next = JSON.parse(JSON.stringify(template || {}));
  const elements = [];
  (next.elements || []).forEach((el) => {
    if (el.type !== 'group') {
      elements.push(el);
      return;
    }
    let bindings = [...new Set(
      el.childrenBindings?.length
        ? [el.binding, ...el.childrenBindings].filter(Boolean)
        : ['product.name', 'product.size', 'product.uom', 'product.packaging'],
    )];
    if (bindings.includes('product.size')) {
      bindings = bindings.filter((binding) => binding !== 'product.variant');
    }
    const fontMm = Number(el.fontMm || el.minFontMm || 2.75);
    const gap = fontMm * 1.18;
    bindings.forEach((binding, i) => {
      elements.push({
        id: `${el.id}-${String(binding).replace(/\W+/g, '-')}-${i}`,
        type: 'text',
        binding,
        font: el.font || 'DejaVu Sans',
        fontMm,
        weight: 700,
        align: 'left',
        box: {
          xMm: Number(el.box?.xMm) || 0,
          yMm: Number(el.box?.yMm || 0) + i * gap,
          widthMm: Number(el.box?.widthMm) || 40,
          heightMm: fontMm + 0.6,
        },
        groupId: el.id,
      });
    });
  });
  next.elements = elements;
  return next;
}

export function displayValue(el, sample) {
  const s = sample || LABEL_SAMPLE_DEFAULT;
  if (el.staticText) return el.staticText;
  const map = {
    'company.name': s.company_name || 'BESTREST FURNITURE',
    'room.name': s.room_name || 'Storeroom 1',
    'product.name': s.product_name,
    'product.variant': s.variation_name,
    'product.size': s.size_line || s.variation_name,
    'product.uom': s.uom_display || s.defaultUom || '',
    'product.packaging': (s.packaging_lines || [])[0] || '',
    'product.sku': s.sku,
    'print.timestamp': s.printed_stamp || '31 DEC 2026 12:00 CAT',
    'product.price': s.price || '',
    'product.color': s.color || '',
    'order.quoteNumber': s.quote_number || '',
    'customer.name': s.customer_name || '',
    'customer.phone': s.customer_phone || '',
    'sale.receipt': s.receipt_number || '',
    'sale.set': s.set_name || '',
  };
  return map[el.binding] || '';
}

export function photoQrUrl(sample) {
  const sku = encodeURIComponent(sample?.sku || LABEL_SAMPLE_DEFAULT.sku);
  return `https://www.infinity-home.online/api/health?action=product-photo&sku=${sku}`;
}

export async function svgElementToPng(svgEl, widthMm, heightMm) {
  if (!svgEl) return '';
  const clone = svgEl.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.querySelectorAll('[data-chrome="1"]').forEach((n) => n.remove());
  if (widthMm && heightMm) {
    clone.setAttribute('viewBox', `0 0 ${widthMm} ${heightMm}`);
    clone.setAttribute('width', String(Math.round(widthMm * 8)));
    clone.setAttribute('height', String(Math.round(heightMm * 8)));
  }
  const xml = new XMLSerializer().serializeToString(clone);
  const blob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not rasterise designer canvas'));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(200, img.naturalWidth || svgEl.clientWidth || 800);
    canvas.height = Math.max(200, img.naturalHeight || svgEl.clientHeight || 800);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
