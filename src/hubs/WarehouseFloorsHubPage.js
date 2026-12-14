import React, { useMemo } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import PortalHubBar from '../components/PortalHubBar';
import WarehouseCatalogCreateActions from '../components/WarehouseCatalogCreateActions';
import { canManageCatalog, getCurrentUser } from '../accessControl';
import { useAuthProfileMobileGrant } from '../hooks/useAuthProfileMobileGrant';
import {
  isCatalogLocationStockIncreaseAllowed,
  isWarehouseCatalogAddProductAllowed,
} from '../mobile/mobileAccessManifest';
import { warehouseCatalogViewFromPath } from '../utils/routeSuspenseKey';
import WarehouseProductsPage from '../WarehouseProductsPage';
import FarmWarehouse1Page from '../FarmWarehouse1Page';
import { FARM_GROUP_WAREHOUSE_DEFS } from '../constants/farmWarehouseLocations';

const SECTION_OPTIONS = [
  { value: 'floors', label: 'Floors' },
  { value: 'warehouses', label: 'Warehouses' },
];

const FARM_GROUP_FLOOR_KEYS = new Set(FARM_GROUP_WAREHOUSE_DEFS.map((d) => d.key));

function sectionFromFloorParam(floor) {
  const raw = String(floor || '1').trim().toLowerCase();
  if (raw === 'all' || FARM_GROUP_FLOOR_KEYS.has(raw)) return 'warehouses';
  return 'floors';
}

export default function WarehouseFloorsHubPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const floor = String(searchParams.get('floor') || '1').trim() || '1';
  const section = sectionFromFloorParam(floor);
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

  const setSection = (next) => {
    const params = new URLSearchParams(searchParams);
    params.set('floor', next === 'warehouses' ? 'all' : '1');
    setSearchParams(params, { replace: true });
  };

  if (section === 'warehouses') {
    const isAll = floor === 'all';
    const farmDef = FARM_GROUP_WAREHOUSE_DEFS.find((d) => d.key === String(floor || '').toLowerCase());
    const warehouseTitle = isAll ? 'Warehouses' : (farmDef?.label || farmDef?.name || 'Warehouses');
    return (
      <div className="portal-hub-page warehouse-floors-hub">
        <div className="portal-hub-page__chrome page-header-row">
          <PortalHubBar
            title={warehouseTitle}
            viewLabel="View"
            viewValue="warehouses"
            viewOptions={SECTION_OPTIONS}
            onViewChange={setSection}
          >
            <WarehouseCatalogCreateActions
              canManage={canManage}
              canAddProduct={canAddFarmProduct}
              createPortal="warehouse-farm-1"
              returnTo={`/warehouse-floors?floor=${encodeURIComponent(floor)}`}
              warehouseKey={isAll ? '' : floor}
              floor="farm"
              productOnly
              compact
            />
          </PortalHubBar>
        </div>
        <FarmWarehouse1Page
          embedInHub
          warehouseKey={isAll ? 'all' : floor}
          pageTitle=""
          pageSubtitle=""
        />
      </div>
    );
  }

  return (
    <div className="portal-hub-page warehouse-floors-hub">
      <div className="portal-hub-page__chrome page-header-row">
        <PortalHubBar
          title={
            String(floor) === '2'
              ? 'Floor 2'
              : (String(floor).toLowerCase() === 'floors' ? 'Floors' : 'Floor 1')
          }
          viewLabel="View"
          viewValue="floors"
          viewOptions={SECTION_OPTIONS}
          onViewChange={setSection}
        >
          <WarehouseCatalogCreateActions
            canManage={canManage}
            canAddProduct={canAddProduct}
            hidden={isSalesStorageView}
            compact
            createPortal={String(floor) === '2' ? 'warehouse-floor-2' : 'warehouse-floor-1'}
            returnTo={`/warehouse-floors?floor=${encodeURIComponent(floor)}`}
            floor={String(floor) === '2' ? '2' : '1'}
          />
        </PortalHubBar>
      </div>
      <WarehouseProductsPage
        embedInHub
        initialFloorFilter={String(floor) === '2' ? 'floor2' : (String(floor).toLowerCase() === 'floors' ? 'all' : 'floor1')}
      />
    </div>
  );
}
