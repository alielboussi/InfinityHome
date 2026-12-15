/**
 * Hassan customer orders: quotationer products only + Zambia 9-digit phone.
 * Showroom orders: Floor 2 stock only.
 * Usage: node scripts/verifyHassanOrderCatalog.js
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { assertZambiaNationalPhone } from '../src/utils/zambiaPhoneDigits.js';
import { assertCustomerOrderZambiaPhone } from '../src/utils/quoteSendOrderValidate.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}
function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL:', msg);
    process.exitCode = 1;
    throw new Error(msg);
  }
}

try {
  assertZambiaNationalPhone('097123456', '+260');
  assertZambiaNationalPhone('+260966898777', '+260');
  assertZambiaNationalPhone('0966898777', '+260');
  assertZambiaNationalPhone('+2600966898777', '+260');
  assertZambiaNationalPhone('0966 898 777', '+260');
  assertZambiaNationalPhone('00260966898777', '+260');
  assertZambiaNationalPhone('2609668987770', '+260');
  assertZambiaNationalPhone('+260 096 689 8777', '+260');
  let threw = false;
  try {
    assertZambiaNationalPhone('09712345', '+260');
  } catch {
    threw = true;
  }
  assert(threw, 'short Zambia numbers must fail');

  assertCustomerOrderZambiaPhone('09668987770', '+260');
  assertCustomerOrderZambiaPhone('', '+260');
  assertCustomerOrderZambiaPhone('97', '+260');

  const create = read('src/Quotationer.js');
  assert(create.includes('Customer orders can only use products from Quotationer'), 'customer create must block Floor 2 products');
  assert(create.includes('assertZambiaNationalPhone'), 'customer phone must validate 9 national digits');

  const factoryMsg = read('src/utils/quoteFactoryOrderPdf.js');
  assert(factoryMsg.includes('INFINITY HOME'), 'factory order WhatsApp must use Infinity Home header');
  assert(factoryMsg.includes('production order'), 'factory order WhatsApp must name production order');
  assert(factoryMsg.includes('CAT (GMT+2)'), 'factory order WhatsApp must include CAT time');
  const notify = read('api/notify.js');
  assert(!notify.includes('assertQuoteArabicReadyForFactoryPdfWhatsApp'), 'WhatsApp Send Order must not depend on Gemini Arabic');
  assert(notify.includes("if (r === 'carpentry') return ['factoryNew']"), 'carpentry factory PDF goes to Factory New only');
  assert(notify.includes("if (r === 'upholstery') return ['factoryNew', 'production']"), 'upholstery orders must go to upholstery production group');

  const send = read('src/services/sendQuoteOrderFlow.js');
  assert(send.includes('generateFactoryOrderBilingualPdf'), 'Send Order WhatsApp must attach the English/Arabic factory PDF');
  {
    const body = send.split('export async function executeSendQuoteOrder')[1] || '';
    assert(
      body.indexOf('sendQuoteToWarehouseProduction(') < body.indexOf('generateFactoryOrderBilingualPdf('),
      'Send Order must stamp workshop production before Arabic factory PDF',
    );
  }
  assert(send.includes('generateQuotePdf'), 'carpentry Send Order must attach the priced quotation PDF');
  assert(send.includes("targetKinds: ['productionCarpentry']"), 'priced PDF must go only to Carpentry Production');
  assert(send.includes('assertCustomerOrderCatalogLines'), 'send order must enforce catalog-only customer lines');
  assert(send.includes('assertShowroomOrderFloor2Lines'), 'send order must enforce Floor 2 showroom lines');
  assert(send.includes('assertCustomerOrderZambiaPhone'), 'send order must coerce Zambia phone');
  const sendValidate = read('src/utils/quoteSendOrderValidate.js');
  assert(sendValidate.includes('coerceZambiaNationalPhone'), 'Send Order must coerce messy Zambia phones instead of blocking');
  assert(!sendValidate.includes('zambiaPhoneErrorMessage'), 'Send Order must not surface the 9-digit Zambia phone error');
  const dropdown = read('src/components/QuoteRowActionsDropdown.js');
  assert(dropdown.includes('createPortal'), 'Hassan Actions menu must portal so iPhone Safari tables cannot overlap it');
  assert(dropdown.includes('visualViewport'), 'Hassan Actions menu must follow iOS Safari visualViewport');
  const portalCss = read('src/portal-global-theme.css');
  assert(portalCss.includes('quotationer-route .quotes-table-wrap'), 'Hassan dashboard must scroll tables on iPhone Safari');
  assert(portalCss.includes('-webkit-text-size-adjust: 100%'), 'Hassan dashboard must pin Safari text size');

  const showroom = read('src/components/HassanShowroomOrderForm.js');
  assert(!showroom.includes('Showroom orders can only use products with Floor 2 stock.'), 'showroom must allow qty 0');
  assert(showroom.includes('Lines can be added at stock 0'), 'showroom helper must mention qty 0');
  assert(showroom.includes('carpentryProducts'), 'showroom Floor 2 search must include 0-qty carpentry catalog');

  console.log('verifyHassanOrderCatalog: OK');
} catch (e) {
  if (!process.exitCode) process.exitCode = 1;
}
