import { LABEL_SAMPLE_DEFAULT } from './labelDesignerModel.js';

export function sampleForDestination(row) {
  const kind = String(row?.labelKind || '');
  if (kind === 'storeroom') {
    return { ...LABEL_SAMPLE_DEFAULT, country_of_origin: 'CN', skip_qr: false };
  }
  if (kind === 'customer_order') {
    return {
      ...LABEL_SAMPLE_DEFAULT,
      sku: 'DT-1001',
      destination_banner: row.id.endsWith('customer_painting') ? 'PAINTING' : row.id.endsWith('customer_delivery') ? 'DELIVERY' : '',
      product_name: 'Dining table oak',
      quote_number: 'QT-2041',
      customer_name: 'Jane Phiri',
      customer_phone: '0970000000',
      name: 'Dining table oak',
    };
  }
  if (kind === 'storage_sale') {
    return {
      ...LABEL_SAMPLE_DEFAULT,
      sku: 'KENYA-4421',
      product_name: 'Kenya L-Shaped Sofa',
      customer_name: 'Mary Mwamba',
      customer_phone: '+260 97 123 4567',
      receipt_number: 'KIT-2025-0842',
      set_name: 'Kenya set',
      name: 'Kenya L-Shaped Sofa',
    };
  }
  if (kind === 'price_tag') {
    return {
      ...LABEL_SAMPLE_DEFAULT,
      sku: '0000000000001037',
      product_name: 'Gate hinge pin',
      price: 'K 250',
    };
  }
  if (kind === 'warehouse_production') {
    return {
      ...LABEL_SAMPLE_DEFAULT,
      sku: 'SYN-CHAIR-OAK',
      product_name: 'SYN-Chair Oak',
      color: 'Oak',
      name: 'SYN-Chair Oak',
    };
  }
  return { ...LABEL_SAMPLE_DEFAULT, skip_qr: false };
}
