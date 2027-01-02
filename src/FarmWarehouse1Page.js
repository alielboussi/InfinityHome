import { orderLabelBatch } from './utils/warehouseLabelOrder.js';
import { orderedStockGroups, compareVariants } from './utils/warehouseCatalogOrder';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import db from './dataClient';
import './kitwe-catalog-page.css';
import { canManageCatalog, getCurrentUser } from './accessControl';
import { useAuthProfileMobileGrant } from './hooks/useAuthProfileMobileGrant';
import {
  isCatalogLocationPhotoUploadAllowed,
  isCatalogLocationStockIncreaseAllowed,
} from './mobile/mobileAccessManifest';
import WarehouseFloor2WipThumbnail from './components/WarehouseFloor2WipThumbnail';
import { mergeWarehouseFloor2WipImageMetadata } from './utils/warehouseFloor2WipImage';
import { mergeAssemblyMetadataPreservingStoreroomPackaging } from './utils/storeroomPackaging';
import {
  farmCatalogMetadata,
  farmImageUrl,
  isFarmCatalogAssembly,
  isFarmProductListedAtWarehouse,
} from './utils/farmWarehouseCatalogView';
import { isWarehouseSetAssembly } from './utils/warehouseCatalogHierarchy';
import { shouldShowFarmWarehouseSetAwareRow } from './utils/farmWarehouseSetDisplay';
import {
  assembliesWithMatchingSkuFromList,
  overlaySkuFamilyIdentity,
  resolveSkuFamilyFloor2ImageAssembly,
  warehouseSkuFamilyFloor2ImageUrl,
} from './utils/warehouseSkuFamilyIdentity';
import {
  fetchCarpentryCatalog,
  fetchFarmCatalogList,
  getCachedCarpentryCatalog,
  getCachedFarmCatalogList,
  invalidateFarmCatalogList,
  postSetFarmProductStock,
  postSetFarmProductName,
  postSetFarmDeliveryRoutes,
} from './services/carpentryCatalogApi';
import { deleteWarehouseAssembly, duplicateFarmCatalogAssembly } from './services/warehouseCatalog';
import {
  FARM_GROUP_WAREHOUSE_DEFS,
  listFarmGroupWarehouseLocations,
  resolveFarmWarehouse1Location,
} from './constants/farmWarehouseLocations';
import { resolveWarehouseFloor2Location } from './constants/warehouseFloorLocations';
import { buildFarmWarehouseCandidates } from './utils/farmWarehouseCatalogView';
import {
  dimensionQtyLinesForVariants,
  groupStockRowsByProductSku,
  sumVariantQty,
  withLabelPrintDimensionOptions,
} from './utils/warehouseSkuDimensionVariants';
import {
  getCachedProductionPortalSnapshot,
  invalidateProductionPortalSnapshotCache,
} from './utils/loadProductionPortalCatalogInputs';
import WarehouseProductionLabelPrintDialog, {
  WarehouseLabelPrintIconButton,
} from './components/WarehouseProductionLabelPrintDialog';
import WarehouseCatalogBulkLabelDialog from './components/WarehouseCatalogBulkLabelDialog';
import { WarehouseBulkLabelSelectCheckbox } from './components/WarehouseCatalogBulkLabelToolbar';
import {
  addBulkLabelIds,
  readBulkLabelSelection,
  removeBulkLabelIds,
  writeBulkLabelSelection,
} from './utils/warehouseBulkLabelSelection';
import { printWarehouseProductionLabel } from './services/warehouseProductionApi';
import { FaTag } from 'react-icons/fa';
import { isWarehouseCatalogLabelPrintAllowed } from './mobile/mobileAccessManifest';
import { buildPacketsByAssembly } from './utils/warehouseAssemblyPacketPool';
import { warehouseLabelPrintItemFromRow } from './utils/warehouseRowLabelPrint';
import {
  normalizeFarmCatalogNumber,
  readFarmCatalogNumber,
} from './utils/farmBoardCatalogNumber';
import {
  FARM_DELIVERY_ROUTE_KEYS,
  FARM_DELIVERY_ROUTE_LABELS,
  farmProductHasNoDeliveryRoutes,
  normalizeFarmDeliveryRoutes,
  readFarmDeliveryRoutes,
} from './utils/farmDeliveryRoutes';
import WarehouseAssemblyInlineSpecs from './components/WarehouseAssemblyInlineSpecs';
import {
  farmBoxesToFinishedUnits,
  farmInventoryBoxCount,
  farmDimensionVolumeQty,
  resolveFarmUnitsPerCarton,
} from './utils/farmBoxStock';
import WarehouseBoxedStockPanel from './components/WarehouseBoxedStockPanel';
import WarehouseAssemblyCategoryDialog from './components/WarehouseAssemblyCategoryDialog';
import FarmWarehouseFootprintPanel from './components/FarmWarehouseFootprintPanel';
import FarmWarehouseFootprintAllSummary from './components/FarmWarehouseFootprintAllSummary';
import {
  readWarehouseFootprintCapacityM3,
  sumFarmWarehouseStockVolumeM3,
  warehouseUtilizationPercent,
} from './utils/farmWarehouseFootprint';

const UNCATEGORIZED_FILTER = '__uncategorized__';

function assemblyMatchesCategoryFilter(asm, categoryFilter) {
  if (!categoryFilter) return true;
  const id = String(asm?.category_id || '').trim();
  if (categoryFilter === UNCATEGORIZED_FILTER) return !id;
  return id === String(categoryFilter);
}

function farmOnHandQty(row) {
  return Math.max(0, Math.floor(Number(row?.farm_qty ?? row?.quantity) || 0));
}

function qtyAtLocation(row, locId) {
  const lid = String(locId || '').trim();
  if (row?.set_component === true) {
    const leftover = lid
      ? Math.max(0, Math.floor(Number(row?.leftover_by_location?.[lid]) || 0))
      : Object.values(row?.leftover_by_location || {}).reduce(
        (sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)),
        0,
      );
    return leftover;
  }
  const mapped = lid ? Math.max(0, Math.floor(Number(row?.qty_by_location?.[lid]) || 0)) : 0;
  if (mapped > 0) return mapped;
  if (!lid || lid === 'farm') return farmOnHandQty(row);
  return mapped;
}

function grandOnHandQty(row) {
  const byLoc = row?.qty_by_location;
  if (byLoc && typeof byLoc === 'object') {
    return Object.values(byLoc).reduce((sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)), 0);
  }
  return Math.max(0, Math.floor(Number(row?.grand_qty ?? row?.farm_qty ?? row?.quantity) || 0));
}

function buildAssemblyMapFromCatalog(catalog) {
  const map = new Map();
  const snap = getCachedProductionPortalSnapshot();
  (snap?.assemblies || []).forEach((a) => {
    if (a?.id) map.set(String(a.id), a);
  });
  (catalog?.candidates || []).forEach((c) => {
    if (c?.id && !map.has(String(c.id))) map.set(String(c.id), c);
  });
  return map;
}

export default function FarmWarehouse1Page({
  pageTitle = 'Farm',
  pageSubtitle = 'Farm catalog products for this warehouse. Same SKUs as PEP, Lubambe, Factory, and Exterior Room.',
  embedInHub = false,
  readOnly = false,
  warehouseKey = 'farm',
} = {}) {
  const navigate = useNavigate();
  const routeLocation = useLocation();
  const rawWarehouseKey = String(warehouseKey || 'farm').trim().toLowerCase() || 'farm';
  const isAllWarehouses = rawWarehouseKey === 'all';
  const activeWarehouseKey = isAllWarehouses ? 'all' : rawWarehouseKey;
  const [qtyZeroFilter, setQtyZeroFilter] = useState(false);
  const qtyZeroActive = qtyZeroFilter && isAllWarehouses;
  const initialCatalog = useMemo(() => getCachedCarpentryCatalog(), []);
  const [loading, setLoading] = useState(!initialCatalog);
  const [error, setError] = useState('');
  const [rows, setRows] = useState([]);
  const [farmSetComponentIds, setFarmSetComponentIds] = useState(() => new Set());
  const [assemblyById, setAssemblyById] = useState(() => buildAssemblyMapFromCatalog(initialCatalog));
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [unroutedFilter, setUnroutedFilter] = useState(false);
  const [categories, setCategories] = useState(() => initialCatalog?.categories || []);
  const [stockEditById, setStockEditById] = useState({});
  const [catalogEditById, setCatalogEditById] = useState({});
  const [routeEditById, setRouteEditById] = useState({});
  const [busyId, setBusyId] = useState('');
  const sessionUser = useMemo(() => getCurrentUser(), []);
  const canManage = useMemo(() => canManageCatalog(sessionUser), [sessionUser]);
  const { grant } = useAuthProfileMobileGrant();
  const canIncreaseFarmStock = !readOnly && (
    canManage || isCatalogLocationStockIncreaseAllowed(
      grant,
      'warehouse_farm_1',
      sessionUser?.email,
    )
  );
  const canEditWipPhoto = !readOnly && (
    canManage || isCatalogLocationPhotoUploadAllowed(
      grant,
      'warehouse_farm_1',
      sessionUser?.email,
    )
  );
  const canPrintLabels = !readOnly && (
    canManage || isWarehouseCatalogLabelPrintAllowed(grant, sessionUser?.email)
  );
  const showFarmActions = !readOnly && (canIncreaseFarmStock || canPrintLabels);
  const canRenameFarmProduct = canIncreaseFarmStock;
  const [labelPrintItem, setLabelPrintItem] = useState(null);
  const [bulkLabelOpen, setBulkLabelOpen] = useState(false);
  const [bulkLabelBusy, setBulkLabelBusy] = useState(false);
  const farmBulkStorageKey = `farm:${activeWarehouseKey || 'farm'}`;
  const [bulkLabelSelected, setBulkLabelSelected] = useState(
    () => readBulkLabelSelection(`farm:${activeWarehouseKey || 'farm'}`),
  );
  const [warehouses, setWarehouses] = useState(() =>
    FARM_GROUP_WAREHOUSE_DEFS.map((d) => ({ id: d.key, name: d.name, label: d.label, key: d.key })),
  );
  const [pinnedAssemblyIds, setPinnedAssemblyIds] = useState(() => new Set());
  const [categoryDialogAssembly, setCategoryDialogAssembly] = useState(null);
  const [nameEdit, setNameEdit] = useState(null);
  const nameInputRef = useRef(null);
  const nameDraftRef = useRef('');
  const nameSaveLockRef = useRef(false);
  const rowSaveLockRef = useRef(false);
  const farmDupLockRef = useRef(false);
  const liveAssemblyPatchRef = useRef(new Map());
  const liveQtyByLocRef = useRef(new Map());
  const pinnedAssemblyIdsRef = useRef(new Set());

  const patchFarmAssemblyLocal = useCallback((assemblyId, patch) => {
    const id = String(assemblyId || '').trim();
    if (!id || !patch || typeof patch !== 'object') return;
    const prevPatch = liveAssemblyPatchRef.current.get(id) || {};
    liveAssemblyPatchRef.current.set(id, { ...prevPatch, ...patch });
    setAssemblyById((prev) => {
      const next = new Map(prev);
      const existing = next.get(id) || { id };
      next.set(id, { ...existing, ...patch });
      return next;
    });
    setRows((prev) => prev.map((item) => (
      String(item.assembly_id || item.id) === id ? { ...item, ...patch } : item
    )));
  }, []);

  const patchSkuFamilyAcrossLocal = useCallback((assemblyId, patch) => {
    const id = String(assemblyId || '').trim();
    if (!id) return;
    patchFarmAssemblyLocal(id, patch);
    const asm = assemblyById.get(id);
    assembliesWithMatchingSkuFromList([...assemblyById.values()], asm?.family_sku).forEach((peer) => {
      if (String(peer.id) !== id) patchFarmAssemblyLocal(peer.id, patch);
    });
  }, [assemblyById, patchFarmAssemblyLocal]);

  const packetsByAssembly = useMemo(() => {
    const snap = getCachedProductionPortalSnapshot();
    if (!snap?.assemblyPackets || !snap?.packets) return new Map();
    return buildPacketsByAssembly(snap.assemblyPackets, snap.packets);
  }, []);

  const openRowLabelPrint = useCallback((assembly, qty, variants, qtyFor) => {
    const pktList = packetsByAssembly.get(String(assembly?.id)) || [];
    const item = warehouseLabelPrintItemFromRow(assembly, qty, {
      pktList,
      photoFloor: 'floor2',
    });
    if (!item) {
      setError('Name and SKU are required to print a label.');
      return;
    }
    setError('');
    setLabelPrintItem(withLabelPrintDimensionOptions(item, variants, qtyFor));
  }, [packetsByAssembly]);

  const activeWarehouse = useMemo(() => {
    if (isAllWarehouses) {
      return { id: '', key: 'all', label: 'All', name: 'All warehouses' };
    }
    const hit = warehouses.find((w) => String(w.key || '').toLowerCase() === activeWarehouseKey);
    if (hit?.id) return hit;
    const def = FARM_GROUP_WAREHOUSE_DEFS.find((d) => d.key === activeWarehouseKey);
    return {
      id: '',
      key: activeWarehouseKey,
      label: def?.label || pageTitle || 'Farm',
      name: def?.name || def?.label || 'Farm',
    };
  }, [warehouses, activeWarehouseKey, pageTitle, isAllWarehouses]);

  const farmLocationId = useMemo(
    () => String(warehouses.find((w) => String(w.key || '').toLowerCase() === 'farm')?.id || ''),
    [warehouses],
  );

  const goWarehouseChip = useCallback((key) => {
    const params = new URLSearchParams(routeLocation.search);
    params.set('floor', key || 'all');
    navigate(`/warehouse-floors?${params.toString()}`);
    if (key && key !== 'all') setQtyZeroFilter(false);
  }, [navigate, routeLocation.search]);

  const locationQtyByAssembly = useMemo(() => {
    const map = new Map();
    rows.forEach((row) => {
      const aid = String(row.assembly_id || row.id || '');
      if (!aid) return;
      if (isAllWarehouses) {
        map.set(aid, grandOnHandQty(row));
        return;
      }
      const locQty = qtyAtLocation(row, activeWarehouse.id);
      map.set(
        aid,
        locQty > 0 || activeWarehouseKey !== 'farm' ? locQty : farmOnHandQty(row),
      );
    });
    return map;
  }, [rows, activeWarehouse.id, activeWarehouseKey, isAllWarehouses]);

  const farmStockRows = useMemo(
    () => rows.map((row) => {
      const aid = row.assembly_id || row.id;
      return {
        assembly_id: aid,
        quantity: locationQtyByAssembly.get(String(aid)) || 0,
        farm_qty: farmOnHandQty(row),
        qty_by_location: row.qty_by_location || {},
      };
    }),
    [rows, locationQtyByAssembly],
  );

  const sortedCategories = useMemo(
    () => [...(categories || [])]
      .map((c) => ({ id: String(c.id), name: String(c.name || '').trim() }))
      .filter((c) => c.name)
      .sort((a, b) => a.name.localeCompare(b.name)),
    [categories],
  );

  const categoryName = useMemo(() => {
    const map = new Map((categories || []).map((c) => [String(c.id), c.name]));
    return (id) => {
      if (id == null || id === '') return 'Uncategorized';
      return map.get(String(id)) || 'Uncategorized';
    };
  }, [categories]);

  const stockFamilyGroups = useMemo(
    () => groupStockRowsByProductSku(farmStockRows, assemblyById),
    [farmStockRows, assemblyById],
  );

  const filteredStockFamilyGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const visible = stockFamilyGroups.filter((group) => {
      const aid = String(group.assemblyIds?.[0] || group.rows?.[0]?.assembly_id || '');
      const source = rows.find((r) => String(r.assembly_id || r.id) === aid);
      const listed = pinnedAssemblyIds.has(aid) || isFarmProductListedAtWarehouse(
        source || group.rows?.[0],
        isAllWarehouses ? '' : activeWarehouse.id,
        farmLocationId,
        { qtyZero: qtyZeroActive },
      );
      const asm = assemblyById.get(aid);
      const leftover = isAllWarehouses
        ? Object.values(source?.leftover_by_location || {}).reduce(
          (sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)),
          0,
        )
        : Math.max(0, Math.floor(Number(source?.leftover_by_location?.[activeWarehouse.id]) || 0));
      const setQty = isAllWarehouses
        ? Object.values(source?.set_qty_by_location || source?.qty_by_location || {}).reduce(
          (sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)),
          0,
        )
        : Math.max(0, Math.floor(Number(
          source?.set_qty_by_location?.[activeWarehouse.id]
          ?? source?.qty_by_location?.[activeWarehouse.id],
        ) || 0));
      if (!shouldShowFarmWarehouseSetAwareRow(asm || source, {
        setComponentIds: farmSetComponentIds,
        leftoverQty: leftover,
        setQty,
        searchActive: Boolean(search.trim()),
      })) return false;
      if (!assemblyMatchesCategoryFilter(asm, categoryFilter)) return false;
      const name = String(asm?.name || source?.name || '').toLowerCase();
      const sku = String(asm?.family_sku || source?.family_sku || '').toLowerCase();
      const cat = String(categoryName(asm?.category_id) || '').toLowerCase();
      const matchesSearch = !q
        || String(group.familyBase || '').toLowerCase().includes(q)
        || name.includes(q)
        || sku.includes(q)
        || cat.includes(q);
      if (!matchesSearch) return false;
      if (unroutedFilter) {
        const draft = routeEditById[aid];
        const noRoutes = Array.isArray(draft)
          ? normalizeFarmDeliveryRoutes(draft).length === 0
          : farmProductHasNoDeliveryRoutes({ ...asm, ...source });
        if (!noRoutes) return false;
        return true;
      }
      if (listed) return true;
      return Boolean(q) && !qtyZeroActive;
    });
    const peers = [...assemblyById.values()];
    return orderedStockGroups(visible, assemblyById, (item, group) =>
      overlaySkuFamilyIdentity(item, peers)?.name || group.familyBase);
  }, [
    stockFamilyGroups,
    search,
    assemblyById,
    categoryFilter,
    categoryName,
    rows,
    routeEditById,
    unroutedFilter,
    activeWarehouse.id,
    isAllWarehouses,
    farmLocationId,
    qtyZeroActive,
    pinnedAssemblyIds,
    farmSetComponentIds,
  ]);

  const rowsByAssemblyId = useMemo(() => {
    const map = new Map();
    rows.forEach((row) => {
      const aid = String(row.assembly_id || row.id || '');
      if (aid) map.set(aid, row);
    });
    return map;
  }, [rows]);

  const footprintStockFamilyGroups = useMemo(() => {
    if (isAllWarehouses || !activeWarehouse.id) return [];
    return stockFamilyGroups.filter((group) => {
      const aid = String(group.assemblyIds?.[0] || group.rows?.[0]?.assembly_id || '');
      const source = rows.find((r) => String(r.assembly_id || r.id) === aid);
      return isFarmProductListedAtWarehouse(
        source || group.rows?.[0],
        activeWarehouse.id,
        farmLocationId,
        { qtyZero: false },
      );
    });
  }, [stockFamilyGroups, rows, activeWarehouse.id, isAllWarehouses, farmLocationId]);

  const footprintStockVolume = useMemo(
    () => sumFarmWarehouseStockVolumeM3(footprintStockFamilyGroups, {
      assemblyById,
      rowsByAssemblyId,
      locationQtyByAssembly,
      activeLocationId: activeWarehouse.id,
      isAllWarehouses: false,
    }),
    [
      footprintStockFamilyGroups,
      assemblyById,
      rowsByAssemblyId,
      locationQtyByAssembly,
      activeWarehouse.id,
    ],
  );

  const handleWarehouseFootprintSaved = useCallback((locationId, metadata) => {
    const lid = String(locationId || '');
    invalidateFarmCatalogList();
    invalidateProductionPortalSnapshotCache();
    setWarehouses((prev) => prev.map((w) => (
      String(w.id) === lid ? { ...w, metadata } : w
    )));
  }, []);

  const warehouseFootprintSummaries = useMemo(() => {
    if (!isAllWarehouses || !warehouses.length) return [];
    return warehouses.map((wh) => {
      const groups = stockFamilyGroups.filter((group) => {
        const aid = String(group.assemblyIds?.[0] || group.rows?.[0]?.assembly_id || '');
        const source = rows.find((r) => String(r.assembly_id || r.id) === aid);
        return isFarmProductListedAtWarehouse(
          source || group.rows?.[0],
          wh.id,
          farmLocationId,
          { qtyZero: false },
        );
      });
      const qtyMap = new Map();
      rows.forEach((row) => {
        const aid = String(row.assembly_id || row.id || '');
        if (!aid) return;
        qtyMap.set(aid, qtyAtLocation(row, wh.id));
      });
      const vol = sumFarmWarehouseStockVolumeM3(groups, {
        assemblyById,
        rowsByAssemblyId,
        locationQtyByAssembly: qtyMap,
        isAllWarehouses: false,
      });
      const capacityM3 = readWarehouseFootprintCapacityM3(wh);
      return {
        warehouse: wh,
        stockM3: vol.stockM3,
        capacityM3,
        utilization: warehouseUtilizationPercent(vol.stockM3, capacityM3),
      };
    });
  }, [
    isAllWarehouses,
    warehouses,
    stockFamilyGroups,
    rows,
    farmLocationId,
    assemblyById,
    rowsByAssemblyId,
  ]);

  const farmBulkLabelById = useMemo(() => {
    const map = new Map();
    filteredStockFamilyGroups.forEach((group) => {
      const row = (group.rows || [])[0];
      const aid = String(row?.assembly_id || group.assemblyIds?.[0] || '');
      if (!aid) return;
      const asm = assemblyById.get(aid);
      const source = rows.find((r) => String(r.assembly_id || r.id) === aid) || row || {};
      const locQty = locationQtyByAssembly.get(aid)
        ?? qtyAtLocation(source, activeWarehouse.id);
      const per = resolveFarmUnitsPerCarton(asm || source, [...assemblyById.values()]);
      const stockOnHand = farmInventoryBoxCount(locQty, per);
      map.set(aid, {
        assemblyId: aid,
        name: String(asm?.name || source?.name || group.familyBase || '').trim() || aid,
        sku: String(asm?.family_sku || source?.family_sku || '').trim(),
        stockOnHand,
        defaultCopies: stockOnHand,
        catalogNumber: readFarmCatalogNumber({ ...asm, ...source }),
        photoFloor: 'floor1',
        dimLength: asm?.dim_length ?? source?.dim_length,
        dimWidth: asm?.dim_width ?? source?.dim_width,
        dimHeight: asm?.dim_height ?? source?.dim_height,
      });
    });
    return map;
  }, [filteredStockFamilyGroups, assemblyById, rows, locationQtyByAssembly, activeWarehouse.id]);

  const familyHeaders = useMemo(() => {
    const families = new Map();
    for (const group of filteredStockFamilyGroups) {
      const id = String(group.rows[0]?.assembly_id || '');
      const item = assemblyById.get(id);
      const key = item?.product_group_id || item?.metadata?.product_group_id;
      const name = item?.metadata?.parent_name || item?.parent_name;
      if (!key || !name || !farmBulkLabelById.has(id)) continue;
      if (!families.has(key)) families.set(key, { name, ids: [] });
      families.get(key).ids.push(id);
    }
    return new Map([...families.values()].map((family) => [family.ids[0], family]));
  }, [filteredStockFamilyGroups, assemblyById, farmBulkLabelById]);

  const farmBulkLabelIds = useMemo(
    () => new Set(farmBulkLabelById.keys()),
    [farmBulkLabelById],
  );

  const farmBulkLabelRows = useMemo(() => {
    const list = [];
    bulkLabelSelected.forEach((id) => {
      const key = String(id);
      const fromList = farmBulkLabelById.get(key);
      if (fromList) {
        list.push(fromList);
        return;
      }
      const asm = assemblyById.get(key);
      const source = rowsByAssemblyId.get(key) || {};
      if (!asm && !source.assembly_id && !source.id) return;
      const locQty = locationQtyByAssembly.get(key)
        ?? qtyAtLocation(source, activeWarehouse.id);
      const per = resolveFarmUnitsPerCarton(asm || source, [...assemblyById.values()]);
      const stockOnHand = farmInventoryBoxCount(locQty, per);
      list.push({
        assemblyId: key,
        name: String(asm?.name || source?.name || '').trim() || key,
        sku: String(asm?.family_sku || source?.family_sku || '').trim(),
        stockOnHand,
        defaultCopies: stockOnHand,
        catalogNumber: readFarmCatalogNumber({ ...asm, ...source }),
        photoFloor: 'floor1',
        dimLength: asm?.dim_length ?? source?.dim_length,
        dimWidth: asm?.dim_width ?? source?.dim_width,
        dimHeight: asm?.dim_height ?? source?.dim_height,
      });
    });
    return orderLabelBatch(list,
      (row) => assemblyById.get(row.assemblyId),
      (row) => rowsByAssemblyId.get(row.assemblyId));
  }, [
    bulkLabelSelected,
    farmBulkLabelById,
    assemblyById,
    rowsByAssemblyId,
    locationQtyByAssembly,
    activeWarehouse.id,
  ]);

  const farmBulkAllSelected = farmBulkLabelIds.size > 0
    && [...farmBulkLabelIds].every((id) => bulkLabelSelected.has(id));
  const farmBulkSomeSelected = !farmBulkAllSelected
    && [...farmBulkLabelIds].some((id) => bulkLabelSelected.has(id));

  useEffect(() => {
    setBulkLabelSelected(readBulkLabelSelection(farmBulkStorageKey));
  }, [farmBulkStorageKey]);

  useEffect(() => {
    writeBulkLabelSelection(farmBulkStorageKey, bulkLabelSelected);
  }, [farmBulkStorageKey, bulkLabelSelected]);

  const handleFarmBulkSelectAll = (checked) => {
    setBulkLabelSelected((prev) => (
      checked
        ? addBulkLabelIds(prev, farmBulkLabelIds)
        : removeBulkLabelIds(prev, farmBulkLabelIds)
    ));
  };

  const handleFarmBulkToggleOne = (assemblyId, checked) => {
    const key = String(assemblyId);
    setBulkLabelSelected((prev) => {
      const next = new Set(prev);
      if (checked) next.add(key);
      else next.delete(key);
      return next;
    });
  };

  const handleFarmBulkLabelPrint = async (jobs) => {
    if (!jobs?.length || bulkLabelBusy) return;
    setBulkLabelBusy(true);
    setError('');
    try {
      for (const job of jobs) {
        await printWarehouseProductionLabel({
          name: job.name,
          sku: job.sku,
          copies: job.copies,
          catalogNumber: job.catalogNumber,
          photoFloor: job.photoFloor || 'floor1',
          dimLength: job.dimLength,
          dimWidth: job.dimWidth,
          dimHeight: job.dimHeight,
        });
      }
      setBulkLabelOpen(false);
    } catch (err) {
      setError(err?.message || 'Bulk label print failed.');
    } finally {
      setBulkLabelBusy(false);
    }
  };

  const handleAssemblyImageUpdated = useCallback((assemblyId, imageUrl) => {
    const id = String(assemblyId || '');
    if (!id) return;
    const peers = assembliesWithMatchingSkuFromList([...assemblyById.values()], assemblyById.get(id)?.family_sku);
    peers.forEach((peer) => {
      const existing = assemblyById.get(String(peer.id)) || peer;
      const metadata = mergeWarehouseFloor2WipImageMetadata(existing.metadata, imageUrl);
      patchFarmAssemblyLocal(String(peer.id), { metadata });
    });
  }, [assemblyById, patchFarmAssemblyLocal]);

  const load = useCallback(async ({ forceFresh = false, silent = false } = {}) => {
    const cachedCatalog = getCachedCarpentryCatalog();
    const cachedFarm = getCachedFarmCatalogList();
    if (!silent && !cachedCatalog && !cachedFarm) setLoading(true);
    else if (!silent) setLoading(false);
    if (!silent) setError('');
    try {
      const [catalog, farmPayload] = await Promise.all([
        fetchCarpentryCatalog({ forceFresh }).catch(() => cachedCatalog || { candidates: [], categories: [] }),
        fetchFarmCatalogList({ forceFresh }).catch(() => cachedFarm || { products: [], warehouses: [] }),
      ]);
      setCategories(
        (catalog.categories || [])
          .map((c) => ({ id: String(c.id), name: String(c.name || '').trim() }))
          .filter((c) => c.name),
      );
      const baseMap = buildAssemblyMapFromCatalog(catalog);
      let candidates = Array.isArray(farmPayload?.products) ? farmPayload.products : [];
      let nextWarehouses = Array.isArray(farmPayload?.warehouses) ? farmPayload.warehouses : [];
      const snap = getCachedProductionPortalSnapshot();
      let assemblies = Array.isArray(snap?.assemblies) ? snap.assemblies : [];
      const asmRes = await db
        .from('warehouse_assemblies')
        .select('id, name, family_sku, item_kind, metadata, image_url, category_id, dim_length, dim_width, dim_height, units_per_carton');
      if (asmRes.error) throw new Error(asmRes.error.message || 'Failed to load farm products');
      if (Array.isArray(asmRes.data) && asmRes.data.length) {
        const byId = new Map(assemblies.map((a) => [String(a.id), a]));
        for (const row of asmRes.data) {
          if (!row?.id) continue;
          byId.set(String(row.id), { ...(byId.get(String(row.id)) || {}), ...row });
        }
        assemblies = [...byId.values()];
      }
      assemblies.forEach((a) => {
        if (a?.id) {
          const prev = baseMap.get(String(a.id)) || {};
          baseMap.set(String(a.id), { ...prev, ...a });
        }
      });
      const locRes = await db.from('locations').select('id, name, metadata');
      let locRows = locRes.data?.length ? locRes.data : (snap?.portalInputs?.locations || []);
      if (locRes.error && !locRows.length) {
        throw new Error(locRes.error.message || 'Failed to load warehouse locations');
      }
      const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
      const farmLoc = resolveFarmWarehouse1Location(locRows || []);
      if (!farmLoc?.id) {
        throw new Error('Farm Warehouse 1 location is missing — run node scripts/ensureFarmWarehouseLocation.js');
      }
      const groupWarehouses = listFarmGroupWarehouseLocations(locRows || []);
      if (groupWarehouses.length) {
        nextWarehouses = groupWarehouses;
      } else if (nextWarehouses.length < FARM_GROUP_WAREHOUSE_DEFS.length) {
        nextWarehouses = groupWarehouses;
      }
      const locIds = [floor2Loc?.id, ...nextWarehouses.map((w) => w.id)].filter(Boolean).map(String);
      let invRows = Array.isArray(snap?.portalInputs?.inventory) ? snap.portalInputs.inventory : [];
      const invRes = await db
        .from('warehouse_assembly_inventory')
        .select('assembly_id, quantity, location_id')
        .in('location_id', locIds);
      if (invRes.error) throw new Error(invRes.error.message || 'Failed to load stock');
      if (Array.isArray(invRes.data)) invRows = invRes.data;
      const floor2Inv = (invRows || []).filter((r) => String(r.location_id) === String(floor2Loc?.id || ''));
      const farmInv = (invRows || []).filter((r) => String(r.location_id) === String(farmLoc.id));
      const qtyAt = (assemblyId, locationId) => {
        const aid = String(assemblyId || '');
        const lid = String(locationId || '');
        let total = 0;
        for (const inv of invRows || []) {
          if (String(inv.assembly_id) !== aid || String(inv.location_id) !== lid) continue;
          total += Math.max(0, Math.floor(Number(inv.quantity) || 0));
        }
        return total;
      };
      const attachWarehouseQty = (row) => {
        const aid = String(row.assembly_id || row.id || '');
        const qty_by_location = { ...(row.qty_by_location || {}) };
        for (const wh of nextWarehouses) {
          if (qty_by_location[wh.id] == null) qty_by_location[wh.id] = qtyAt(aid, wh.id);
        }
        const grand_qty = Object.values(qty_by_location).reduce(
          (sum, n) => sum + Math.max(0, Math.floor(Number(n) || 0)),
          0,
        );
        return {
          ...row,
          qty_by_location,
          grand_qty,
          farm_qty: qty_by_location[farmLoc.id] ?? farmOnHandQty(row),
          quantity: grand_qty,
        };
      };
      const localFarmRows = buildFarmWarehouseCandidates(
        assemblies,
        floor2Inv,
        farmInv,
        floor2Loc?.id,
        farmLoc.id,
      ).map(attachWarehouseQty);
      const merged = new Map();
      [...(candidates || []).map(attachWarehouseQty), ...localFarmRows].forEach((row) => {
        const id = String(row?.assembly_id || row?.id || '');
        if (!id) return;
        const prev = merged.get(id);
        const isSet = isWarehouseSetAssembly({ ...prev, ...row });
        const qty_by_location = isSet && prev?.qty_by_location
          ? prev.qty_by_location
          : (row.qty_by_location || prev?.qty_by_location || {});
        merged.set(id, {
          ...(prev || {}),
          ...row,
          id,
          assembly_id: id,
          farm_catalog: true,
          leftover_by_location: prev?.leftover_by_location || row.leftover_by_location || {},
          set_qty_by_location: prev?.set_qty_by_location || row.set_qty_by_location || {},
          set_component: Boolean(prev?.set_component || row.set_component),
          qty_by_location,
          grand_qty: grandOnHandQty({ ...row, qty_by_location }),
        });
      });
      candidates = [...merged.values()];
      candidates = (candidates || []).filter((c) => {
        const id = String(c.assembly_id || c.id || '');
        const asm = baseMap.get(id) || c;
        return c.farm_catalog === true || isFarmCatalogAssembly(asm);
      });
      candidates.forEach((c) => {
        const id = String(c.assembly_id || c.id || '');
        if (!id) return;
        const prev = baseMap.get(id) || { id };
        const qty = grandOnHandQty(c);
        const mergedRoutes = readFarmDeliveryRoutes({ ...prev, ...c });
        const prevMeta = prev.metadata && typeof prev.metadata === 'object' && !Array.isArray(prev.metadata)
          ? prev.metadata
          : {};
        const cMeta = c.metadata && typeof c.metadata === 'object' && !Array.isArray(c.metadata)
          ? c.metadata
          : {};
        baseMap.set(id, {
          ...prev,
          ...c,
          id,
          name: c.name || prev.name,
          family_sku: c.family_sku || prev.family_sku,
          category_id: c.category_id ?? prev.category_id,
          image_url: (
            isWarehouseSetAssembly({ ...prev, ...c })
              ? (c.image_url || prev.image_url || farmImageUrl(c, assemblies))
              : (farmImageUrl(c, assemblies) || farmImageUrl(prev, assemblies) || c.image_url || prev.image_url)
          ),
          farm_delivery_routes: mergedRoutes,
          metadata: farmCatalogMetadata({
            ...prevMeta,
            ...cMeta,
            farm_delivery_routes: mergedRoutes,
          }),
        });
        c.farm_qty = qtyAtLocation(c, farmLoc.id);
        c.grand_qty = qty;
        c.quantity = qty;
      });
      liveAssemblyPatchRef.current.forEach((patch, id) => {
        const prev = baseMap.get(id) || { id };
        baseMap.set(id, { ...prev, ...patch });
      });
      const present = new Set(candidates.map((row) => String(row.assembly_id || row.id || '')));
      pinnedAssemblyIdsRef.current.forEach((id) => {
        if (!id || present.has(id)) return;
        const patch = liveAssemblyPatchRef.current.get(id) || baseMap.get(id);
        if (!patch) return;
        candidates.push({
          ...patch,
          id,
          assembly_id: id,
          farm_qty: 0,
          grand_qty: 0,
          quantity: 0,
          qty_by_location: patch.qty_by_location || {},
          farm_catalog: true,
        });
        present.add(id);
      });
      const nextRows = candidates.map((row) => {
        const id = String(row.assembly_id || row.id || '');
        const patch = liveAssemblyPatchRef.current.get(id);
        const liveQty = liveQtyByLocRef.current.get(id);
        let next = patch ? { ...row, ...patch } : { ...row };
        if (liveQty && typeof liveQty === 'object') {
          const qty_by_location = { ...(next.qty_by_location || {}), ...liveQty };
          next = {
            ...next,
            qty_by_location,
            farm_qty: qty_by_location[farmLoc.id] ?? next.farm_qty,
            quantity: grandOnHandQty({ ...next, qty_by_location }),
          };
        }
        return next;
      });
      const fromPayload = Array.isArray(farmPayload?.set_component_ids)
        ? farmPayload.set_component_ids
        : nextRows.filter((row) => row.set_component).map((row) => row.assembly_id || row.id);
      setFarmSetComponentIds(new Set((fromPayload || []).map((id) => String(id || '')).filter(Boolean)));
      setWarehouses(nextWarehouses.filter((w) => w?.id));
      setRows(nextRows);
      setAssemblyById(baseMap);
    } catch (err) {
      setError(err?.message || 'Failed to load Farm warehouse catalog');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load({ forceFresh: true });
  }, [load]);

  useEffect(() => {
    const el = nameInputRef.current;
    const aid = nameEdit?.aid;
    if (!aid || !el) return;
    el.focus();
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [nameEdit?.aid]);

  const cancelNameEdit = useCallback(() => {
    setNameEdit(null);
    nameDraftRef.current = '';
  }, []);

  const startNameEdit = useCallback((aid, currentName) => {
    if (!canRenameFarmProduct) return;
    const draft = String(currentName || '').trim();
    nameDraftRef.current = draft;
    setNameEdit({ aid: String(aid), draft });
  }, [canRenameFarmProduct]);

  const saveFarmProductName = useCallback(async (aid, draftValue) => {
    if (nameSaveLockRef.current) return;
    const id = String(aid || '').trim();
    if (!id) return;
    const trimmed = String(draftValue || '').trim();
    if (!trimmed) {
      window.alert('Product name cannot be empty.');
      return;
    }
    const asm = assemblyById.get(id);
    const currentDisplay = String(asm?.name || '').trim();
    if (trimmed === currentDisplay) {
      cancelNameEdit();
      return;
    }
    nameSaveLockRef.current = true;
    setBusyId(`name-${id}`);
    setError('');
    patchFarmAssemblyLocal(id, { name: trimmed });
    cancelNameEdit();
    try {
      const saved = await postSetFarmProductName(id, trimmed);
      const nextName = String(saved?.name || trimmed).trim() || trimmed;
      patchSkuFamilyAcrossLocal(id, { name: nextName });
    } catch (err) {
      patchFarmAssemblyLocal(id, { name: currentDisplay });
      setError(err?.message || 'Failed to save product name');
    } finally {
      nameSaveLockRef.current = false;
      setBusyId('');
    }
  }, [assemblyById, cancelNameEdit, patchFarmAssemblyLocal, patchSkuFamilyAcrossLocal]);

  const handleAssemblyDimsUpdated = (assemblyId, patch) => {
    patchSkuFamilyAcrossLocal(assemblyId, patch);
  };

  const handleDuplicateFarmProduct = async (assemblyId) => {
    if (!canIncreaseFarmStock || farmDupLockRef.current) return;
    const id = String(assemblyId || '').trim();
    if (!id) return;
    const asm = assemblyById.get(id);
    const name = asm?.name || id;
    farmDupLockRef.current = true;
    if (!window.confirm(`Duplicate "${name}" with a new SKU? Stock on the copy starts at 0.`)) {
      farmDupLockRef.current = false;
      return;
    }
    setBusyId(`dup-${id}`);
    setError('');
    try {
      const saved = await duplicateFarmCatalogAssembly(id);
      const newId = String(saved?.id || '').trim();
      const sku = String(saved?.family_sku || '').trim();
      if (!newId) throw new Error('Duplicate did not return a product.');
      pinnedAssemblyIdsRef.current.add(newId);
      setPinnedAssemblyIds(new Set(pinnedAssemblyIdsRef.current));
      setSearch('');
      patchFarmAssemblyLocal(newId, {
        ...asm,
        ...saved,
        id: newId,
        family_sku: sku,
        farm_catalog: true,
      });
      setRows((prev) => {
        if (prev.some((row) => String(row.assembly_id || row.id) === newId)) return prev;
        const source = prev.find((row) => String(row.assembly_id || row.id) === id) || {};
        return [{
          ...source,
          ...saved,
          id: newId,
          assembly_id: newId,
          family_sku: sku,
          name: saved.name || source.name || asm?.name,
          farm_qty: 0,
          grand_qty: 0,
          quantity: 0,
          qty_by_location: {},
          farm_catalog: true,
        }, ...prev];
      });
    } catch (err) {
      setError(err?.message || 'Failed to duplicate farm product');
    } finally {
      farmDupLockRef.current = false;
      setBusyId('');
    }
  };

  const handleDeleteFarmProduct = async (assemblyId) => {
    if (!canIncreaseFarmStock) return;
    const id = String(assemblyId || '').trim();
    if (!id) return;
    const asm = assemblyById.get(id);
    const name = asm?.name || id;
    if (!window.confirm(`Delete farm product "${name}"?`)) return;
    liveAssemblyPatchRef.current.delete(id);
    liveQtyByLocRef.current.delete(id);
    setBusyId(`del-${id}`);
    setError('');
    try {
      await deleteWarehouseAssembly(id);
      await load({ forceFresh: true });
    } catch (err) {
      setError(err?.message || 'Failed to delete farm product');
    } finally {
      setBusyId('');
    }
  };

  const handleSaveFarmRow = async (assemblyId, asm, row) => {
    const id = String(assemblyId || '').trim();
    const locId = String(activeWarehouse.id || '').trim();
    if (!id || !locId || !canIncreaseFarmStock || rowSaveLockRef.current) return;
    const nextColor = normalizeFarmCatalogNumber(
      catalogEditById[id] ?? readFarmCatalogNumber({ ...asm, ...row }),
    );
    const nextRoutes = normalizeFarmDeliveryRoutes(
      routeEditById[id] ?? readFarmDeliveryRoutes({ ...asm, ...row }),
    );
    const currentQty = locationQtyByAssembly.get(id) ?? 0;
    const peerList = [...assemblyById.values()];
    const per = resolveFarmUnitsPerCarton(asm || row, peerList);
    const rawQty = stockEditById[id] !== undefined
      ? stockEditById[id]
      : farmInventoryBoxCount(currentQty, per);
    const nextBoxes = Math.max(0, Math.floor(Number(rawQty) || 0));
    const nextQty = farmBoxesToFinishedUnits(nextBoxes, per);
    rowSaveLockRef.current = true;
    setBusyId(`row-${id}`);
    setError('');
    try {
      const savedRoutes = await postSetFarmDeliveryRoutes(id, nextRoutes);
      const metadata = farmCatalogMetadata({
        ...(savedRoutes?.metadata && typeof savedRoutes.metadata === 'object' ? savedRoutes.metadata : {}),
        ...(asm?.metadata && typeof asm.metadata === 'object' && !Array.isArray(asm.metadata) ? asm.metadata : {}),
        farm_delivery_routes: savedRoutes?.farm_delivery_routes || nextRoutes,
        farm_catalog_number: nextColor || null,
      });
      if (nextColor || nextColor === '') {
        const { error: colorErr } = await db
          .from('warehouse_assemblies')
          .update({
            metadata: mergeAssemblyMetadataPreservingStoreroomPackaging(asm?.metadata, metadata),
            updated_at: new Date().toISOString(),
          })
          .eq('id', id);
        if (colorErr) throw colorErr;
      }
      patchFarmAssemblyLocal(id, {
        metadata,
        catalog_number: nextColor,
        farm_delivery_routes: savedRoutes?.farm_delivery_routes || nextRoutes,
      });
      setCatalogEditById((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setRouteEditById((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      await postSetFarmProductStock(id, nextQty, locId);
      setStockEditById((prev) => {
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      const qtyLive = { ...(liveQtyByLocRef.current.get(id) || {}), [locId]: nextQty };
      liveQtyByLocRef.current.set(id, qtyLive);
      setRows((prev) => prev.map((item) => {
        if (String(item.assembly_id || item.id) !== id) return item;
        const qty_by_location = { ...(item.qty_by_location || {}), [locId]: nextQty };
        return { ...item, qty_by_location, farm_qty: nextQty, quantity: nextQty };
      }));
      void load({ silent: true, forceFresh: true });
    } catch (err) {
      setError(err?.message || 'Failed to save Color # and stock on hand');
    } finally {
      rowSaveLockRef.current = false;
      setBusyId('');
    }
  };

  const persistFarmRoutes = useCallback(async (assemblyId, nextRoutes) => {
    const id = String(assemblyId || '').trim();
    if (!id || !canIncreaseFarmStock) return;
    setBusyId(`routes-${id}`);
    setError('');
    try {
      const saved = await postSetFarmDeliveryRoutes(id, nextRoutes);
      const routes = saved?.farm_delivery_routes || nextRoutes;
      const metadata = farmCatalogMetadata({
        ...(saved?.metadata && typeof saved.metadata === 'object' ? saved.metadata : {}),
        farm_delivery_routes: routes,
      });
      patchFarmAssemblyLocal(id, {
        metadata,
        farm_delivery_routes: routes,
      });
    } catch (err) {
      setError(err?.message || 'Failed to save delivery routes');
    } finally {
      setBusyId((prev) => (prev === `routes-${id}` ? '' : prev));
    }
  }, [canIncreaseFarmStock, patchFarmAssemblyLocal]);

  const renderRouteEditor = (aid, asm, source) => {
    const current = normalizeFarmDeliveryRoutes(
      routeEditById[aid] ?? readFarmDeliveryRoutes({ ...asm, ...source }),
    );
    if (!canIncreaseFarmStock) {
      const labels = current.length
        ? current.map((k) => FARM_DELIVERY_ROUTE_LABELS[k] || k).join(', ')
        : 'All';
      return <span className="kitwe-catalog-product-row__category-label">{labels}</span>;
    }
    const toggle = (key) => {
      const set = new Set(current);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      const next = FARM_DELIVERY_ROUTE_KEYS.filter((k) => set.has(k));
      setRouteEditById((prev) => ({ ...prev, [aid]: next }));
      void persistFarmRoutes(aid, next);
    };
    return (
      <div className="farm-delivery-routes">
        {FARM_DELIVERY_ROUTE_KEYS.map((key) => {
          const on = current.includes(key);
          return (
            <button
              key={key}
              type="button"
              className={`farm-delivery-route-chip${on ? ' is-on' : ''}`}
              onClick={() => toggle(key)}
              aria-pressed={on}
            >
              {FARM_DELIVERY_ROUTE_LABELS[key]}
            </button>
          );
        })}
      </div>
    );
  };

  const renderStockEditor = (aid, rowQty, asm, source) => {
    const per = resolveFarmUnitsPerCarton(asm || source, [...assemblyById.values()]);
    const boxDisplay = farmInventoryBoxCount(rowQty, per);
    const isSaving = busyId === `row-${aid}`;
    const draftVal = stockEditById[aid] !== undefined ? stockEditById[aid] : boxDisplay;
    const saveBtn = canIncreaseFarmStock ? (
      <button
        type="button"
        className="kitwe-btn kitwe-btn-primary kitwe-btn-compact"
        disabled={isSaving || !activeWarehouse.id}
        onClick={() => handleSaveFarmRow(aid, asm, source)}
      >
        Save
      </button>
    ) : null;
    return (
      <WarehouseBoxedStockPanel
        storedQty={rowQty}
        unitsPerBox={per}
        farmStored
        editable={canIncreaseFarmStock}
        inputValue={draftVal}
        disabled={!activeWarehouse.id || isSaving}
        ariaLabel={`${activeWarehouse.label} ${per > 1 ? 'boxes' : 'stock'} for ${asm?.name || aid}`}
        onInputChange={(e) => setStockEditById((prev) => ({ ...prev, [aid]: e.target.value }))}
        onInputKeyDown={(e) => {
          if (e.key === 'Enter') handleSaveFarmRow(aid, asm, source);
        }}
        saveButton={saveBtn}
      />
    );
  };

  return (
    <div className="kitwe-catalog-page farm-warehouse-page">
      {!embedInHub && pageTitle ? <h1 style={{ marginTop: 16 }}>{pageTitle}</h1> : null}
      {!embedInHub && pageSubtitle ? (
      <p style={{ color: 'var(--kitwe-muted, #64748b)', marginBottom: 16, maxWidth: 720 }}>
        {pageSubtitle}
      </p>
      ) : null}
      {error ? <p style={{ color: '#f87171' }}>{error}</p> : null}

      <div className="warehouse-catalog-filter-row warehouse-catalog-filter-row--flat">
        <input
          type="search"
          className="warehouse-catalog-filter-control warehouse-catalog-search products-search-bar"
          placeholder="Search farm products by name or SKU…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          className="warehouse-catalog-filter-control warehouse-catalog-category-select"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by category"
        >
          <option value="">All categories</option>
          <option value={UNCATEGORIZED_FILTER}>Uncategorized</option>
          {sortedCategories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <button
          type="button"
          className={`catalog-qty-zero-btn${qtyZeroActive ? ' is-on' : ''}${!isAllWarehouses ? ' is-dim' : ''}`}
          onClick={() => {
            if (!isAllWarehouses) {
              goWarehouseChip('all');
              setQtyZeroFilter(true);
              return;
            }
            setQtyZeroFilter((prev) => !prev);
          }}
          aria-pressed={qtyZeroActive}
          title="Qty 0 lists products with no stock. Works on All warehouses only."
        >
          Qty 0
        </button>
      </div>
      <div className="catalog-location-chip-row" role="tablist" aria-label="Warehouse">
        <button
          type="button"
          role="tab"
          className={`catalog-location-chip${!activeWarehouse.id ? ' is-on' : ''}`}
          onClick={() => goWarehouseChip('all')}
          aria-selected={!activeWarehouse.id}
        >
          All
        </button>
        {warehouses.map((wh) => {
          const key = String(wh.key || '').toLowerCase();
          const selected = !isAllWarehouses && key === activeWarehouseKey;
          return (
            <button
              key={wh.id || key}
              type="button"
              role="tab"
              className={`catalog-location-chip${selected ? ' is-on' : ''}`}
              onClick={() => goWarehouseChip(key)}
              aria-selected={selected}
            >
              {wh.label || wh.name}
            </button>
          );
        })}
      </div>

      {!loading && isAllWarehouses && warehouseFootprintSummaries.length > 0 ? (
        <FarmWarehouseFootprintAllSummary
          summaries={warehouseFootprintSummaries}
          onSelectWarehouse={goWarehouseChip}
        />
      ) : null}

      {!loading && !isAllWarehouses && activeWarehouse.id ? (
        <FarmWarehouseFootprintPanel
          warehouse={activeWarehouse}
          stockM3={footprintStockVolume.stockM3}
          linesWithVolume={footprintStockVolume.linesWithVolume}
          linesMissingDims={footprintStockVolume.linesMissingDims}
          canEdit={canIncreaseFarmStock}
          onSaved={handleWarehouseFootprintSaved}
          onError={(msg) => { if (msg) setError(msg); }}
        />
      ) : null}

      {loading ? <p>Loading…</p> : null}

      {!loading && (search.trim() || categoryFilter || unroutedFilter) && filteredStockFamilyGroups.length === 0 && stockFamilyGroups.length > 0 ? (
        <p className="kitwe-empty-hint" style={{ marginTop: 8 }}>
          No farm products match your search, category, or routes filter.
        </p>
      ) : null}

      {!loading && !search.trim() && !categoryFilter && !unroutedFilter && stockFamilyGroups.length === 0 ? (
        <p className="kitwe-empty-hint" style={{ marginTop: 8 }}>
          {readOnly
            ? 'No farm products yet.'
            : 'No farm products yet. Use Product to add one (Random SKU and photo like Floor 1). SKU may match Floor 1 or Floor 2.'}
        </p>
      ) : null}

      {filteredStockFamilyGroups.length > 0 ? (
        <div className="kitwe-catalog-table-wrap" style={{ marginBottom: 24 }}>
          <h2 className="farm-stock-heading">
            <span>
              {isAllWarehouses
                ? (qtyZeroActive ? 'Qty 0 across all warehouses' : 'Current stock — all warehouses')
                : `Current stock at ${activeWarehouse.label}`}
            </span>
            {canPrintLabels ? (
              <div className="farm-stock-heading__bulk">
                <label
                  className="farm-stock-heading__select-all"
                  title={unroutedFilter || search.trim() || categoryFilter
                    ? 'Select all products in this filter'
                    : 'Select all products in this list'}
                >
                  <input
                    type="checkbox"
                    className="products-bulk-checkbox warehouse-bulk-print-checkbox"
                    checked={farmBulkAllSelected}
                    ref={(el) => {
                      if (el) el.indeterminate = Boolean(farmBulkSomeSelected);
                    }}
                    disabled={bulkLabelBusy || farmBulkLabelIds.size === 0}
                    onClick={(e) => {
                      e.preventDefault();
                      handleFarmBulkSelectAll(!farmBulkAllSelected);
                    }}
                    onChange={() => {}}
                    aria-label={unroutedFilter || search.trim() || categoryFilter
                      ? 'Select all products in this filter'
                      : 'Select all products for bulk print'}
                  />
                </label>
                <button
                  type="button"
                  className="warehouse-label-print-btn"
                  onClick={() => setBulkLabelOpen(true)}
                  disabled={bulkLabelBusy || bulkLabelSelected.size < 1}
                  title="Bulk print labels for selected products"
                  aria-label="Bulk print farm labels"
                >
                  <FaTag aria-hidden />
                </button>
                {(unroutedFilter || search.trim() || categoryFilter) && farmBulkLabelIds.size > 0 ? (
                  <button
                    type="button"
                    className="farm-stock-heading__clear"
                    disabled={bulkLabelBusy || farmBulkAllSelected}
                    onClick={() => handleFarmBulkSelectAll(true)}
                  >
                    Select all in filter
                  </button>
                ) : null}
                {bulkLabelSelected.size > 0 ? (
                  <span className="farm-stock-heading__selected">
                    {bulkLabelSelected.size} selected
                    <button
                      type="button"
                      className="farm-stock-heading__clear"
                      disabled={bulkLabelBusy}
                      onClick={() => setBulkLabelSelected(new Set())}
                    >
                      Clear
                    </button>
                  </span>
                ) : null}
              </div>
            ) : null}
          </h2>
          <div className="kitwe-catalog-product-rows kitwe-catalog-product-rows--farm" role="list">
            <div
              className={`kitwe-catalog-product-rows__header kitwe-catalog-product-rows__header--floor2 kitwe-catalog-product-rows__header--farm-cat${
                showFarmActions ? '' : ' kitwe-catalog-product-rows__header--floor2-readonly'
              }${canPrintLabels ? ' kitwe-catalog-product-rows__header--farm-bulk' : ''}${
                unroutedFilter ? ' kitwe-catalog-product-rows__header--unrouted' : ''
              }`}
            >
              {canPrintLabels ? <span className="kitwe-catalog-product-rows__header-bulk" /> : null}
              <span>Photo</span>
              <span>SKU</span>
              <span>Product</span>
              <span>Category</span>
              <span>Color #</span>
              <button
                type="button"
                className={`kitwe-catalog-header-filter${unroutedFilter ? ' is-on' : ''}`}
                aria-pressed={unroutedFilter}
                title={unroutedFilter ? 'Show all products' : 'Show products with no routes selected'}
                onClick={() => setUnroutedFilter((on) => !on)}
              >
                Routes
              </button>
              <span>Stock on hand</span>
              {showFarmActions ? <span>Actions</span> : null}
            </div>
            {filteredStockFamilyGroups.map((group) => {
              const row = (group.rows || [])[0];
              if (!row) return null;
              const aid = String(row.assembly_id);
              const asm = assemblyById.get(aid);
              const source = rows.find((r) => String(r.assembly_id || r.id) === aid) || row;
              const farmPeers = [...assemblyById.values()];
              const displayAsm = overlaySkuFamilyIdentity(asm || source, farmPeers);
              const imageAsm = resolveSkuFamilyFloor2ImageAssembly(asm, farmPeers) || displayAsm;
              const wipPreviewUrl = warehouseSkuFamilyFloor2ImageUrl(asm, farmPeers);
              const sku = displayAsm?.family_sku || asm?.family_sku || '—';
              const skuVariantAsms = (group.assemblyIds || [])
                .map((id) => assemblyById.get(String(id)))
                .filter(Boolean).sort(compareVariants);
              const locQtyOf = (a) => {
                const id = String(a.id);
                const src = rows.find((r) => String(r.assembly_id || r.id) === id);
                return locationQtyByAssembly.get(id) ?? qtyAtLocation(src || source, activeWarehouse.id);
              };
              const locQty = sumVariantQty(skuVariantAsms.length ? skuVariantAsms : [displayAsm || source], locQtyOf);
              const skuDimQtyLines = dimensionQtyLinesForVariants(
                skuVariantAsms.length ? skuVariantAsms : [displayAsm || source],
                locQtyOf,
              );
              const perBox = resolveFarmUnitsPerCarton(displayAsm || source, farmPeers);
              const volumeQty = farmDimensionVolumeQty(displayAsm || source, locQty, farmPeers);
              const boxed = perBox > 1;
              const labelCopies = farmInventoryBoxCount(locQty, perBox);
              const displayName = String(displayAsm?.name || asm?.name || group.familyBase || '').trim() || aid;
              const nameEditing = nameEdit?.aid === aid;
              const nameSaving = busyId === `name-${aid}`;
              const family = familyHeaders.get(aid);
              const count = family?.ids.filter((id) => bulkLabelSelected.has(id)).length;
              return (
                <React.Fragment key={group.key}>
                  {family && (
                    <div role="listitem" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 10 }}>
                      {canPrintLabels && (
                        <WarehouseBulkLabelSelectCheckbox
                          assemblyId={aid}
                          groupName={family.name}
                          checked={count === family.ids.length}
                          indeterminate={count > 0 && count < family.ids.length}
                          disabled={bulkLabelBusy}
                          onChange={(_, checked) => {
                            const update = checked ? addBulkLabelIds : removeBulkLabelIds;
                            setBulkLabelSelected((prev) => update(prev, family.ids));
                          }}
                        />
                      )}
                      <strong>{family.name} ({family.ids.length})</strong>
                    </div>
                  )}
                <article
                  className={`kitwe-catalog-product-row kitwe-catalog-product-row--floor2 kitwe-catalog-product-row--farm-cat${
                    showFarmActions ? '' : ' kitwe-catalog-product-row--floor2-readonly'
                  }${canPrintLabels ? ' kitwe-catalog-product-row--farm-bulk' : ''}`}
                  role="listitem"
                >
                  {canPrintLabels ? (
                    <div className="kitwe-catalog-product-row__bulk-check">
                      <WarehouseBulkLabelSelectCheckbox
                        assemblyId={aid}
                        checked={bulkLabelSelected.has(aid)}
                        copies={labelCopies}
                        disabled={bulkLabelBusy}
                        onChange={handleFarmBulkToggleOne}
                      />
                    </div>
                  ) : null}
                  <div className="kitwe-catalog-product-row__wip">
                    <WarehouseFloor2WipThumbnail
                      assembly={{
                        ...(imageAsm || { id: aid, name: group.familyBase }),
                        metadata: {
                          ...(imageAsm?.metadata && typeof imageAsm.metadata === 'object' ? imageAsm.metadata : {}),
                          ...(wipPreviewUrl
                            ? mergeWarehouseFloor2WipImageMetadata(imageAsm?.metadata, wipPreviewUrl)
                            : {}),
                        },
                        image_url: wipPreviewUrl || farmImageUrl(asm, farmPeers) || '',
                      }}
                      canEdit={canEditWipPhoto}
                      compactLabel="Photo"
                      onUpdated={handleAssemblyImageUpdated}
                      onError={(msg) => setError(msg || 'Failed to update photo')}
                    />
                  </div>
                  <div className="kitwe-catalog-product-row__sku">{sku}</div>
                  <div className="kitwe-catalog-product-row__name">
                    {nameEditing ? (
                      <input
                        ref={nameInputRef}
                        type="text"
                        className="kitwe-catalog-inline-name-input"
                        value={nameEdit.draft}
                        disabled={nameSaving}
                        onChange={(e) => {
                          nameDraftRef.current = e.target.value;
                          setNameEdit((prev) => (prev ? { ...prev, draft: e.target.value } : prev));
                        }}
                        onKeyDown={async (e) => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            cancelNameEdit();
                          } else if (e.key === 'Enter') {
                            e.preventDefault();
                            e.stopPropagation();
                            await saveFarmProductName(aid, nameDraftRef.current);
                          }
                        }}
                        onBlur={() => {
                          if (nameSaveLockRef.current) return;
                          if (!nameEdit || nameEdit.aid !== aid) return;
                          const draft = nameDraftRef.current;
                          void saveFarmProductName(aid, draft);
                        }}
                        title="Press Enter or click away to save, Escape to cancel"
                        aria-label={`Edit name for ${displayName}`}
                      />
                    ) : (
                      <strong
                        className={canRenameFarmProduct ? 'kitwe-catalog-product-row__name-btn' : undefined}
                        role={canRenameFarmProduct ? 'button' : undefined}
                        tabIndex={canRenameFarmProduct ? 0 : undefined}
                        title={canRenameFarmProduct ? 'Click to edit product name' : undefined}
                        onClick={() => startNameEdit(aid, displayName)}
                        onKeyDown={(e) => {
                          if (!canRenameFarmProduct) return;
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            startNameEdit(aid, displayName);
                          }
                        }}
                      >
                        {displayName}
                      </strong>
                    )}
                    <WarehouseAssemblyInlineSpecs
                      assembly={displayAsm || { id: aid, ...(source || {}) }}
                      stockQty={volumeQty}
                      volumeQtyUnit={boxed ? 'boxes' : 'in stock'}
                      canEdit={canIncreaseFarmStock && skuDimQtyLines.length < 2}
                      dimensionQtyLines={skuDimQtyLines}
                      showDimFieldLabels
                      onUpdated={handleAssemblyDimsUpdated}
                      onError={(msg) => setError(msg || 'Failed to save dimensions')}
                    />
                  </div>
                  <div className="kitwe-catalog-product-row__category">
                    {canIncreaseFarmStock ? (
                      <button
                        type="button"
                        className="kitwe-catalog-product-row__category-link"
                        onClick={() => setCategoryDialogAssembly(
                          displayAsm || asm || { id: aid, name: displayName, category_id: null },
                        )}
                        title={categoryName(displayAsm?.category_id ?? asm?.category_id)}
                      >
                        {categoryName(displayAsm?.category_id ?? asm?.category_id)}
                      </button>
                    ) : (
                      <span className="kitwe-catalog-product-row__category-label">
                        {categoryName(asm?.category_id)}
                      </span>
                    )}
                  </div>
                  <div className="kitwe-catalog-product-row__catalog">
                    {canIncreaseFarmStock ? (
                      <input
                        type="text"
                        className="farm-color-number-input"
                        value={catalogEditById[aid] !== undefined
                          ? catalogEditById[aid]
                          : readFarmCatalogNumber({ ...asm, ...source })}
                        onChange={(e) => setCatalogEditById((prev) => ({ ...prev, [aid]: e.target.value }))}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleSaveFarmRow(aid, asm, source);
                          }
                        }}
                        placeholder="Cat. #"
                        aria-label={`Catalog number for ${displayName}`}
                      />
                    ) : (
                      <span className={`kitwe-catalog-product-row__category-label${readOnly ? ' farm-color-number-display' : ''}`}>
                        {readFarmCatalogNumber({ ...asm, ...source }) || '—'}
                      </span>
                    )}
                  </div>
                  <div className="kitwe-catalog-product-row__routes">
                    {renderRouteEditor(aid, asm, source)}
                  </div>
                  <div className="kitwe-catalog-product-row__meta kitwe-catalog-product-row__stock-qty">
                    {isAllWarehouses ? (
                      <div className="farm-warehouse-qty-lines">
                        {warehouses.map((wh) => {
                          const qty = qtyAtLocation(source, wh.id);
                          if (qty <= 0) return null;
                          const per = resolveFarmUnitsPerCarton(asm || source, [...assemblyById.values()]);
                          return (
                            <div key={wh.id} className="farm-warehouse-qty-line is-positive">
                              <div>{wh.label}</div>
                              <WarehouseBoxedStockPanel
                                storedQty={qty}
                                unitsPerBox={per}
                                farmStored
                              />
                            </div>
                          );
                        })}
                        <div className={`farm-warehouse-qty-line farm-warehouse-qty-total${locQty > 0 ? ' is-positive' : ' is-zero'}`}>
                          <div>Total</div>
                          <WarehouseBoxedStockPanel
                            storedQty={locQty}
                            unitsPerBox={resolveFarmUnitsPerCarton(asm || source, [...assemblyById.values()])}
                            farmStored
                          />
                        </div>
                      </div>
                    ) : (
                      renderStockEditor(aid, locQty, asm, source)
                    )}
                  </div>
                  {showFarmActions ? (
                    <div className="kitwe-catalog-product-row__actions">
                      {canIncreaseFarmStock ? (
                        <button
                          type="button"
                          className="kitwe-btn kitwe-btn-secondary kitwe-btn-compact"
                          onClick={() => navigate(
                            `/warehouse-products/${aid}/edit?portal=warehouse-farm-1&return=${encodeURIComponent(`/warehouse-floors?floor=${activeWarehouseKey}`)}`,
                          )}
                        >
                          Edit
                        </button>
                      ) : null}
                      {canIncreaseFarmStock ? (
                        <button
                          type="button"
                          className="kitwe-btn kitwe-btn-secondary kitwe-btn-compact"
                          disabled={Boolean(busyId) && String(busyId).startsWith('dup-')}
                          onClick={() => handleDuplicateFarmProduct(aid)}
                        >
                          {String(busyId || '').startsWith('dup-') ? '…' : 'Duplicate'}
                        </button>
                      ) : null}
                      {canIncreaseFarmStock ? (
                        <button
                          type="button"
                          className="kitwe-btn-secondary kitwe-btn-compact kitwe-btn-danger"
                          disabled={busyId === `del-${aid}`}
                          onClick={() => handleDeleteFarmProduct(aid)}
                        >
                          {busyId === `del-${aid}` ? '…' : 'Delete'}
                        </button>
                      ) : null}
                      {canPrintLabels && asm ? (
                        <WarehouseLabelPrintIconButton
                          title="Print warehouse label"
                          onClick={() => openRowLabelPrint(asm, locQty, skuVariantAsms, locQtyOf)}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </article>
                </React.Fragment>
              );
            })}
          </div>
        </div>
      ) : null}
      <WarehouseProductionLabelPrintDialog
        open={Boolean(labelPrintItem)}
        item={labelPrintItem}
        onClose={() => setLabelPrintItem(null)}
      />
      <WarehouseCatalogBulkLabelDialog
        open={bulkLabelOpen}
        rows={farmBulkLabelRows}
        busy={bulkLabelBusy}
        hint="Selected products with current on-hand qty as print copies. Adjust per product if needed. Color # prints on Melamine / MDF 16mm labels when assigned."
        onClose={() => setBulkLabelOpen(false)}
        onPrint={handleFarmBulkLabelPrint}
      />
      <WarehouseAssemblyCategoryDialog
        open={Boolean(categoryDialogAssembly)}
        assembly={categoryDialogAssembly}
        categories={categories}
        onClose={() => setCategoryDialogAssembly(null)}
        onCategoriesChange={setCategories}
        onUpdated={handleAssemblyDimsUpdated}
        onError={(msg) => setError(msg || 'Failed to save category')}
      />
    </div>
  );
}
