import React, { useMemo } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import PortalHubBar from '../components/PortalHubBar';
import WarehouseCatalogViewToggle from '../components/WarehouseCatalogViewToggle';
import WarehouseCatalogCreateActions from '../components/WarehouseCatalogCreateActions';
import { canManageCatalog, getCurrentUser } from '../accessControl';
import { useAuthProfileMobileGrant } from '../hooks/useAuthProfileMobileGrant';
import {
  isCatalogLocationStockIncreaseAllowed,
  isWarehouseCatalogAddProductAllowed,
} from '../mobile/mobileAccessManifest';
import { usePortalHubView } from '../hooks/usePortalHubView';
import { warehouseCatalogViewFromPath } from '../utils/routeSuspenseKey';
import WarehouseProductsPage from '../WarehouseProductsPage';
import WarehouseFloor2Page from '../WarehouseFloor2Page';
import FarmWarehouse1Page from '../FarmWarehouse1Page';
import { FARM_GROUP_WAREHOUSE_DEFS } from '../constants/farmWarehouseLocations';

const FLOOR_OPTIONS = [
  { value: '1', label: 'Floor 1' },
  { value: '2', label: 'Floor 2' },
  ...FARM_GROUP_WAREHOUSE_DEFS.map((d) => ({ value: d.key, label: d.label })),
];

const FARM_GROUP_FLOOR_KEYS = new Set(FARM_GROUP_WAREHOUSE_DEFS.map((d) => d.key));

export default function WarehouseFloorsHubPage() {
  const [floor, setFloor] = usePortalHubView('floor', FLOOR_OPTIONS, '1');
  const location = useLocation();
  const catalogView = warehouseCatalogViewFromPath(location.pathname, location.search);
  const isSalesStorageView = catalogView === 'sales-storage';
  const sessionUser = useMemo(() => getCurrentUser(), []);
  const canManage = useMemo(() => canManageCatalog(sessionUser), [sessionUser]);
  const { grant } = useAuthProfileMobileGrant();
  const canAddProduct = canManage || isWarehouseCatalogAddProductAllowed(grant);
  const canAddFarmProduct = canManage || isCatalogLocationStockIncreaseAllowed(
    grant,
    'warehouse_farm_1',
    sessionUser?.email,
  );

  if (floor === '1') {
    return (
      <div className="portal-hub-page">
        <div className="portal-hub-page__chrome page-header-row">
          <PortalHubBar
            title="Warehouses"
            viewLabel="View"
            viewValue={floor}
            viewOptions={FLOOR_OPTIONS}
            onViewChange={setFloor}
          >
            <div className="warehouse-hub-catalog-bar">
              <label className="portal-hub-bar__select-wrap warehouse-hub-catalog-bar__view">
                <span className="portal-hub-bar__select-label">View</span>
                <WarehouseCatalogViewToggle />
              </label>
              <WarehouseCatalogCreateActions
                canManage={canManage}
                canAddProduct={canAddProduct}
                hidden={isSalesStorageView}
                floor="1"
              />
            </div>
          </PortalHubBar>
        </div>
        <WarehouseProductsPage embedInHub />
      </div>
    );
  }

  if (floor === '2') {
    return (
      <div className="portal-hub-page">
        <div className="portal-hub-page__chrome page-header-row">
          <PortalHubBar
            title="Warehouses"
            viewLabel="View"
            viewValue={floor}
            viewOptions={FLOOR_OPTIONS}
            onViewChange={setFloor}
          >
            <WarehouseCatalogCreateActions
              canManage={canManage}
              canAddProduct={canAddProduct}
              createPortal="warehouse-floor-2"
              returnTo="/warehouse-floors?floor=2"
              floor="2"
            />
          </PortalHubBar>
        </div>
        <WarehouseFloor2Page embedInHub />
      </div>
    );
  }

  if (FARM_GROUP_FLOOR_KEYS.has(floor)) {
    const warehouseLabel = FARM_GROUP_WAREHOUSE_DEFS.find((d) => d.key === floor)?.label || 'Farm';
    return (
      <div className="portal-hub-page">
        <div className="portal-hub-page__chrome page-header-row">
          <PortalHubBar
            title="Warehouses"
            viewLabel="View"
            viewValue={floor}
            viewOptions={FLOOR_OPTIONS}
            onViewChange={setFloor}
          >
            <WarehouseCatalogCreateActions
              canManage={canManage}
              canAddProduct={canAddFarmProduct}
              createPortal="warehouse-farm-1"
              returnTo={`/warehouse-floors?floor=${encodeURIComponent(floor)}`}
              floor="farm"
              productOnly
            />
          </PortalHubBar>
        </div>
        <FarmWarehouse1Page
          embedInHub
          warehouseKey={floor}
          pageTitle={warehouseLabel}
          pageSubtitle={`${warehouseLabel} uses the same products and SKUs as Farm, PEP, Lubambe, Factory, and Aluminium Warehouse. Quantity here is this warehouse only.`}
        />
      </div>
    );
  }

  return <Navigate to="/warehouse-floors?floor=1" replace />;
}
