import { lazy } from 'react';
import LusakaTransfersPage from './LusakaTransfers';
import CarpentryPageComponent from './CarpentryPage';
import CarpentryJobsPageComponent from './CarpentryJobsPage';
import PaintingJobsPageComponent from './PaintingJobsPage';
import UpholsteryPageComponent from './UpholsteryPage';

const modulePromises = new WeakMap();

function wait(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/** Same import promise for lazy(), preload, and drawer prefetch (avoids duplicate / racing loads). */
function importRouteModule(factory, retriesLeft = 2) {
  const cached = modulePromises.get(factory);
  if (cached) return cached;

  const attempt = (left) => factory().catch(async (err) => {
    if (left <= 0) throw err;
    await wait(400);
    return attempt(left - 1);
  });

  const promise = attempt(retriesLeft);
  modulePromises.set(factory, promise);
  promise.catch(() => {
    if (modulePromises.get(factory) === promise) {
      modulePromises.delete(factory);
    }
  });
  return promise;
}

/** Attach .preload for drawer hover prefetch (same chunk as lazy()). */
function lazyRoute(factory) {
  const load = () => importRouteModule(factory).then((mod) => {
    if (mod?.default == null) {
      throw new Error(`Route chunk missing default export (${String(factory)})`);
    }
    return mod;
  });
  const Component = lazy(load);
  Component.preload = load;
  return Component;
}

export const WarehouseTransfer = lazyRoute(() => import('./WarehouseTransfer'));
export const WarehouseTransferSummary = lazyRoute(() => import('./WarehouseTransferSummary'));
export const WarehouseDeliveries = lazyRoute(() => import('./WarehouseDeliveries'));
export const WarehouseReturns = lazyRoute(() => import('./WarehouseReturns'));
export const WarehouseReturnsTrackage = lazyRoute(() => import('./WarehouseReturnsTrackage'));
export const WarehouseStorage = lazyRoute(() => import('./WarehouseStorage'));
export const WarehouseDeliveriesAdmin = lazyRoute(() => import('./WarehouseDeliveriesAdmin'));
export const SentDeliveriesPage = lazyRoute(() => import('./SentDeliveriesPage'));
export const FulfillmentFloor1DeliveryPage = lazyRoute(() => import('./FulfillmentFloor1DeliveryPage'));
export const WarehouseRepairsAdmin = lazyRoute(() => import('./WarehouseRepairsAdmin'));
export const WarehouseSalesStorageAdmin = lazyRoute(() => import('./WarehouseSalesStorageAdmin'));
export const WarehouseDeliveryDriversPage = lazyRoute(() => import('./WarehouseDeliveryDriversPage'));
export const WarehouseProductionPresetsPage = lazyRoute(() => import('./WarehouseProductionPresetsPage'));
export const WarehouseLabelSettingsPage = lazyRoute(() => import('./WarehouseLabelSettingsPage'));
export const KitweProductsPage = lazyRoute(() => import('./KitweProductsPage'));
export const KitweSetsPage = lazyRoute(() => import('./KitweSetsPage'));
/** Eager-loaded: factory tablets must not depend on a lazy chunk for stock moves. */
export const LusakaTransfers = LusakaTransfersPage;
export const LoginPage = lazyRoute(() => import('./LoginPage'));
export const Dashboard = lazyRoute(() => import('./Dashboard'));
export const Products = lazyRoute(() => import('./Products'));
export const Customers = lazyRoute(() => import('./Customers'));
export const SalesReportMobile = lazyRoute(() => import('./SalesReportMobile'));
export const SalesReport = lazyRoute(() => import('./SalesReport'));
export const TransfersReport = lazyRoute(() => import('./TransfersReport'));
export const Quotationer = lazyRoute(() => import('./Quotationer'));
export const LaybyManagement = lazyRoute(() => import('./LaybyManagement'));
export const LaybyManagementMobile = lazyRoute(() => import('./LaybyManagementMobile'));
export const CompanySettings = lazyRoute(() => import('./CompanySettings'));
export const POS = lazyRoute(() => import('./POS'));
export const POSMobile = lazyRoute(() => import('./POSMobile'));
export const LedgerMobile = lazyRoute(() => import('./LedgerMobile'));
export const StockReportMobile = lazyRoute(() => import('./StockReportMobile'));
export const StockReportMobileLocked = lazyRoute(() => import('./StockReportMobileLocked'));
export const LusakaStockDisplay = lazyRoute(() => import('./LusakaStockDisplay'));
export const StockApp = lazyRoute(() => import('./StockApp'));
export const PriceLabels = lazyRoute(() => import('./PriceLabels'));
export const PriceLabelMobile = lazyRoute(() => import('./PriceLabelMobile'));
export const Sets = lazyRoute(() => import('./Sets'));
export const EditSet = lazyRoute(() => import('./EditSet'));
export const Categories = lazyRoute(() => import('./Categories'));
export const StocktakeControlPage = lazyRoute(() => import('./StocktakeControlPage'));
export const StocktakeAggregationPage = lazyRoute(() => import('./StocktakeAggregationPage'));
export const StocktakeCountRoute = lazyRoute(() => import('./StocktakeCountRoute'));
export const ProductsListPage = lazyRoute(() => import('./ProductsListPage'));
export const ProductLocationBulkPage = lazyRoute(() => import('./ProductLocationBulkPage'));
export const WarehouseProductsPage = lazyRoute(() => import('./WarehouseProductsPage'));
export const WarehousePacketsPage = lazyRoute(() => import('./WarehousePacketsPage'));
export const WarehouseProductEditPage = lazyRoute(() => import('./WarehouseProductEditPage'));
export const WarehouseProductTransferPage = lazyRoute(() => import('./WarehouseProductTransferPage'));
export const WarehousePacketEditPage = lazyRoute(() => import('./WarehousePacketEditPage'));
export const ProductionAdminPage = lazyRoute(() => import('./ProductionAdminPage'));
/** Eager-loaded: production catalog pages (avoid lazy chunk/HMR undefined default). */
export const CarpentryPage = CarpentryPageComponent;
export const CarpentryJobsPage = CarpentryJobsPageComponent;
export const PaintingJobsPage = PaintingJobsPageComponent;
export const UpholsteryPage = UpholsteryPageComponent;
CarpentryPage.preload = () => Promise.resolve({ default: CarpentryPageComponent });
CarpentryJobsPage.preload = () => Promise.resolve({ default: CarpentryJobsPageComponent });
PaintingJobsPage.preload = () => Promise.resolve({ default: PaintingJobsPageComponent });
UpholsteryPage.preload = () => Promise.resolve({ default: UpholsteryPageComponent });

export const UpholsteryTimerPage = lazyRoute(() => import('./UpholsteryTimerPage'));
export const WarehouseFloor2Page = lazyRoute(() => import('./WarehouseFloor2Page'));
export const CarpentryWarehouseStockPage = lazyRoute(() => import('./CarpentryWarehouseStockPage'));
export const MaterialsUomPage = lazyRoute(() => import('./MaterialsUomPage'));
export const ProductionReport = lazyRoute(() => import('./ProductionReport'));
export const CarpentryProductionReportPage = lazyRoute(() => import('./CarpentryProductionReportPage'));
export const PaintingReportPage = lazyRoute(() => import('./PaintingReportPage'));
export const RepairReportPage = lazyRoute(() => import('./RepairReportPage'));
export const WarehouseFloorsHubPage = lazyRoute(() => import('./hubs/WarehouseFloorsHubPage'));
export const WarehouseStoreroomsHubPage = lazyRoute(() => import('./hubs/WarehouseStoreroomsHubPage'));
export const ProductionWorkspaceHubPage = lazyRoute(() => import('./hubs/ProductionWorkspaceHubPage'));
export const ProductionCatalogsHubPage = lazyRoute(() => import('./hubs/ProductionCatalogsHubPage'));
export const ProductionJobsHubPage = lazyRoute(() => import('./hubs/ProductionJobsHubPage'));
export const ProductionIntakeHubPage = lazyRoute(() => import('./hubs/ProductionIntakeHubPage'));
export const OnSiteMeasurementsHubPage = lazyRoute(() => import('./OnSiteMeasurementsHubPage'));
export const ReportsHubPage = lazyRoute(() => import('./hubs/ReportsHubPage'));
export const StockHistoryPage = lazyRoute(() => import('./StockHistoryPage'));
export const ZeroStockLocationReset = lazyRoute(() => import('./ZeroStockLocationReset'));
export const AllSales = lazyRoute(() => import('./AllSales'));
export const Reversal = lazyRoute(() => import('./Reversal'));
export const IncompleteMobileLocked = lazyRoute(() => import('./IncompleteMobileLocked'));
export const QuotesBoard = lazyRoute(() => import('./QuotesBoard.js'));
export const ShowroomOrdersBoard = lazyRoute(() => import('./ShowroomOrdersBoard.js'));
export const ShowroomOrderCreate = lazyRoute(() => import('./ShowroomOrderCreate.js'));
export const HassanFloor2Page = lazyRoute(() => import('./HassanFloor2Page.js'));
export const HassanFarmPage = lazyRoute(() => import('./HassanFarmPage.js'));
export const AluminumMeasurementsPage = lazyRoute(() => import('./AluminumMeasurementsPage.js'));
export const HassanOrderCreatePage = lazyRoute(() => import('./HassanOrderCreatePage.js'));
export const UserActivityLog = lazyRoute(() => import('./UserActivityLog'));
export const UserAccessManagement = lazyRoute(() => import('./UserAccessManagement'));
/** Nav route → dynamic import (for prefetch on drawer hover). Uses each page's lazy preload for one shared chunk promise. */
export const routePreloadByPath = {
  '/dashboard': () => Dashboard.preload(),
  '/production': () => ProductionAdminPage.preload(),
  '/kitwe-products': () => KitweProductsPage.preload(),
  '/warehouse-floors': () => WarehouseFloorsHubPage.preload(),
  '/warehouse-storerooms': () => WarehouseStoreroomsHubPage.preload(),
  '/production-workspace': () => ProductionWorkspaceHubPage.preload(),
  '/production-catalogs': () => ProductionCatalogsHubPage.preload(),
  '/production-jobs': () => ProductionJobsHubPage.preload(),
  '/production-intake': () => ProductionIntakeHubPage.preload(),
  '/on-site-measurements': () => OnSiteMeasurementsHubPage.preload(),
  '/reports': () => ReportsHubPage.preload(),
  '/warehouse-products': () => WarehouseFloorsHubPage.preload(),
  '/upholstery': () => UpholsteryPage.preload(),
  '/carpentry-jobs': () => CarpentryJobsPage.preload(),
  '/painting-jobs': () => PaintingJobsPage.preload(),
  '/upholstery-timer': () => UpholsteryTimerPage.preload(),
  '/carpentry': () => CarpentryPage.preload(),
  '/warehouse-floor-2': () => WarehouseFloor2Page.preload(),
  '/carpentry-warehouse/1': () => CarpentryWarehouseStockPage.preload(),
  '/materials-uom': () => MaterialsUomPage.preload(),
  '/categories': () => Categories.preload(),
  '/reversal': () => Reversal.preload(),
  '/warehouse-delivery-drivers': () => WarehouseDeliveryDriversPage.preload(),
  '/warehouse-production-presets': () => WarehouseProductionPresetsPage.preload(),
  '/warehouse-label-settings': () => WarehouseLabelSettingsPage.preload(),
  '/warehouse-deliveries-admin': () => WarehouseDeliveriesAdmin.preload(),
  '/warehouse-sent-deliveries': () => SentDeliveriesPage.preload(),
  '/warehouse-repairs-admin': () => WarehouseRepairsAdmin.preload(),
  '/warehouse-products/sales-storage': () => WarehouseProductsPage.preload(),
  '/warehouse-products/sets': () => WarehouseProductsPage.preload(),
  '/warehouse-products/incomplete': () => WarehouseProductsPage.preload(),
  '/warehouse-products/uncategorized': () => WarehouseProductsPage.preload(),
  '/warehouse-sales-storage-admin': () => WarehouseSalesStorageAdmin.preload(),
  '/customers': () => Customers.preload(),
  '/all-sales': () => AllSales.preload(),
  '/pos': () => POS.preload(),
  '/layby-management': () => LaybyManagement.preload(),
  '/quotes-board': () => QuotesBoard.preload(),
  '/orders': () => QuotesBoard.preload(),
  '/orders/create': () => HassanOrderCreatePage.preload(),
  '/factory-orders': () => QuotesBoard.preload(),
  '/showroom-orders': () => ShowroomOrdersBoard.preload(),
  '/showroom-orders/create': () => ShowroomOrderCreate.preload(),
  '/hassan-floor-2': () => HassanFloor2Page.preload(),
  '/hassan-farm': () => HassanFarmPage.preload(),
  '/ledger-mobile': () => LedgerMobile.preload(),
  '/products-list': () => ProductsListPage.preload(),
  '/stock-history': () => StockHistoryPage.preload(),
  '/price-labels': () => PriceLabels.preload(),
  '/stocktake': () => Promise.all([
    StocktakeControlPage.preload(),
    StocktakeAggregationPage.preload(),
  ]),
  '/stocktake/aggregation': () => Promise.all([
    StocktakeControlPage.preload(),
    StocktakeAggregationPage.preload(),
  ]),
  '/transfers': () => Promise.resolve({ default: LusakaTransfersPage }),
  '/All-Transfers': () => WarehouseTransfer.preload(),
  '/All-Transfers-summary': () => WarehouseTransferSummary.preload(),
  '/sales-report': () => SalesReport.preload(),
  '/transfers-report': () => TransfersReport.preload(),
  '/production-report': () => ProductionReport.preload(),
  '/carpentry-production-report': () => CarpentryProductionReportPage.preload(),
  '/painting-report': () => PaintingReportPage.preload(),
  '/repair-report': () => RepairReportPage.preload(),
  '/user-activity': () => UserActivityLog.preload(),
  '/user-access': () => UserAccessManagement.preload(),
  '/products-list/locations': () => ProductLocationBulkPage.preload(),
  '/sets': () => Sets.preload(),
  '/products': () => Products.preload(),
  '/warehouse-products/packets': () => WarehousePacketsPage.preload(),
  '/kitwe-products/sets': () => KitweSetsPage.preload(),
};

function scheduleIdleWork(fn) {
  if (typeof window === 'undefined') return;
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => fn(), { timeout: 4000 });
    return;
  }
  setTimeout(fn, 120);
}

/** Warm lazy chunks for sidebar routes when the browser is idle (smooth first click). */
export function prefetchNavRoutesOnIdle(paths, { batchSize = 2, gapMs = 40 } = {}) {
  if (typeof window === 'undefined') return;
  // Local webpack-dev-server 404s in-flight chunks (HTML body) while compiling;
  // idle prefetch of the whole sidebar then poisons React.lazy with ChunkLoadError.
  if (process.env.NODE_ENV !== 'production') return;
  const list = [...new Set((paths || [])
    .map((p) => String(p || '').split('?')[0].toLowerCase())
    .filter(Boolean))];
  if (!list.length) return;

  let index = 0;
  const pump = () => {
    const end = Math.min(list.length, index + batchSize);
    for (; index < end; index += 1) {
      preloadAppRoute(list[index]);
    }
    if (index < list.length) {
      setTimeout(() => scheduleIdleWork(pump), gapMs);
    }
  };

  scheduleIdleWork(pump);
}

export function preloadAppRoute(path) {
  const key = String(path || '').split('?')[0].toLowerCase();
  const fn = routePreloadByPath[key];
  if (!fn) return;
  try {
    const result = fn();
    if (result && typeof result.catch === 'function') {
      result.catch(() => {});
    }
  } catch {
    /* ignore prefetch errors */
  }
}