/**
 * Aluminum workshop: route auth, finish dest, WA groups, measurements math.
 */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  rectangleAreaM2,
  projectTotalM2,
  convertMeasurement,
  formatAreaM2,
} from '../src/utils/aluminumMeasurementCalc.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

assert.equal(formatAreaM2(rectangleAreaM2(1500, 'mm', 2100, 'mm')), '3.150');
assert.equal(formatAreaM2(rectangleAreaM2(150, 'cm', 210, 'cm')), '3.150');
assert.equal(formatAreaM2(rectangleAreaM2(1.5, 'm', 2.1, 'm')), '3.150');
assert.equal(formatAreaM2(rectangleAreaM2(1500, 'mm', 2.1, 'm')), '3.150');
assert.equal(formatAreaM2(rectangleAreaM2(150, 'cm', 2100, 'mm')), '3.150');
assert.equal(formatAreaM2(projectTotalM2([{
  width: 1.5, widthUnit: 'm', height: 210, heightUnit: 'cm', quantity: 3,
}])), '9.450');
assert.equal(convertMeasurement(1500, 'mm', 'cm'), 150);
assert.equal(convertMeasurement(1500, 'mm', 'm'), 1.5);

const mobile = read('server/handlers/warehouse-mobile.js');
assert(mobile.includes("normalized === 'aluminum'"), 'assertQuoteRouteUser must keep aluminum');
assert(mobile.includes("'aluminum-access-self'"), 'aluminum-access-self op');
assert(mobile.includes("'aluminum-stock-list'"), 'aluminum-stock-list op');
assert(mobile.includes("'aluminum-quote-complete-ack'"), 'complete-ack op');

const finish = read('src/utils/productionFinishDestination.js');
assert(finish.includes('ALUMINUM_ALLOWED'), 'aluminum finish destinations');

const push = read('server/lib/productionExpoPush.js');
assert(push.includes("'aluminum'"), 'push target aluminum');
assert(push.includes("r === 'aluminum' ? ['aluminum']"), 'aluminum orders push aluminum app');

const routing = read('server/lib/quoteProductionRouting.js');
assert(routing.includes("routeName === 'aluminum'"), 'complete WhatsApp aluminum');

const notify = read('api/notify.js');
assert(notify.includes("if (r === 'aluminum') return ['aluminumOrders']"), 'bilingual Aluminum Orders group');
assert(notify.includes('aluminumFlow'), 'complete WA aluminum group routing');

const send = read('src/services/sendQuoteOrderFlow.js');
assert(send.includes("route === 'carpentry' || route === 'aluminum'"), 'priced PDF aluminum');

const appCfg = read('mobile-apps/aluminum-workshop/app.config.js');
assert(appCfg.includes('online.infinityhome.aluminum'), 'android package');
assert(appCfg.includes('528e5d48-232d-468f-9f50-584f60ebb901'), 'EAS project id');
assert(appCfg.includes('googleServicesFile'), 'Aluminum APK must ship google-services.json');
assert(appCfg.includes('1:876299148810:android:ce3c7f1e393c0c579049f3'), 'Aluminum Firebase Android app id');
assert(appCfg.includes('@alielboussi/infinity-aluminum-workshop'), 'Expo Go Google redirect project name');

const hassan = read('src/AluminumMeasurementsPage.js');
assert(hassan.includes("pageTitle = 'On Site Measurements'"), 'Hassan measurements page title');
assert(read('src/AppChrome.js').includes("{ label: 'On Site Measurements', route: '/aluminum-measurements' }"), 'Hassan sidebar On Site Measurements');
assert(hassan.includes('AnnotatedPhoto'), 'Hassan must overlay measurement annotations on photos');
assert(hassan.includes('open.notes'), 'Hassan must show project notes');
assert(read('src/hubs/ProductionJobsHubPage.js').includes('aluminum-jobs'), 'production jobs hub aluminum view');
assert(read('src/utils/productionTrackingListUi.js').includes("value: 'aluminum'"), 'jobs tracking filter includes Aluminum');
assert(read('src/OnSiteMeasurementsHubPage.js').includes('OnSiteMeasurementsListPage'), 'admin On Site Measurements list');
assert(hassan.includes('WorkshopBadge'), 'measurement cards must badge Aluminum / Carpentry');
assert(hassan.includes('navigate(`${listBasePath}/${row.id}`)'), 'card click opens project detail');
assert(!hassan.includes("'mm'"), 'web measurements must not offer mm');
assert(read('mobile-apps/aluminum-workshop/components/MeasurementPhotoAnnotator.js').includes("originalUnit: 'cm'"), 'app annotate in centimetres');
assert(!read('mobile-apps/aluminum-workshop/components/MeasurementPhotoAnnotator.js').includes("id: 'length'"), 'notebook match: no L / depth');
assert(!read('mobile-apps/aluminum-workshop/components/MeasurementPhotoAnnotator.js').includes("'mm'"), 'app annotator must not use mm');

const capture = read('mobile-apps/aluminum-workshop/screens/MeasurementCaptureScreen.js');
assert(capture.includes('MeasurementPhotoAnnotator'), 'photo-first annotate flow');
assert(read('mobile-apps/aluminum-workshop/screens/MeasurementCustomerScreen.js').includes('titleCasePersonName'), 'forced customer name Title Case');
assert(read('mobile-apps/aluminum-workshop/App.js').includes('MeasurementReview'), 'review screen');
assert(mobile.includes("'aluminum-measurement-photo-upload'"), 'measurement photo upload op');

assert(read('src/hubs/ProductionCatalogsHubPage.js').includes('aluminum-catalog'), 'production catalogs hub Aluminum catalog');
assert(read('api/admin.js').includes("'aluminum-catalog'"), 'admin aluminum-catalog dispatcher');
assert(read('src/AluminumCatalogPage.js').includes('storeroom'), 'Aluminum catalog must pick storeroom materials');
assert(read('server/lib/aluminumWorkshopOps.js').includes('isAluminumCatalogSelected'), 'app stock lists Aluminum catalog selections only');

const userAccess = read('src/UserAccessManagement.js');
assert(userAccess.includes("option value=\"aluminum\""), 'User Access Apps menu must include Aluminum');
const accessEditor = read('src/components/UpholsteryUserAccessEditor.js');
assert(accessEditor.includes("flag: 'aluminum_workshop_app'"), 'User Access editor must save aluminum_workshop_app');
assert(accessEditor.includes('ALUMINUM_APP_SCREENS'), 'User Access editor must list Aluminum pages');

console.log('verifyAluminumWorkshop: ok');
