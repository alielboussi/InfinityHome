/**
 * Warehouse Catalog mobile app — screens and permission axes (web /user-access).
 * When a new screen ships in the APK, register it here AND copy to mobile-apps/shared/mobileAccessManifest.js.
 *
 * Permission values: 'allow' | 'deny' (default deny until admin enables).
 */

/** User Access panel label (warehouse catalog mobile app). Device app title may still use MOBILE_APP_DISPLAY_NAME. */
export const USER_ACCESS_CATALOG_APP_LABEL = 'Catalog';

/** Launcher / login title (keep in sync with warehouse-catalog app.config.js `expo.name`). */
export const MOBILE_APP_DISPLAY_NAME = 'Warehouse';

/** Stored per screen; admin UI only exposes Yes/No (maps to full allow vs full deny). */
export function buildMobileScreenAccessRow(allowed) {
  if (allowed) {
    return {
      view: 'allow',
      hide: 'deny',
      insert: 'allow',
      edit: 'allow',
      delete: 'allow',
    };
  }
  return {
    view: 'deny',
    hide: 'deny',
    insert: 'deny',
    edit: 'deny',
    delete: 'deny',
  };
}

export function isMobileScreenAccessAllowed(grant, screenId) {
  return grant?.screens?.[screenId]?.view === 'allow';
}

/** /user-access — Add product (+) on warehouse catalog (web + app). */
export function isWarehouseCatalogAddProductAllowed(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  return grant.warehouse_catalog_add_product === 'allow';
}

/** @deprecated use isWarehouseCatalogAddProductAllowed */
export function isWarehouseProductFormInsertAllowed(grant) {
  return isWarehouseCatalogAddProductAllowed(grant);
}

/** Pages that can show a Print Labels Yes/No on /user-access. */
export const CATALOG_LABEL_PRINT_PAGE_IDS = Object.freeze([
  'warehouse_products',
  'warehouse_farm_1',
  'warehouse_storerooms',
  'warehouse_packets',
]);

/** /user-access — Zebra print on a catalog page (Floors uses warehouse_catalog_label_print). */
export function isCatalogPageLabelPrintAllowed(grant, screenId, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  const id = String(screenId || '');
  if (id === 'warehouse_products' || id === 'warehouse_floor_2' || id === 'warehouse_incomplete_products') {
    return grant.warehouse_catalog_label_print === 'allow';
  }
  if (id === 'warehouse_storerooms' || LEGACY_STOREROOM_SCREEN_IDS.includes(id)) {
    const map = grant.location_label_print || {};
    return map.warehouse_storerooms === 'allow'
      || map[id] === 'allow'
      || grant.warehouse_catalog_label_print === 'allow';
  }
  if (id === 'warehouse_farm_1' || id === 'warehouse_packets') {
    return grant.location_label_print?.[id] === 'allow'
      || grant.warehouse_catalog_label_print === 'allow';
  }
  return grant.location_label_print?.[id] === 'allow';
}

/** True if the user may print Zebra labels on any catalog page (API gate). */
export function isWarehouseCatalogLabelPrintAllowed(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  if (grant.warehouse_catalog_label_print === 'allow') return true;
  const map = grant.location_label_print || {};
  if (map.warehouse_farm_1 === 'allow' || map.warehouse_packets === 'allow' || map.warehouse_storerooms === 'allow') {
    return true;
  }
  return LEGACY_STOREROOM_SCREEN_IDS.some((id) => map[id] === 'allow');
}

/** /user-access — import/upload product photo on warehouse catalog cards and product form. */
export function isWarehouseCatalogPhotoImportAllowed(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  return grant.warehouse_catalog_photo_import === 'allow';
}

/** /user-access — edit finished product qty (increments only; scales linked packet cartons). */
/** Upload device-local Turkish names to warehouse_assemblies (bulk sync). */
export function isWarehouseProductTurkishSyncAllowed(grant) {
  if (!grant) return false;
  if (isMobileScreenAccessAllowed(grant, 'warehouse_products')) return true;
  if (isMobileScreenAccessAllowed(grant, 'warehouse_incomplete_products')) return true;
  const form = grant.screens?.warehouse_product_form;
  if (form?.insert === 'allow' || form?.edit === 'allow') return true;
  return false;
}

/** /user-access — 10″ warehouse production kiosk (create + stock-in). */
export function isWarehouseProductionKioskAllowed(grant) {
  return grant?.warehouse_production_kiosk === 'allow';
}

/** /user-access — Production Android app (create + stock-in, Zebra Weblink labels). */
export function isWarehouseProductionAppAllowed(grant) {
  return grant?.warehouse_production_app === 'allow';
}

/** /user-access — Upholstery app: upload Floor 2 WIP photos on Manufacture variant inlay. */
export function isWarehouseProductionPhotoUploadAllowed(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  return grant.warehouse_production_photo_upload === 'allow';
}

/** /user-access — Carpentry workshop Android app (manufacture + create/stock with carpentry presets). */
export function isCarpentryWorkshopAppAllowed(grant) {
  return grant?.carpentry_workshop_app === 'allow';
}

/** /user-access — Painting workshop Android app (timed painting jobs → Floor 1 stock). */
export function isPaintingWorkshopAppAllowed(grant) {
  return grant?.painting_workshop_app === 'allow';
}

/** /user-access — Aluminum workshop Android app (orders, warehouse stock, measurements). */
export function isAluminumWorkshopAppAllowed(grant) {
  return grant?.aluminum_workshop_app === 'allow';
}

/** /user-access — Warehouse Delivery Android app (factory truck → Kitwe). */
export function isWarehouseDeliveryAppAllowed(grant) {
  return grant?.warehouse_delivery_app === 'allow';
}

/** Production app — factory truck delivery to Kitwe (User Access → Production). */
export function isWarehouseProductionKitweDeliveryAllowed(grant) {
  if (grant?.warehouse_production_kitwe === 'allow') return true;
  return isMobileScreenAccessAllowed(grant, 'kitwe_send_delivery');
}

export function isWarehouseProductionOperatorAllowed(grant) {
  return isWarehouseProductionKioskAllowed(grant) || isWarehouseProductionAppAllowed(grant);
}

/** Keep in sync with server/lib/loginAccess.js protected admin (User Access + Production app). */
export const PRODUCTION_LOGIN_ACCESS_ADMIN_EMAIL = 'alielboussi00@gmail.com';

export function isProductionLoginAccessAdminEmail(email) {
  return String(email || '').trim().toLowerCase() === PRODUCTION_LOGIN_ACCESS_ADMIN_EMAIL;
}

/** Same rule as warehouse-mobile `production-access-self` and API enforcement. */
export function evaluateWarehouseProductionAppAccess(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  return isWarehouseProductionOperatorAllowed(grant);
}

/** Same rule as warehouse-mobile `carpentry-access-self` and carpentry mobile ops. */
export function evaluateCarpentryWorkshopAppAccess(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  return isCarpentryWorkshopAppAllowed(grant);
}

/** Same rule as warehouse-mobile `painting-access-self` and painting mobile ops. */
export function evaluatePaintingWorkshopAppAccess(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  return isPaintingWorkshopAppAllowed(grant);
}

/** Same rule as warehouse-mobile `aluminum-access-self`. */
export function evaluateAluminumWorkshopAppAccess(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  return isAluminumWorkshopAppAllowed(grant);
}

/** Hassan Awad — Orders app owner (every dashboard page). */
export const ORDERS_APP_OWNER_EMAIL = 'hassanawad18@gmail.com';

export function isOrdersAppOwnerEmail(email) {
  return String(email || '').trim().toLowerCase() === ORDERS_APP_OWNER_EMAIL;
}

/** /user-access — Orders Android app (Hassan quotationer dashboard). */
export function isOrdersAppAllowed(grant) {
  return grant?.orders_app === 'allow';
}

/** Same rule as warehouse-mobile `orders-access-self`. Hassan and login-access admin always allowed. */
export function evaluateOrdersAppAccess(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (isOrdersAppOwnerEmail(email)) return true;
  return isOrdersAppAllowed(grant);
}

/** Driver delivery Android app — User Access → Delivery (app flag or any Delivery page). */
export function evaluateWarehouseDeliveryDriverAppAccess(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (isWarehouseDeliveryAppAllowed(grant)) return true;
  return DELIVERY_APP_SCREENS.some((s) => (
    isWorkshopOrDeliveryScreenAllowed(grant, s.id, 'warehouse_delivery_app')
  ));
}

export function isWarehouseProductStockQtyEditAllowed(grant) {
  if (!grant) return false;
  if (isMobileScreenAccessAllowed(grant, 'warehouse_products')) return true;
  if (isMobileScreenAccessAllowed(grant, 'warehouse_incomplete_products')) return true;
  const form = grant.screens?.warehouse_product_form;
  if (form?.insert === 'allow' || form?.edit === 'allow') return true;
  return false;
}

export const FLOOR2_AND_STOREROOM_SCREEN_IDS = Object.freeze([
  'warehouse_floor_2',
  'warehouse_farm_1',
  'warehouse_storerooms',
  'warehouse_storeroom_1',
  'warehouse_storeroom_2',
  'warehouse_storeroom_3',
]);

export const LEGACY_STOREROOM_SCREEN_IDS = Object.freeze([
  'warehouse_storeroom_1',
  'warehouse_storeroom_2',
  'warehouse_storeroom_3',
]);

export function isStoreroomsCatalogPageAllowed(grant) {
  if (isMobileScreenAccessAllowed(grant, 'warehouse_storerooms')) return true;
  return LEGACY_STOREROOM_SCREEN_IDS.some((id) => isMobileScreenAccessAllowed(grant, id));
}

export function isCatalogLocationStockIncreaseAllowed(grant, screenId, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  return grant.location_stock_increase?.[screenId] === 'allow';
}

export function isCatalogLocationStockCorrectAllowed(grant, screenId, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  return grant.location_stock_correct?.[screenId] === 'allow';
}

export function isCatalogLocationPhotoUploadAllowed(grant, screenId, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  return grant.location_photo_upload?.[screenId] === 'allow';
}

/** /user-access — Floor 2 `+ Prod` button on Warehouse Catalog mobile app. */
export function isWarehouseFloor2CreateProductAllowed(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  return grant.warehouse_floor2_create_product === 'allow';
}

/** /user-access — Floor 2 `+ Set` button on Warehouse Catalog mobile app. */
export function isWarehouseFloor2CreateSetAllowed(grant, email) {
  if (isProductionLoginAccessAdminEmail(email)) return true;
  if (!grant) return false;
  return grant.warehouse_floor2_create_set === 'allow';
}

/** Screens that can appear as buttons on the mobile dashboard. */
export const MOBILE_DASHBOARD_NAV_SCREEN_IDS = Object.freeze([
  'warehouse_products',
  'warehouse_farm_1',
  'warehouse_storerooms',
  'warehouse_packets',
  'warehouse_unused_packets',
  'warehouse_incomplete_products',
]);

/** Every navigable screen (CI + defaults). */
export const MOBILE_SCREENS = Object.freeze([
  {
    id: 'dashboard',
    label: 'Dashboard (landing)',
    description: 'Home after login',
    defaultLanding: true,
    permissionMatrix: false,
  },
  {
    id: 'warehouse_products',
    label: 'Floors',
    description: 'Floor 1 and Floor 2 stock on one product grid (Floor 1 photos; packets, print, and image upload)',
    permissionMatrix: true,
  },
  {
    id: 'warehouse_floor_2',
    label: 'Floor 2 (legacy)',
    description: 'Merged into Floors — kept for old grants',
    permissionMatrix: false,
    supportsLocationStockAndPhoto: true,
  },
  {
    id: 'warehouse_farm_1',
    label: 'Warehouses',
    description: 'Farm, PEP, Lubambe, Factory, and Exterior Room stock — same catalog; grand total sums the SKU',
    permissionMatrix: true,
    supportsLocationStockAndPhoto: true,
  },
  {
    id: 'warehouse_storerooms',
    label: 'Storerooms',
    description: 'All carpentry storerooms on one product grid (per-room qty + grand total; extra rooms appear automatically)',
    permissionMatrix: true,
    supportsLocationStockAndPhoto: true,
  },
  {
    id: 'warehouse_storeroom_1',
    label: 'Storeroom 1 (legacy)',
    description: 'Merged into Storerooms — kept for old grants',
    permissionMatrix: false,
    supportsLocationStockAndPhoto: true,
  },
  {
    id: 'warehouse_storeroom_2',
    label: 'Storeroom 2 (legacy)',
    description: 'Merged into Storerooms — kept for old grants',
    permissionMatrix: false,
    supportsLocationStockAndPhoto: true,
  },
  {
    id: 'warehouse_storeroom_3',
    label: 'Storeroom 3 (legacy)',
    description: 'Merged into Storerooms — kept for old grants',
    permissionMatrix: false,
    supportsLocationStockAndPhoto: true,
  },
  {
    id: 'warehouse_incomplete_products',
    label: 'Incomplete Products',
    description: 'Packet-BOM products missing links or carton totals ≠ packet count',
    permissionMatrix: true,
  },
  {
    id: 'warehouse_packets',
    label: 'Packets',
    description: 'Search packets and view warehouse carton qty',
    permissionMatrix: true,
  },
  {
    id: 'warehouse_unused_packets',
    label: 'Warehouse Unused Packets',
    description: 'Spare cartons after BOM-complete products (on hand minus allocated)',
    permissionMatrix: true,
  },
  {
    id: 'hassan_kitwe_orders',
    label: 'Hassan orders',
    description: 'Hassan Awad quote lines received into Kitwe (awaiting customer release)',
    permissionMatrix: false,
  },
  {
    id: 'kitwe_send_delivery',
    label: 'Send to Kitwe',
    description: 'Production app: factory truck delivery → Hassan acceptance',
    permissionMatrix: false,
  },
  {
    id: 'warehouse_product_detail',
    label: 'Product info',
    description: 'Photo, dimensions, warehouse stock (from SKU lookup)',
    permissionMatrix: false,
  },
  {
    id: 'warehouse_packet_form',
    label: 'Add / edit packet',
    description: 'Packet form (inside warehouse products)',
    permissionMatrix: false,
  },
  {
    id: 'warehouse_product_form',
    label: 'Add / edit product',
    description: 'Product form (inside warehouse products)',
    permissionMatrix: false,
  },
  {
    id: 'warehouse_set_form',
    label: 'Add set',
    description: 'Create warehouse set from products',
    permissionMatrix: false,
  },
]);

export const DEFAULT_MOBILE_LANDING_SCREEN = 'dashboard';

const SCREEN_NAV_ROUTE = Object.freeze({
  warehouse_products: 'WarehouseProducts',
  warehouse_floor_2: 'WarehouseFloor2',
  warehouse_farm_1: 'FarmWarehouse',
  warehouse_storerooms: 'WarehouseStorerooms',
  warehouse_storeroom_1: 'WarehouseStorerooms',
  warehouse_storeroom_2: 'WarehouseStorerooms',
  warehouse_storeroom_3: 'WarehouseStorerooms',
  warehouse_incomplete_products: 'WarehouseIncompleteProducts',
  warehouse_packets: 'WarehousePackets',
  warehouse_unused_packets: 'WarehouseUnusedPackets',
  hassan_kitwe_orders: 'HassanKitweOrders',
  kitwe_send_delivery: 'KitweSendHome',
});

const WAREHOUSE_PRODUCTS_CHILD_SCREENS = Object.freeze([
  'warehouse_product_detail',
  'warehouse_packet_form',
  'warehouse_product_form',
]);

export function normalizeMobileUserEmail(email) {
  return String(email || '').trim().toLowerCase();
}

/** Screens shown in /user-access permission table for this user. */
export function getMobilePermissionMatrixScreens(_userEmail) {
  return MOBILE_SCREENS.filter((screen) => screen.permissionMatrix);
}

/** Legacy workshop inbox screens — kept in grants; synced with canonical *_orders on save. */
export const UPHOLSTERY_ORDERS_LEGACY_SCREEN_IDS = Object.freeze([
  'upholstery_jobs',
  'upholstery_quotes',
  'upholstery_repairs',
]);
export const CARPENTRY_ORDERS_LEGACY_SCREEN_IDS = Object.freeze([
  'carpentry_jobs',
  'carpentry_quotes',
  'carpentry_repairs',
]);
export const UPHOLSTERY_ORDERS_CANONICAL_SCREEN_ID = 'upholstery_orders';
export const CARPENTRY_ORDERS_CANONICAL_SCREEN_ID = 'carpentry_orders';
export const DELIVERY_ORDERS_QUEUE_SCREEN_IDS = Object.freeze([
  'delivery_production_orders',
  'delivery_send_kitwe',
  'kitwe_send_delivery',
]);

/** Per-app screens shown in /user-access for Upholstery, Carpentry, Painting, and Delivery. */
export const UPHOLSTERY_APP_SCREENS = Object.freeze([
  {
    id: 'upholstery_create',
    label: 'Create / Stock-in',
    description: 'Create seating items and add warehouse stock (Zebra labels)',
  },
  {
    id: 'upholstery_manufacture',
    label: 'Manufacture',
    description: 'Start upholstery manufacture and variant inlay',
  },
  {
    id: 'upholstery_floor1_products',
    label: 'Floor 1',
    description: 'Floor 1 products with Floor 1 photos, Floor 1 qty, category filter, and search',
  },
  {
    id: 'upholstery_orders',
    label: 'Orders',
    description: 'Unified queue: Hassan quote orders, manufacture jobs, and repairs (badges on each row)',
  },
  {
    id: 'upholstery_push_settings',
    label: 'Alert settings',
    description: 'Production push notification preferences',
  },
]);

export const CARPENTRY_APP_SCREENS = Object.freeze([
  {
    id: 'carpentry_create',
    label: 'Create / Stock-in',
    description: 'Create carpentry products and add stock',
  },
  {
    id: 'carpentry_manufacture',
    label: 'Manufacture',
    description: 'Floor manufacture and BOM deduction',
  },
  {
    id: 'carpentry_orders',
    label: 'Orders',
    description: 'Unified queue: Hassan quote orders, manufacture jobs, and repairs (badges on each row)',
  },
  {
    id: 'carpentry_painting',
    label: 'Send to Painting',
    description: 'Send finished carpentry units to painting',
  },
  {
    id: 'carpentry_push_settings',
    label: 'Alert settings',
    description: 'Production push notification preferences',
  },
]);

export const ALUMINUM_APP_SCREENS = Object.freeze([
  {
    id: 'aluminum_orders',
    label: 'Orders',
    description: 'Hassan aluminum quote orders (start, materials, complete)',
  },
  {
    id: 'aluminum_warehouse_stock',
    label: 'View Warehouse Stock',
    description: 'Read-only factory warehouse stock (no prices)',
  },
  {
    id: 'aluminum_measurements',
    label: 'Measurements',
    description: 'On-site measurement sessions for Hassan',
  },
]);

export const PAINTING_APP_SCREENS = Object.freeze([
  {
    id: 'painting_jobs',
    label: 'Painting Jobs',
    description: 'Timed painting jobs; finishing credits Floor 1 stock',
  },
  {
    id: 'painting_repairs',
    label: 'Repairs',
    description: 'Color / painting return & repair queue',
  },
  {
    id: 'painting_push_settings',
    label: 'Alert settings',
    description: 'Production push notification preferences',
  },
]);

export const ORDERS_APP_SCREENS = Object.freeze([
  {
    id: 'orders_customers',
    label: 'Customers',
    description: 'Quote customers (Hassan quotationer)',
  },
  {
    id: 'orders_products',
    label: 'Products',
    description: 'Quote product catalog',
  },
  {
    id: 'orders_new_order',
    label: 'Factory Orders',
    description: 'Create a quotation / factory order',
  },
  {
    id: 'orders_list',
    label: 'Factory Orders',
    description: 'Factory orders and quotations',
  },
  {
    id: 'orders_showroom_new',
    label: 'Showroom Orders',
    description: 'Create showroom order from Floor 2 WIP',
  },
  {
    id: 'orders_showroom_list',
    label: 'Showroom Orders',
    description: 'Showroom quotes sent to workshop',
  },
  {
    id: 'orders_floor2',
    label: 'Floor 2',
    description: 'Floor 2 WIP stock (read-only)',
  },
  {
    id: 'orders_farm',
    label: 'Farm',
    description: 'Farm warehouse stock (read-only)',
  },
  {
    id: 'orders_deliveries',
    label: 'Deliveries',
    description: 'Warehouse deliveries to Kitwe',
  },
  {
    id: 'orders_repairs',
    label: 'Repairs',
    description: 'Kitwe returns and repairs',
  },
  {
    id: 'orders_storage',
    label: 'Storage',
    description: 'Warehouse storage holds',
  },
  {
    id: 'orders_tracking',
    label: 'Tracking',
    description: 'Repairs trackage (all return statuses)',
  },
]);

export const DELIVERY_APP_SCREENS = Object.freeze([
  {
    id: 'delivery_production_orders',
    label: 'Orders',
    description: 'Customer orders and repairs awaiting Floor 1 delivery (unified queue)',
  },
  {
    id: 'delivery_send_kitwe',
    label: 'Send Delivery',
    description: 'Scan Floor 1 stock, driver signature, and send truck delivery to Kitwe',
  },
  {
    id: 'delivery_farm',
    label: 'Farm deliveries',
    description: 'Send farm warehouse stock to Factory warehouse or Kitwe (driver, signature, A4 PDF, WhatsApp)',
  },
  {
    id: 'delivery_floor2_to_farm',
    label: 'Floor 2 to farm',
    description: 'Send Floor 2 finished stock to Farm warehouse (driver, signature, A4 PDF). Debit Floor 2, credit Farm. Notes WHFRMD0000000001…',
  },
  {
    id: 'delivery_sent_list',
    label: 'Sent Deliveries',
    description: 'View sent deliveries and print delivery notes',
  },
  {
    id: 'delivery_sold_orders',
    label: 'Sold — warehouse storage',
    description: 'Deliver customer items held in warehouse storage (signature + delivery note)',
  },
]);

const WORKSHOP_AND_DELIVERY_SCREEN_GROUPS = Object.freeze([
  { flag: 'warehouse_production_app', screens: UPHOLSTERY_APP_SCREENS },
  { flag: 'carpentry_workshop_app', screens: CARPENTRY_APP_SCREENS },
  { flag: 'painting_workshop_app', screens: PAINTING_APP_SCREENS },
  { flag: 'aluminum_workshop_app', screens: ALUMINUM_APP_SCREENS },
  { flag: 'warehouse_delivery_app', screens: DELIVERY_APP_SCREENS },
  { flag: 'orders_app', screens: ORDERS_APP_SCREENS },
]);

function workshopOrdersHubScreenIds(screenId) {
  if (screenId === CARPENTRY_ORDERS_CANONICAL_SCREEN_ID) return [...CARPENTRY_ORDERS_LEGACY_SCREEN_IDS, CARPENTRY_ORDERS_CANONICAL_SCREEN_ID];
  if (screenId === UPHOLSTERY_ORDERS_CANONICAL_SCREEN_ID) return [...UPHOLSTERY_ORDERS_LEGACY_SCREEN_IDS, UPHOLSTERY_ORDERS_CANONICAL_SCREEN_ID];
  if (screenId === 'delivery_production_orders') return [...DELIVERY_ORDERS_QUEUE_SCREEN_IDS];
  if (CARPENTRY_ORDERS_LEGACY_SCREEN_IDS.includes(screenId)) {
    return [...CARPENTRY_ORDERS_LEGACY_SCREEN_IDS, CARPENTRY_ORDERS_CANONICAL_SCREEN_ID];
  }
  if (UPHOLSTERY_ORDERS_LEGACY_SCREEN_IDS.includes(screenId)) {
    return [...UPHOLSTERY_ORDERS_LEGACY_SCREEN_IDS, UPHOLSTERY_ORDERS_CANONICAL_SCREEN_ID];
  }
  return null;
}

function syncWorkshopOrdersGrantScreens(merged, canonicalId, legacyIds) {
  const allIds = [canonicalId, ...legacyIds];
  const allowed = allIds.some((id) => merged.screens?.[id]?.view === 'allow');
  allIds.forEach((id) => {
    merged.screens[id] = buildMobileScreenAccessRow(allowed);
  });
}

export function isWorkshopOrDeliveryScreenAllowed(grant, screenId, appFlag) {
  if (!grant) return false;
  const hubIds = workshopOrdersHubScreenIds(screenId);
  if (hubIds) {
    for (const id of hubIds) {
      const row = grant.screens?.[id];
      if (row && (row.view === 'allow' || row.view === 'deny')) {
        if (row.view === 'allow') return true;
        return false;
      }
    }
    return Boolean(appFlag && grant[appFlag] === 'allow');
  }
  const ids = screenId === 'delivery_send_kitwe'
    ? ['delivery_send_kitwe', 'kitwe_send_delivery']
    : screenId === 'kitwe_send_delivery'
      ? ['kitwe_send_delivery', 'delivery_send_kitwe']
      : ['delivery_farm', 'delivery_send_farm', 'delivery_send_warehouse', 'warehouse_send_farm'].includes(screenId)
        ? ['delivery_farm', 'delivery_send_farm', 'delivery_send_warehouse', 'warehouse_send_farm']
        : ['delivery_floor2_to_farm', 'farm_send_delivery'].includes(screenId)
          ? ['delivery_floor2_to_farm', 'farm_send_delivery']
              : [screenId];
  for (const id of ids) {
    const row = grant.screens?.[id];
    if (row && (row.view === 'allow' || row.view === 'deny')) {
      if (row.view === 'allow') return true;
      return false;
    }
  }
  return Boolean(appFlag && grant[appFlag] === 'allow');
}

/** Full delivery dashboard grant when profile API fails (admin email). */
export function buildDeliveryAppAdminFallbackGrant() {
  const grant = defaultMobileAccessGrant();
  grant.warehouse_delivery_app = 'allow';
  grant.warehouse_production_kitwe = 'deny';
  DELIVERY_APP_SCREENS.forEach((s) => {
    grant.screens[s.id] = buildMobileScreenAccessRow(true);
  });
  grant.screens.kitwe_send_delivery = buildMobileScreenAccessRow(true);
  grant.screens.farm_send_delivery = buildMobileScreenAccessRow(true);
  grant.screens.delivery_floor2_to_farm = buildMobileScreenAccessRow(true);
  grant.screens.warehouse_send_farm = buildMobileScreenAccessRow(true);
  return grant;
}

export function defaultMobileAccessGrant() {
  const screens = {};
  MOBILE_SCREENS.forEach((screen) => {
    screens[screen.id] = {
      view: screen.id === 'dashboard' ? 'allow' : 'deny',
      hide: 'deny',
      insert: 'deny',
      edit: 'deny',
      delete: 'deny',
    };
  });
  WORKSHOP_AND_DELIVERY_SCREEN_GROUPS.forEach(({ screens: groupScreens }) => {
    groupScreens.forEach((screen) => {
      screens[screen.id] = buildMobileScreenAccessRow(false);
    });
  });
  const locationStockIncrease = {};
  const locationStockCorrect = {};
  const locationPhotoUpload = {};
  const locationLabelPrint = {
    warehouse_farm_1: 'deny',
    warehouse_storerooms: 'deny',
    warehouse_packets: 'deny',
  };
  FLOOR2_AND_STOREROOM_SCREEN_IDS.forEach((id) => {
    locationStockIncrease[id] = 'deny';
    locationStockCorrect[id] = 'deny';
    locationPhotoUpload[id] = 'deny';
  });
  LEGACY_STOREROOM_SCREEN_IDS.forEach((id) => {
    locationLabelPrint[id] = 'deny';
  });
  return {
    app: 'warehouse-catalog',
    landing_screen: DEFAULT_MOBILE_LANDING_SCREEN,
    warehouse_product_stock_qty: 'deny',
    warehouse_catalog_add_product: 'deny',
    warehouse_catalog_label_print: 'deny',
    warehouse_catalog_photo_import: 'deny',
    warehouse_floor2_create_product: 'deny',
    warehouse_floor2_create_set: 'deny',
    warehouse_production_kiosk: 'deny',
    warehouse_production_app: 'deny',
    warehouse_production_photo_upload: 'deny',
    warehouse_production_kitwe: 'deny',
    warehouse_delivery_app: 'deny',
    carpentry_workshop_app: 'deny',
    painting_workshop_app: 'deny',
    aluminum_workshop_app: 'deny',
    orders_app: 'deny',
    location_stock_increase: locationStockIncrease,
    location_stock_correct: locationStockCorrect,
    location_photo_upload: locationPhotoUpload,
    location_label_print: locationLabelPrint,
    screens,
  };
}

/**
 * @param {object} grant
 * @param {string} screenId
 */
export function canMobileScreenView(grant, screenId) {
  if (screenId === 'dashboard') return true;

  if (WAREHOUSE_PRODUCTS_CHILD_SCREENS.includes(screenId)) {
    return isMobileScreenAccessAllowed(grant, 'warehouse_products')
      || isMobileScreenAccessAllowed(grant, 'warehouse_floor_2')
      || isMobileScreenAccessAllowed(grant, 'warehouse_incomplete_products');
  }

  if (screenId === 'warehouse_floor_2' || screenId === 'warehouse_products') {
    return isMobileScreenAccessAllowed(grant, 'warehouse_products')
      || isMobileScreenAccessAllowed(grant, 'warehouse_floor_2');
  }

  if (screenId === 'warehouse_storerooms' || LEGACY_STOREROOM_SCREEN_IDS.includes(screenId)) {
    return isStoreroomsCatalogPageAllowed(grant);
  }

  if (screenId === 'warehouse_incomplete_products') {
    return isMobileScreenAccessAllowed(grant, 'warehouse_incomplete_products');
  }

  if (screenId === 'warehouse_packet_form') {
    return isMobileScreenAccessAllowed(grant, 'warehouse_products')
      || isMobileScreenAccessAllowed(grant, 'warehouse_packets')
      || isMobileScreenAccessAllowed(grant, 'warehouse_unused_packets');
  }

  if (screenId === 'warehouse_packets') {
    return isMobileScreenAccessAllowed(grant, 'warehouse_packets');
  }

  if (screenId === 'warehouse_unused_packets') {
    return isMobileScreenAccessAllowed(grant, 'warehouse_unused_packets');
  }

  if (screenId === 'kitwe_send_delivery') {
    return isWorkshopOrDeliveryScreenAllowed(grant, 'delivery_send_kitwe', 'warehouse_delivery_app')
      || grant?.warehouse_production_kitwe === 'allow';
  }

  if (screenId === 'warehouse_send_farm') {
    return isWorkshopOrDeliveryScreenAllowed(grant, 'delivery_farm', 'warehouse_delivery_app');
  }

  if (screenId === 'farm_send_delivery' || screenId === 'delivery_floor2_to_farm') {
    return isWorkshopOrDeliveryScreenAllowed(grant, 'delivery_floor2_to_farm', 'warehouse_delivery_app');
  }

  return isMobileScreenAccessAllowed(grant, screenId);
}

/** Dashboard buttons — each tile requires its own Yes on /user-access (no implied grants). */
export function getMobileDashboardNavItems(grant, userEmail) {
  return MOBILE_DASHBOARD_NAV_SCREEN_IDS
    .map((id) => MOBILE_SCREENS.find((s) => s.id === id))
    .filter(Boolean)
    .filter((screen) => {
      if (screen.id === 'warehouse_products') {
        return isMobileScreenAccessAllowed(grant, 'warehouse_products')
          || isMobileScreenAccessAllowed(grant, 'warehouse_floor_2');
      }
      if (screen.id === 'warehouse_storerooms') {
        return isStoreroomsCatalogPageAllowed(grant);
      }
      return isMobileScreenAccessAllowed(grant, screen.id);
    })
    .map((screen) => ({
      screenId: screen.id,
      label: screen.label,
      routeName: SCREEN_NAV_ROUTE[screen.id] || null,
    }))
    .filter((item) => item.routeName);
}

export function sanitizeMobileAccessGrantForUser(grant, _userEmail) {
  const base = defaultMobileAccessGrant();
  const merged = {
    ...base,
    ...grant,
    landing_screen: DEFAULT_MOBILE_LANDING_SCREEN,
    screens: { ...base.screens, ...(grant?.screens || {}) },
  };
  delete merged.dashboard_actions;

  if (
    merged.warehouse_catalog_add_product !== 'allow'
    && merged.warehouse_catalog_add_product !== 'deny'
  ) {
    const legacyAdd = isMobileScreenAccessAllowed(merged, 'warehouse_products')
      || isMobileScreenAccessAllowed(merged, 'warehouse_incomplete_products');
    merged.warehouse_catalog_add_product = legacyAdd ? 'allow' : 'deny';
  }

  const kitweDeliveryAllowed = isMobileScreenAccessAllowed(merged, 'kitwe_send_delivery')
    || merged.warehouse_production_kitwe === 'allow';

  const legacyCatalogScreenIds = [
    'scan',
    'packet_form',
    'product_form',
    'kitwe_transfer_scan',
    'hassan_delivery_checklist',
  ];
  if (
    legacyCatalogScreenIds.some((id) => isMobileScreenAccessAllowed(merged, id))
    && !isMobileScreenAccessAllowed(merged, 'warehouse_products')
  ) {
    merged.screens.warehouse_products = buildMobileScreenAccessRow(true);
  }

  MOBILE_SCREENS.forEach((screen) => {
    if (screen.id === 'dashboard') {
      merged.screens.dashboard = buildMobileScreenAccessRow(true);
      return;
    }
    if (screen.id === 'kitwe_send_delivery') {
      return;
    }
    const allowed = isMobileScreenAccessAllowed(merged, screen.id);
    merged.screens[screen.id] = buildMobileScreenAccessRow(allowed);
  });

  if (
    isMobileScreenAccessAllowed(merged, 'warehouse_floor_2')
    && !isMobileScreenAccessAllowed(merged, 'warehouse_products')
  ) {
    merged.screens.warehouse_products = buildMobileScreenAccessRow(true);
  }

  if (isStoreroomsCatalogPageAllowed(merged)) {
    merged.screens.warehouse_storerooms = buildMobileScreenAccessRow(true);
  }

  const productsAllowed = isMobileScreenAccessAllowed(merged, 'warehouse_products');
  const incompleteProductsAllowed = isMobileScreenAccessAllowed(merged, 'warehouse_incomplete_products');
  WAREHOUSE_PRODUCTS_CHILD_SCREENS.forEach((childId) => {
    merged.screens[childId] = buildMobileScreenAccessRow(productsAllowed || incompleteProductsAllowed);
  });

  merged.screens.warehouse_incomplete_products = buildMobileScreenAccessRow(incompleteProductsAllowed);

  const legacyPacketsList = isMobileScreenAccessAllowed(merged, 'warehouse_packets_list');
  const packetsAllowed =
    isMobileScreenAccessAllowed(merged, 'warehouse_packets') || legacyPacketsList;
  merged.screens.warehouse_packets = buildMobileScreenAccessRow(packetsAllowed);

  const unusedPacketsAllowed =
    isMobileScreenAccessAllowed(merged, 'warehouse_unused_packets')
    || isMobileScreenAccessAllowed(merged, 'warehouse_unassigned_packets');
  merged.screens.warehouse_unused_packets = buildMobileScreenAccessRow(unusedPacketsAllowed);
  delete merged.screens.warehouse_unassigned_packets;

  const packetsAllowedForForms = packetsAllowed || unusedPacketsAllowed;
  if (packetsAllowedForForms && !productsAllowed) {
    merged.screens.warehouse_packet_form = buildMobileScreenAccessRow(true);
  }

  merged.warehouse_product_stock_qty = merged.warehouse_product_stock_qty === 'allow'
    ? 'allow'
    : 'deny';

  merged.warehouse_catalog_add_product = merged.warehouse_catalog_add_product === 'allow'
    ? 'allow'
    : 'deny';

  merged.warehouse_catalog_label_print = merged.warehouse_catalog_label_print === 'allow'
    ? 'allow'
    : 'deny';

  merged.warehouse_catalog_photo_import = merged.warehouse_catalog_photo_import === 'allow'
    ? 'allow'
    : 'deny';

  merged.warehouse_floor2_create_product = (
    merged.warehouse_floor2_create_product === 'allow'
    || merged.warehouse_floor2_create_product === true
  )
    ? 'allow'
    : 'deny';

  merged.warehouse_floor2_create_set = (
    merged.warehouse_floor2_create_set === 'allow'
    || merged.warehouse_floor2_create_set === true
  )
    ? 'allow'
    : 'deny';

  const rawStockInc = grant?.location_stock_increase && typeof grant.location_stock_increase === 'object'
    ? grant.location_stock_increase
    : {};
  const rawStockCorrect = grant?.location_stock_correct && typeof grant.location_stock_correct === 'object'
    ? grant.location_stock_correct
    : {};
  const rawPhotoUp = grant?.location_photo_upload && typeof grant.location_photo_upload === 'object'
    ? grant.location_photo_upload
    : {};
  const rawLabelPrint = grant?.location_label_print && typeof grant.location_label_print === 'object'
    ? grant.location_label_print
    : {};
  merged.location_stock_increase = {};
  merged.location_stock_correct = {};
  merged.location_photo_upload = {};
  merged.location_label_print = {
    warehouse_farm_1: (rawLabelPrint.warehouse_farm_1 === 'allow' || rawLabelPrint.warehouse_farm_1 === true)
      ? 'allow'
      : 'deny',
    warehouse_storerooms: (rawLabelPrint.warehouse_storerooms === 'allow' || rawLabelPrint.warehouse_storerooms === true)
      ? 'allow'
      : 'deny',
    warehouse_packets: (rawLabelPrint.warehouse_packets === 'allow' || rawLabelPrint.warehouse_packets === true)
      ? 'allow'
      : 'deny',
  };
  FLOOR2_AND_STOREROOM_SCREEN_IDS.forEach((id) => {
    merged.location_stock_increase[id] = (
      rawStockInc[id] === 'allow' || rawStockInc[id] === true
    )
      ? 'allow'
      : 'deny';
    merged.location_stock_correct[id] = (
      rawStockCorrect[id] === 'allow' || rawStockCorrect[id] === true
    )
      ? 'allow'
      : 'deny';
    merged.location_photo_upload[id] = (
      rawPhotoUp[id] === 'allow' || rawPhotoUp[id] === true
    )
      ? 'allow'
      : 'deny';
  });
  LEGACY_STOREROOM_SCREEN_IDS.forEach((id) => {
    merged.location_label_print[id] = (
      rawLabelPrint[id] === 'allow' || rawLabelPrint[id] === true
      || merged.location_label_print.warehouse_storerooms === 'allow'
    )
      ? 'allow'
      : 'deny';
  });

  const addProductAllowed = merged.warehouse_catalog_add_product === 'allow';
  const productFormRow = merged.screens.warehouse_product_form || buildMobileScreenAccessRow(false);
  merged.screens.warehouse_product_form = {
    ...productFormRow,
    insert: addProductAllowed ? 'allow' : 'deny',
  };

  merged.warehouse_production_kiosk = (
    merged.warehouse_production_kiosk === 'allow' || merged.warehouse_production_kiosk === true
  )
    ? 'allow'
    : 'deny';

  merged.warehouse_production_app = (
    merged.warehouse_production_app === 'allow' || merged.warehouse_production_app === true
  )
    ? 'allow'
    : 'deny';

  merged.warehouse_production_photo_upload = (
    merged.warehouse_production_photo_upload === 'allow'
    || merged.warehouse_production_photo_upload === true
  )
    ? 'allow'
    : 'deny';

  merged.carpentry_workshop_app = (
    merged.carpentry_workshop_app === 'allow' || merged.carpentry_workshop_app === true
  )
    ? 'allow'
    : 'deny';

  merged.painting_workshop_app = (
    merged.painting_workshop_app === 'allow' || merged.painting_workshop_app === true
  )
    ? 'allow'
    : 'deny';

  merged.aluminum_workshop_app = (
    merged.aluminum_workshop_app === 'allow' || merged.aluminum_workshop_app === true
  )
    ? 'allow'
    : 'deny';

  merged.warehouse_delivery_app = (
    merged.warehouse_delivery_app === 'allow' || merged.warehouse_delivery_app === true
  )
    ? 'allow'
    : 'deny';

  merged.orders_app = (
    merged.orders_app === 'allow' || merged.orders_app === true
  )
    ? 'allow'
    : 'deny';

  WORKSHOP_AND_DELIVERY_SCREEN_GROUPS.forEach(({ flag, screens: groupScreens }) => {
    const rawScreens = grant?.screens || {};
    const hasExplicitGroupScreen = groupScreens.some(
      (s) => rawScreens[s.id]?.view === 'allow' || rawScreens[s.id]?.view === 'deny',
    );
    const fallbackAllowed = merged[flag] === 'allow';
    groupScreens.forEach((s) => {
      const explicitView = rawScreens[s.id]?.view;
      const allowed = explicitView === 'allow'
        ? true
        : explicitView === 'deny'
          ? false
          : fallbackAllowed;
      merged.screens[s.id] = buildMobileScreenAccessRow(allowed);
    });
    if (hasExplicitGroupScreen) {
      const anyAllowed = groupScreens.some((s) => merged.screens[s.id]?.view === 'allow');
      merged[flag] = anyAllowed ? 'allow' : 'deny';
    }
  });

  const deliverySendAllowed = isWorkshopOrDeliveryScreenAllowed(
    merged,
    'delivery_send_kitwe',
    'warehouse_delivery_app',
  );
  const farmAllowed = isWorkshopOrDeliveryScreenAllowed(
    merged,
    'delivery_farm',
    'warehouse_delivery_app',
  );
  const floor2FarmAllowed = isWorkshopOrDeliveryScreenAllowed(
    merged,
    'delivery_floor2_to_farm',
    'warehouse_delivery_app',
  );
  const kitweScreenAllowed = kitweDeliveryAllowed || deliverySendAllowed;

  merged.warehouse_production_kitwe = kitweDeliveryAllowed ? 'allow' : 'deny';
  merged.screens.kitwe_send_delivery = buildMobileScreenAccessRow(kitweScreenAllowed);

  if (deliverySendAllowed || farmAllowed || floor2FarmAllowed) {
    merged.warehouse_delivery_app = 'allow';
  }

  const farmRow = buildMobileScreenAccessRow(farmAllowed);
  merged.screens.delivery_farm = farmRow;
  merged.screens.delivery_send_farm = farmRow;
  merged.screens.delivery_send_warehouse = farmRow;
  merged.screens.warehouse_send_farm = farmRow;

  const floor2FarmRow = buildMobileScreenAccessRow(floor2FarmAllowed);
  merged.screens.delivery_floor2_to_farm = floor2FarmRow;
  merged.screens.farm_send_delivery = floor2FarmRow;

  syncWorkshopOrdersGrantScreens(
    merged,
    UPHOLSTERY_ORDERS_CANONICAL_SCREEN_ID,
    UPHOLSTERY_ORDERS_LEGACY_SCREEN_IDS,
  );
  syncWorkshopOrdersGrantScreens(
    merged,
    CARPENTRY_ORDERS_CANONICAL_SCREEN_ID,
    CARPENTRY_ORDERS_LEGACY_SCREEN_IDS,
  );

  const deliveryOrdersQueueAllowed = DELIVERY_ORDERS_QUEUE_SCREEN_IDS.some(
    (id) => merged.screens?.[id]?.view === 'allow',
  ) || deliverySendAllowed;
  DELIVERY_ORDERS_QUEUE_SCREEN_IDS.forEach((id) => {
    merged.screens[id] = buildMobileScreenAccessRow(deliveryOrdersQueueAllowed);
  });

  return merged;
}
