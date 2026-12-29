import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import WarehouseColorChip from './components/WarehouseColorChip';
import { canManageCatalog, getCurrentUser } from './accessControl';
import useRealtimeRefresh from './hooks/useRealtimeRefresh';
import { useAuthProfileMobileGrant } from './hooks/useAuthProfileMobileGrant';
import { isCatalogLocationStockIncreaseAllowed, isWarehouseCatalogAddProductAllowed, isWarehouseCatalogLabelPrintAllowed } from './mobile/mobileAccessManifest';
import {
  fetchWarehouseCatalog,
  findOrCreateWarehouseCategory,
  findOrCreateWarehouseColor,
  generateUniqueWarehouseSku,
  patchWarehouseAssemblyFields,
  saveWarehouseAssembly,
  saveWarehouseProductWithVariants,
  setWarehouseAssemblyQuantity,
  setWarehousePacketQuantity,
  uploadWarehouseFloor2WipImage,
  uploadWarehouseAssemblyImage,
  uploadWarehouseProductGroupImage,
  WAREHOUSE_INVENTORY_MODE,
} from './services/warehouseCatalog';
import {
  analyzeAssemblyPacketBom,
  normalizeWarehouseColorKey,
} from './utils/warehouseAssemblyMath';
import {
  buildPacketAssemblyAssignments,
  normalizeAssemblyPacketRows,
} from './utils/warehouseAssemblyPacketPool';
import { isWarehouseProductAssembly, isWarehouseSetAssembly } from './utils/warehouseCatalogHierarchy';
import { warehouseAssemblyDimensionKey } from './utils/warehouseSkuDimensionVariants';
import {
  generateProductCreateOperationId,
  generateVariantClientKey,
  readCountryOfOrigin,
  readParentProductName,
  readProductGroupId,
  readVariantName,
} from './utils/warehouseProductGroups';
import CountryOfOriginSelect from './components/CountryOfOriginSelect';
import {
  COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE,
  inheritDefaultCountryOfOrigin,
} from './utils/countryOfOrigin';
import {
  listAccessorySubcategories,
  readProductAccessorySubcategoryIds,
} from './utils/warehouseAccessoryCatalog';
import { normalizeWarehouseProductSku } from './utils/warehouseScanResolver';
import { LABEL_NAME_MEMORY_KIND } from './utils/warehouseLabelOcrName';
import {
  getRememberedLabelNameSync,
  rememberLabelNameSync,
} from './utils/warehouseLabelNameMemory';
import {
  boxCountFromFinishedUnits,
  assemblyUnitsPerCarton,
  finishedBoxReceivingPrompt,
  finishedUnitsFromBoxCount,
  shouldPromptWarehouseBoxQtyOnProductSave,
} from './utils/warehouseUnitsPerCarton';

import {
  WAREHOUSE_FACTORY_LOCATION_ID,
  warehouseCatalogAllowsSetCreate,
} from './constants/warehouseShowroomLocations';
import { resolveWarehouseFloor2Location } from './constants/warehouseFloorLocations';
import { resolveFarmGroupWarehouseByKey } from './constants/farmWarehouseLocations';
import { findAssemblyBySkuInScope, isFarmCatalogAssembly } from './utils/farmWarehouseCatalogView';
import { postSetFarmProductStock } from './services/carpentryCatalogApi';
import db from './dataClient';
import { resolveSkuFamilyFloor2ImageAssembly } from './utils/warehouseSkuFamilyIdentity';
import WarehouseFloor2WipThumbnail from './components/WarehouseFloor2WipThumbnail';
import { fileToSquareCatalogImage } from './utils/squareCatalogImage';
import { readFarmCatalogNumber } from './utils/farmBoardCatalogNumber';
import {
  expandWarehouseSetItemsRows,
  setItemsAssemblyLocationKey,
} from './utils/warehouseSetItems';
import { formatWarehouseAssemblySelectLabel } from './utils/warehouseProductionLabelColor';
import {
  checkProductionProductName,
  suggestUnusedProductionBaseName,
} from './services/warehouseProductionApi';
import { formatProductionNameClashMessage } from './utils/productionNameClashUi';
import WarehouseProductionLabelPrintDialog from './components/WarehouseProductionLabelPrintDialog';
import { warehouseLabelPrintItemFromRow } from './utils/warehouseRowLabelPrint';
import { readPalletLocationNumber } from './utils/warehousePalletLocation';

const emptyProductForm = {
  name: '',
  turkish_name: '',
  family_sku: '',
  category_id: '',
  packet_count: '',
  packet_links: [],
  has_color_variants: false,
  color_ids: [],
  inventory_mode: WAREHOUSE_INVENTORY_MODE.PACKETS,
  catalog_kind: 'product',
  set_location_id: WAREHOUSE_FACTORY_LOCATION_ID,
  set_components: [],
  units_per_carton: '1',
  accessory_subcategory_ids: [],
  floor2_wip_qty: '',
  floor1_qty: '',
  farm_qty: '0',
  dim_length: '',
  dim_width: '',
  dim_height: '',
  farm_catalog_number: '',
  pallet_location_number: '',
  country_of_origin: '',
};

function dimFieldValue(value) {
  if (value == null || value === '') return '';
  const n = Number(value);
  return Number.isFinite(n) ? String(n) : '';
}

function emptySizeRow(prefix = 'new') {
  return {
    key: `${prefix}-${Math.random().toString(36).slice(2, 10)}`,
    assemblyId: '',
    dim_length: '',
    dim_width: '',
    dim_height: '',
    qty: '',
  };
}

function inventoryQtyAt(inventory, assemblyId, locationId) {
  const loc = String(locationId || '').trim();
  if (!loc) return 0;
  const row = (inventory || []).find(
    (inv) => String(inv.assembly_id) === String(assemblyId)
      && String(inv.location_id) === loc,
  );
  return Math.max(0, Math.floor(Number(row?.quantity) || 0));
}

function farmWarehouseKeyFromSearchParams(searchParams) {
  const direct = String(searchParams.get('warehouse') || '').trim().toLowerCase();
  if (direct) return direct;
  const ret = String(searchParams.get('return') || '').trim();
  if (!ret || !ret.includes('?')) return '';
  try {
    const floor = String(new URLSearchParams(ret.split('?')[1] || '').get('floor') || '')
      .trim()
      .toLowerCase();
    if (!floor || floor === 'all' || floor === '1' || floor === '2' || floor === 'floors') return '';
    return floor;
  } catch {
    return '';
  }
}

export default function WarehouseProductEditPage() {
  const { productId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isNew = !productId;
  const portalParam = String(searchParams.get('portal') || '').trim();
  const createPortal = portalParam === 'warehouse-floor-2'
    ? 'warehouse-floor-2'
    : (portalParam === 'warehouse-floor-1'
      ? 'warehouse-floor-1'
      : (portalParam === 'warehouse-farm-1' ? 'warehouse-farm-1' : 'warehouse-products'));
  const isFarmPortal = createPortal === 'warehouse-farm-1';
  const isFloor1Portal = createPortal === 'warehouse-floor-1';
  const isFloor2Portal = createPortal === 'warehouse-floor-2';
  /** Factory Warehouse catalog + Warehouses hub (farm group). Floors keep packets/sets/colors. */
  const isWarehousePortal = isFarmPortal || createPortal === 'warehouse-products';
  const farmWarehouseKey = isFarmPortal ? farmWarehouseKeyFromSearchParams(searchParams) : '';
  const returnPath = searchParams.get('return')
    || (isFloor2Portal
      ? '/warehouse-floors?floor=2'
      : (isFloor1Portal
        ? '/warehouse-floors?floor=1'
        : (isFarmPortal
          ? `/warehouse-floors?floor=${encodeURIComponent(farmWarehouseKey || 'farm')}`
          : '/warehouse-products')));
  const allowSetCreate = warehouseCatalogAllowsSetCreate(createPortal);
  const newKind = allowSetCreate && searchParams.get('kind') === 'set' ? 'set' : 'product';
  const isVariantsForm = searchParams.get('kind') === 'variants';
  const [productGroupId, setProductGroupId] = useState('');
  const isGroupedForm = isVariantsForm || Boolean(productGroupId);
  const canManage = useMemo(() => canManageCatalog(getCurrentUser()), []);
  const { grant, loading: grantLoading } = useAuthProfileMobileGrant();
  const canAddProduct = canManage || isWarehouseCatalogAddProductAllowed(grant)
    || (isFarmPortal && isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_farm_1', getCurrentUser()?.email));
  const canPrintLabels = canManage || isWarehouseCatalogLabelPrintAllowed(grant, getCurrentUser()?.email);
  const rtTick = useRealtimeRefresh([
    'warehouse_assemblies',
    'warehouse_packets',
    'warehouse_assembly_colors',
    'warehouse_assembly_packets',
    'warehouse_set_items',
    'warehouse_colors',
    'categories',
    'locations',
  ]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [countryFieldError, setCountryFieldError] = useState('');
  const [assemblies, setAssemblies] = useState([]);
  const [packets, setPackets] = useState([]);
  const [assemblyPacketRows, setAssemblyPacketRows] = useState([]);
  const [assemblyColors, setAssemblyColors] = useState([]);
  const [variantColors, setVariantColors] = useState([]);
  const [categories, setCategories] = useState([]);
  const [warehouseLocationId, setWarehouseLocationId] = useState(null);
  const [warehouseLocationName, setWarehouseLocationName] = useState('Warehouse');
  const [packetInventory, setPacketInventory] = useState([]);
  const [assemblyInventory, setAssemblyInventory] = useState([]);
  const [warehouseBoxModal, setWarehouseBoxModal] = useState(null);
  const [parentPhotoFile, setParentPhotoFile] = useState(null);
  const createOperationIdRef = useRef('');
  const [variantDrafts, setVariantDrafts] = useState(() => ([{
    key: generateVariantClientKey(),
    variant_name: '',
    dim_length: '',
    dim_width: '',
    dim_height: '',
    farm_qty: '0',
    photoFile: null,
    country_of_origin: '',
    countryManual: false,
  }]));
  const [defaultCountryOfOrigin, setDefaultCountryOfOrigin] = useState('');
  const [warehouseBoxModalSaving, setWarehouseBoxModalSaving] = useState(false);
  const [productForm, setProductForm] = useState(emptyProductForm);
  const [sizeRows, setSizeRows] = useState(() => [emptySizeRow('primary')]);
  const [saving, setSaving] = useState(false);
  const [skuGenBusy, setSkuGenBusy] = useState(false);
  const [nameGenBusy, setNameGenBusy] = useState(false);
  const [packetPickSearch, setPacketPickSearch] = useState('');
  const [setComponentPickerOpen, setSetComponentPickerOpen] = useState(null);
  const [setComponentRowQuery, setSetComponentRowQuery] = useState({});
  const setComponentPickRef = useRef(null);
  const [colorDraft, setColorDraft] = useState('');
  const [colorPickBusy, setColorPickBusy] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [categoryAddBusy, setCategoryAddBusy] = useState(false);
  const [formReady, setFormReady] = useState(false);
  const newProductFormInitializedRef = useRef(false);
  const saveInFlightRef = useRef(false);
  const saveIntentRef = useRef('list');
  const [labelPrintItem, setLabelPrintItem] = useState(null);
  const [farmFloor2SkuHint, setFarmFloor2SkuHint] = useState('');
  const [pendingFarmWipFile, setPendingFarmWipFile] = useState(null);
  const [pendingFarmWipPreview, setPendingFarmWipPreview] = useState('');

  const applyCatalogSnapshot = useCallback((data) => {
    setAssemblies(data.assemblies || []);
    setPackets(data.packets);
    setAssemblyPacketRows(data.assemblyPackets || []);
    setAssemblyColors(data.assemblyColors || []);
    setVariantColors(data.colors);
    setCategories(data.categories);
    setWarehouseLocationId(data.warehouseLocationId);
    setWarehouseLocationName(data.warehouseLocationName || 'Warehouse');
    setPacketInventory(data.inventory || []);
    setAssemblyInventory(data.assemblyInventory || []);
    if (!data.warehouseLocationId) {
      setError('No Warehouse location found. Add a location named "Warehouse".');
    }
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchWarehouseCatalog();
      applyCatalogSnapshot(data);
      if (isNew && isFloor1Portal) {
        setWarehouseLocationId(WAREHOUSE_FACTORY_LOCATION_ID);
        setWarehouseLocationName('Warehouse Floor 1');
      }
      if (isNew && createPortal === 'warehouse-floor-2') {
        const { data: locRows, error: locErr } = await db.from('locations').select('id, name');
        if (locErr) throw new Error(locErr.message || 'Failed to load locations');
        const floor2Loc = resolveWarehouseFloor2Location(locRows || []);
        if (!floor2Loc?.id) {
          setError('Warehouse Floor 2 location is not configured — run seedWarehouseFloor2Location.js');
        } else {
          setWarehouseLocationId(floor2Loc.id);
          setWarehouseLocationName(floor2Loc.name || 'Warehouse Floor 2');
          setError('');
        }
      }
      if (isNew && createPortal === 'warehouse-farm-1') {
        const { data: locRows, error: locErr } = await db.from('locations').select('id, name');
        if (locErr) throw new Error(locErr.message || 'Failed to load locations');
        const farmLoc = resolveFarmGroupWarehouseByKey(locRows || [], farmWarehouseKey);
        if (!farmLoc?.id) {
          setError('Farm group warehouse location is missing — run node scripts/ensureFarmWarehouseLocation.js');
        } else {
          setWarehouseLocationId(farmLoc.id);
          setWarehouseLocationName(farmLoc.label || farmLoc.name || 'Farm');
          setError('');
        }
      }
      if (!isNew) {
        let row = (data.assemblies || []).find((a) => String(a.id) === String(productId));
        if (!row) {
          const { data: direct, error: directErr } = await db
            .from('warehouse_assemblies')
            .select('*')
            .eq('id', productId)
            .maybeSingle();
          if (directErr) throw new Error(directErr.message || 'Failed to load product');
          row = direct;
        }
        if (!row) {
          setError('Product not found.');
          setFormReady(false);
        } else {
          let farmStockLocId = '';
          if (isFarmCatalogAssembly(row) || createPortal === 'warehouse-farm-1') {
            const { data: locRows } = await db.from('locations').select('id, name');
            const farmLoc = resolveFarmGroupWarehouseByKey(locRows || [], farmWarehouseKey);
            if (farmLoc?.id) {
              farmStockLocId = String(farmLoc.id);
              setWarehouseLocationId(farmLoc.id);
              setWarehouseLocationName(farmLoc.label || farmLoc.name || 'Farm');
            }
          }
          const mergedLinks = normalizeAssemblyPacketRows(data.assemblyPackets, data.packets);
          const packetLinks = mergedLinks
            .filter((link) => String(link.assembly_id) === String(row.id))
            .map((link) => ({
              packet_id: link.packet_id,
              qty_per_unit: Math.max(1, Number(link.qty_per_unit) || 1),
            }));
          const colorIds = (data.assemblyColors || [])
            .filter((r) => String(r.assembly_id) === String(row.id))
            .map((r) => r.color_id);
          const isSetRow = String(row.item_kind || '').toLowerCase() === 'set';
          const setLines = expandWarehouseSetItemsRows(data.setItems || [])
            .filter((line) => String(line.set_assembly_id) === String(row.id));
          const factorySetLoc = (isFarmPortal && farmStockLocId)
            ? farmStockLocId
            : (data.warehouseLocationId || WAREHOUSE_FACTORY_LOCATION_ID);
          const setLocKey = setItemsAssemblyLocationKey(row.id, factorySetLoc);
          const factoryLines = setLines
            .filter((line) => String(line.location_id) === String(factorySetLoc))
            .map((line) => ({
              component_assembly_id: line.component_assembly_id,
              quantity: Math.max(1, Number(line.quantity) || 1),
            }));
          const byLoc = {
            [setLocKey]: factoryLines.length
              ? factoryLines
              : [{ component_assembly_id: '', quantity: 1 }],
          };
          const defaultSetLoc = factorySetLoc;
          const farmInvRow = (isFarmPortal && !isSetRow && farmStockLocId)
            ? (data.assemblyInventory || []).find(
              (inv) => String(inv.assembly_id) === String(row.id)
                && String(inv.location_id) === String(farmStockLocId),
            )
            : null;
          const farmQtyOnHand = farmInvRow != null
            ? Math.max(0, Math.floor(Number(farmInvRow.quantity) || 0))
            : 0;
          const loadedGroupId = readProductGroupId(row);
          setProductGroupId(loadedGroupId);
          if (loadedGroupId) {
            const peers = (data.assemblies || []).filter((a) => readProductGroupId(a) === loadedGroupId);
            const locForQty = (isFarmPortal && farmStockLocId)
              ? farmStockLocId
              : String(data.warehouseLocationId || WAREHOUSE_FACTORY_LOCATION_ID);
            setVariantDrafts((peers.length ? peers : [row]).map((a) => ({
              key: String(a.id),
              assemblyId: String(a.id),
              family_sku: a.family_sku || '',
              variant_name: readVariantName(a) || a.name || '',
              dim_length: dimFieldValue(a.dim_length),
              dim_width: dimFieldValue(a.dim_width),
              dim_height: dimFieldValue(a.dim_height),
              farm_qty: String(inventoryQtyAt(data.assemblyInventory, a.id, locForQty)),
              photoFile: null,
              country_of_origin: readCountryOfOrigin(a),
              countryManual: Boolean(readCountryOfOrigin(a)),
            })));
            const firstCountry = readCountryOfOrigin(peers[0] || row);
            setDefaultCountryOfOrigin(firstCountry);
          }
          setProductForm({
            name: (loadedGroupId ? readParentProductName(row) : '') || row.name || '',
            turkish_name: String(row.turkish_name || '').trim()
              || getRememberedLabelNameSync(
                row.family_sku,
                LABEL_NAME_MEMORY_KIND.PRODUCT_TURKISH,
              ),
            family_sku: row.family_sku || '',
            category_id: row.category_id || '',
            packet_count: row.packet_count == null || row.packet_count === ''
              ? ''
              : String(row.packet_count),
            packet_links: packetLinks,
            has_color_variants: Boolean(row.has_color_variants),
            color_ids: colorIds,
            inventory_mode: row.inventory_mode === WAREHOUSE_INVENTORY_MODE.PACKETS
              ? WAREHOUSE_INVENTORY_MODE.PACKETS
              : WAREHOUSE_INVENTORY_MODE.FINISHED,
            catalog_kind: isSetRow ? 'set' : 'product',
            set_location_id: defaultSetLoc,
            set_components: byLoc[setLocKey] || [{ component_assembly_id: '', quantity: 1 }],
            units_per_carton: row.units_per_carton == null || row.units_per_carton === ''
              ? '1'
              : String(row.units_per_carton),
            accessory_subcategory_ids: readProductAccessorySubcategoryIds(row),
            dim_length: dimFieldValue(row.dim_length),
            dim_width: dimFieldValue(row.dim_width),
            dim_height: dimFieldValue(row.dim_height),
            farm_catalog_number: readFarmCatalogNumber(row),
            pallet_location_number: readPalletLocationNumber(row),
            country_of_origin: readCountryOfOrigin(row),
            ...(isFarmPortal && !isSetRow ? { farm_qty: String(farmQtyOnHand) } : {}),
          });
          if (!isSetRow) {
            const skuKey = normalizeWarehouseProductSku(row.family_sku);
            const farmFlag = isFarmCatalogAssembly(row);
            const floor2Loc = resolveWarehouseFloor2Location(data.locations || []);
            const locForQty = (isFarmPortal && farmStockLocId)
              ? farmStockLocId
              : (isFloor2Portal
                ? String(floor2Loc?.id || '')
                : String(data.warehouseLocationId || WAREHOUSE_FACTORY_LOCATION_ID));
            const peers = (data.assemblies || []).filter((a) => (
              a?.id
              && !isWarehouseSetAssembly(a)
              && isFarmCatalogAssembly(a) === farmFlag
              && normalizeWarehouseProductSku(a.family_sku) === skuKey
            ));
            const list = (peers.length ? peers : [row]).map((a) => ({
              key: String(a.id),
              assemblyId: String(a.id),
              dim_length: dimFieldValue(a.dim_length),
              dim_width: dimFieldValue(a.dim_width),
              dim_height: dimFieldValue(a.dim_height),
              qty: String(inventoryQtyAt(data.assemblyInventory, a.id, locForQty)),
            }));
            setSizeRows(list.length ? list : [emptySizeRow('primary')]);
          }
          setFormReady(true);
        }
      } else if (!newProductFormInitializedRef.current) {
        const defaultSetLoc = data.warehouseLocationId || WAREHOUSE_FACTORY_LOCATION_ID;
        const copySku = normalizeWarehouseProductSku(searchParams.get('sku') || '');
        const copyName = String(searchParams.get('name') || '').trim();
        setProductForm({
          ...emptyProductForm,
          family_sku: copySku || emptyProductForm.family_sku,
          name: copyName || emptyProductForm.name,
          inventory_mode: (createPortal === 'warehouse-farm-1' || createPortal === 'warehouse-products')
            ? WAREHOUSE_INVENTORY_MODE.FINISHED
            : emptyProductForm.inventory_mode,
          catalog_kind: createPortal === 'warehouse-products' ? 'product' : newKind,
          set_location_id: defaultSetLoc,
          set_components: (createPortal !== 'warehouse-products' && newKind === 'set')
            ? [{ component_assembly_id: '', quantity: 1 }]
            : [],
        });
        setSizeRows([emptySizeRow('primary')]);
        newProductFormInitializedRef.current = true;
        setFormReady(true);
      }
    } catch (err) {
      setError(err?.message || 'Failed to load');
    } finally {
      setLoading(false);
    }
  }, [
    applyCatalogSnapshot,
    createPortal,
    farmWarehouseKey,
    isFarmPortal,
    isFloor1Portal,
    isFloor2Portal,
    isNew,
    productId,
    newKind,
    searchParams,
  ]);

  const warehouseSetRecipeLocationId = warehouseLocationId || WAREHOUSE_FACTORY_LOCATION_ID;

  useEffect(() => {
    if (!warehouseSetRecipeLocationId) return;
    setProductForm((f) => {
      if (f.catalog_kind !== 'set') return f;
      if (String(f.set_location_id) === String(warehouseSetRecipeLocationId)) return f;
      return { ...f, set_location_id: warehouseSetRecipeLocationId };
    });
  }, [warehouseSetRecipeLocationId]);

  const refreshCatalogLists = useCallback(async () => {
    try {
      const data = await fetchWarehouseCatalog();
      applyCatalogSnapshot(data);
    } catch {
      /* keep existing lists */
    }
  }, [applyCatalogSnapshot]);

  useEffect(() => {
    newProductFormInitializedRef.current = false;
    setFormReady(false);
  }, [productId, isNew, newKind]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshCatalogLists();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [refreshCatalogLists]);

  useEffect(() => {
    if (grantLoading) return;
    if (isNew) {
      if (!canAddProduct) {
        navigate(isFarmPortal ? returnPath : '/warehouse-products', { replace: true });
        return;
      }
    } else if (!canManage && !(isFarmPortal && canAddProduct)) {
      navigate(isFarmPortal ? returnPath : '/warehouse-products', { replace: true });
      return;
    }
    if (isNew && !allowSetCreate && searchParams.get('kind') === 'set') {
      navigate('/warehouse-products/new', { replace: true });
      return;
    }
    if (warehouseBoxModal) return;
    load();
  }, [
    allowSetCreate,
    canAddProduct,
    canManage,
    grantLoading,
    isFarmPortal,
    isNew,
    load,
    navigate,
    returnPath,
    rtTick,
    searchParams,
    warehouseBoxModal,
  ]);

  const editingProductId = isNew ? null : productId;

  const linkedPacketIds = useMemo(
    () => new Set((productForm.packet_links || []).map((l) => String(l.packet_id))),
    [productForm.packet_links],
  );

  const packetAssignmentsByPacketId = useMemo(
    () => buildPacketAssemblyAssignments(assemblyPacketRows, packets, assemblies),
    [assemblyPacketRows, packets, assemblies],
  );

  const packetPickSearchBuckets = useMemo(() => {
    const q = packetPickSearch.trim().toLowerCase();
    if (!q) return { addable: [], shared: [], alreadyLinked: [] };
    const matches = (packets || []).filter(
      (p) => String(p.sku || '').toLowerCase().includes(q)
        || String(p.name || '').toLowerCase().includes(q),
    );
    const addable = [];
    const shared = [];
    const alreadyLinked = [];
    const pid = editingProductId ? String(editingProductId) : null;
    matches.forEach((p) => {
      if (linkedPacketIds.has(String(p.id))) {
        alreadyLinked.push(p);
        return;
      }
      const owners = (packetAssignmentsByPacketId.get(String(p.id)) || [])
        .filter((a) => !pid || String(a.id) !== pid);
      if (owners.length) shared.push({ packet: p, owners });
      else addable.push(p);
    });
    return {
      addable: addable.slice(0, 12),
      shared: shared.slice(0, 8),
      alreadyLinked: alreadyLinked.slice(0, 4),
    };
  }, [packetPickSearch, packets, editingProductId, linkedPacketIds, packetAssignmentsByPacketId]);

  const packetPickSearchResults = packetPickSearchBuckets.addable;

  const linkedPacketsForForm = useMemo(() => {
    const byId = new Map((packets || []).map((p) => [String(p.id), p]));
    return (productForm.packet_links || [])
      .map((link) => {
        const packet = byId.get(String(link.packet_id));
        if (!packet) return null;
        return {
          link,
          packet,
          qty_per_unit: Math.max(1, Number(link.qty_per_unit) || 1),
        };
      })
      .filter(Boolean)
      .sort((a, b) => Number(a.packet.packet_number) - Number(b.packet.packet_number));
  }, [packets, productForm.packet_links]);

  const productFormBomPreview = useMemo(() => {
    const required = Number(productForm.packet_count);
    if (!Number.isFinite(required) || required < 1) return null;
    const selected = linkedPacketsForForm.map((row) => ({
      ...row.packet,
      qty_per_unit: row.qty_per_unit,
    }));
    return analyzeAssemblyPacketBom(required, selected);
  }, [linkedPacketsForForm, productForm.packet_count]);

  const addPacketToProduct = useCallback((id) => {
    const packetId = String(id);
    if (!packetId || linkedPacketIds.has(packetId)) return;
    const packet = (packets || []).find((p) => String(p.id) === packetId);
    const defaultQty = Math.max(1, Number(packet?.qty_per_unit) || 1);
    setProductForm((f) => ({
      ...f,
      packet_links: [...(f.packet_links || []), { packet_id: packetId, qty_per_unit: defaultQty }],
    }));
  }, [linkedPacketIds, packets]);

  const removePacketFromProduct = (packetId) => {
    setProductForm((f) => ({
      ...f,
      packet_links: (f.packet_links || []).filter((l) => String(l.packet_id) !== String(packetId)),
    }));
  };

  const setLinkedPacketQty = (packetId, rawQty) => {
    const qty = Math.max(1, Number(rawQty) || 1);
    setProductForm((f) => ({
      ...f,
      packet_links: (f.packet_links || []).map((l) => (
        String(l.packet_id) === String(packetId) ? { ...l, qty_per_unit: qty } : l
      )),
    }));
  };

  const colorCatalogById = useMemo(
    () => new Map((variantColors || []).map((c) => [String(c.id), c])),
    [variantColors],
  );

  const colorsByAssembly = useMemo(() => {
    const out = new Map();
    for (const row of assemblyColors || []) {
      const color = colorCatalogById.get(String(row.color_id));
      if (!color) continue;
      const key = String(row.assembly_id);
      if (!out.has(key)) out.set(key, []);
      out.get(key).push(color);
    }
    return out;
  }, [assemblyColors, colorCatalogById]);

  const linkedProductColors = useMemo(
    () => (productForm.color_ids || [])
      .map((id) => colorCatalogById.get(String(id)))
      .filter(Boolean),
    [productForm.color_ids, colorCatalogById],
  );

  const linkedProductColorIds = useMemo(
    () => new Set((productForm.color_ids || []).map((id) => String(id))),
    [productForm.color_ids],
  );

  const colorDraftSuggestions = useMemo(() => {
    const q = colorDraft.trim().toLowerCase();
    if (!q) return [];
    return (variantColors || [])
      .filter((c) => String(c.name || '').toLowerCase().includes(q))
      .filter((c) => !linkedProductColorIds.has(String(c.id)))
      .slice(0, 10);
  }, [colorDraft, variantColors, linkedProductColorIds]);

  const exactColorDraftMatch = useMemo(() => {
    const key = normalizeWarehouseColorKey(colorDraft);
    if (!key) return null;
    return (variantColors || []).find(
      (c) => normalizeWarehouseColorKey(c.name) === key
        || normalizeWarehouseColorKey(c.name_key) === key,
    ) || null;
  }, [colorDraft, variantColors]);

  const addColorIdToProduct = (colorId) => {
    const id = String(colorId);
    if (!id || linkedProductColorIds.has(id)) return;
    setProductForm((f) => ({
      ...f,
      has_color_variants: true,
      color_ids: [...(f.color_ids || []), id],
    }));
    setColorDraft('');
  };

  const removeColorFromProduct = (colorId) => {
    setProductForm((f) => ({
      ...f,
      color_ids: (f.color_ids || []).filter((id) => String(id) !== String(colorId)),
    }));
  };

  const commitColorDraft = async () => {
    const trimmed = colorDraft.trim();
    if (!trimmed || colorPickBusy) return;
    setColorPickBusy(true);
    setError('');
    try {
      const existing = exactColorDraftMatch
        || (variantColors || []).find(
          (c) => normalizeWarehouseColorKey(c.name) === normalizeWarehouseColorKey(trimmed),
        );
      const color = existing || await findOrCreateWarehouseColor(trimmed);
      if (!existing) {
        setVariantColors((prev) => [...(prev || []), color].sort(
          (a, b) => String(a.name).localeCompare(String(b.name)),
        ));
      }
      addColorIdToProduct(color.id);
    } catch (err) {
      setError(err?.message || 'Could not add color');
    } finally {
      setColorPickBusy(false);
    }
  };

  const handleAddCategory = async () => {
    const trimmed = newCategoryName.trim();
    if (!trimmed || categoryAddBusy) return;
    setCategoryAddBusy(true);
    setError('');
    try {
      const category = await findOrCreateWarehouseCategory(trimmed);
      setCategories((prev) => {
        const next = [...(prev || []).filter((c) => String(c.id) !== String(category.id)), category];
        next.sort((a, b) => String(a.name).localeCompare(String(b.name)));
        return next;
      });
      setProductForm((f) => ({ ...f, category_id: category.id }));
      setNewCategoryName('');
    } catch (err) {
      setError(err?.message || 'Could not add category');
    } finally {
      setCategoryAddBusy(false);
    }
  };

  const handleGenerateProductName = useCallback(async () => {
    if (nameGenBusy || saving) return;
    setNameGenBusy(true);
    setError('');
    try {
      const next = await suggestUnusedProductionBaseName({
        excludeAssemblyId: isNew ? '' : productId,
        farmCatalog: isFarmPortal,
      });
      if (!next) throw new Error('Could not generate a name.');
      setProductForm((f) => ({ ...f, name: next }));
    } catch (err) {
      setError(err?.message || 'Could not generate a name.');
    } finally {
      setNameGenBusy(false);
    }
  }, [isFarmPortal, isNew, nameGenBusy, productId, saving]);

  const handleGenerateProductSku = useCallback(async () => {
    setSkuGenBusy(true);
    setError('');
    try {
      const generated = await generateUniqueWarehouseSku({
        excludeAssemblyId: isNew ? null : productId,
        farmCatalog: isFarmPortal,
      });
      setProductForm((f) => ({ ...f, family_sku: generated }));
    } catch (err) {
      setError(err?.message || 'Could not generate SKU.');
    } finally {
      setSkuGenBusy(false);
    }
  }, [isFarmPortal, isNew, productId]);


  const stockQtyForCreateLabel = (payload, farmQty) => {
    if (isFarmPortal) return Math.max(0, Math.floor(Number(farmQty ?? payload?.farm_qty) || 0));
    if (isFloor2Portal) return Math.max(0, Math.floor(Number(payload?.floor2_wip_qty) || 0));
    return Math.max(0, Math.floor(Number(payload?.floor1_qty) || 0));
  };

  const openLabelPrintForSavedProduct = (saved, payload, farmQty) => {
    const assembly = {
      ...(saved && typeof saved === 'object' ? saved : {}),
      id: saved?.id,
      name: payload?.name || saved?.name,
      family_sku: payload?.family_sku || saved?.family_sku,
      dim_length: saved?.dim_length ?? payload?.dim_length,
      dim_width: saved?.dim_width ?? payload?.dim_width,
      dim_height: saved?.dim_height ?? payload?.dim_height,
      farm_catalog_number: payload?.farm_catalog_number,
      metadata: {
        ...((saved?.metadata && typeof saved.metadata === 'object') ? saved.metadata : {}),
        farm_catalog_number: payload?.farm_catalog_number
          || saved?.metadata?.farm_catalog_number
          || '',
      },
    };
    const colorRecords = (variantColors || []).filter((c) => (
      (payload?.color_ids || []).map(String).includes(String(c.id))
    ));
    const photoFloor = (isFarmPortal || isFloor2Portal) ? 'floor2' : 'floor1';
    const item = warehouseLabelPrintItemFromRow(
      assembly,
      stockQtyForCreateLabel(payload, farmQty),
      { colorRecords, photoFloor },
    );
    if (!item) {
      setError('Name and SKU are required to print a label.');
      navigate(returnPath);
      return;
    }
    setLabelPrintItem(item);
  };

  const closeCreateLabelPrint = () => {
    setLabelPrintItem(null);
    navigate(returnPath);
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    if (saveInFlightRef.current || saving) return;
    saveInFlightRef.current = true;
    if (!warehouseLocationId) {
      saveInFlightRef.current = false;
      setError('Warehouse location is not configured — cannot link packets. Check Locations settings.');
      return;
    }
    const savingSet = !isWarehousePortal && productForm.catalog_kind === 'set';
    if (savingSet) {
      if (String(productForm.set_location_id) !== String(warehouseSetRecipeLocationId)) {
        saveInFlightRef.current = false;
        setError('Set recipe location must be Warehouse (factory).');
        return;
      }
      const validLines = (productForm.set_components || []).filter(
        (line) => String(line?.component_assembly_id || '').trim(),
      );
      if (!validLines.length) {
        saveInFlightRef.current = false;
        setError('Add at least one product to this set.');
        return;
      }
    }
    setSaving(true);
    setError('');
    try {
      let resolvedCategoryId = productForm.category_id;
      if (isFarmPortal && !String(resolvedCategoryId || '').trim() && newCategoryName.trim()) {
        const category = await findOrCreateWarehouseCategory(newCategoryName.trim());
        resolvedCategoryId = category.id;
        setCategories((prev) => {
          const next = [...(prev || []).filter((c) => String(c.id) !== String(category.id)), category];
          next.sort((a, b) => String(a.name).localeCompare(String(b.name)));
          return next;
        });
        setNewCategoryName('');
      }
      if (isGroupedForm) {
        const cleaned = (variantDrafts || []).filter((v) => String(v.variant_name || '').trim());
        if (!cleaned.length) {
          setError('Add at least one variant with a name.');
          setSaving(false);
          saveInFlightRef.current = false;
          return;
        }
        const missingCountry = cleaned.some((v) => !v.assemblyId && !String(v.country_of_origin || '').trim());
        if (missingCountry) {
          setCountryFieldError(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
          setError(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
          setSaving(false);
          saveInFlightRef.current = false;
          return;
        }
        setCountryFieldError('');
        if (!createOperationIdRef.current) {
          createOperationIdRef.current = generateProductCreateOperationId();
        }
        const { group, variants: savedVariants } = await saveWarehouseProductWithVariants({
          name: productForm.name,
          product_group_id: productGroupId || undefined,
          create_operation_id: createOperationIdRef.current,
          require_country_of_origin: cleaned.some((v) => !v.assemblyId),
          ...(productForm.image_url ? { image_url: productForm.image_url } : {}),
          ...(productForm.description != null && String(productForm.description).trim() !== ''
            ? { description: productForm.description }
            : {}),
          category_id: resolvedCategoryId || productForm.category_id || null,
          create_portal: createPortal,
          catalog_scope: createPortal,
          inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
          warehouse_location_id: warehouseLocationId,
          variants: cleaned.map((v) => ({
            client_key: v.key,
            ...(v.assemblyId ? { id: v.assemblyId, family_sku: v.family_sku } : {}),
            variant_name: String(v.variant_name).trim(),
            name: `${productForm.name} ${String(v.variant_name).trim()}`.trim(),
            dim_length: v.dim_length,
            dim_width: v.dim_width,
            dim_height: v.dim_height,
            ...(!v.assemblyId ? (
              isFarmPortal
                ? { farm_qty: v.farm_qty }
                : (createPortal === 'warehouse-floor-2'
                  ? { floor2_wip_qty: v.farm_qty }
                  : { floor1_qty: v.farm_qty })
            ) : {}),
            inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
            create_portal: createPortal,
            warehouse_location_id: warehouseLocationId,
            category_id: resolvedCategoryId || productForm.category_id || null,
            country_of_origin: v.country_of_origin || '',
          })),
        });
        if (parentPhotoFile && group?.id) {
          await uploadWarehouseProductGroupImage(group.id, parentPhotoFile);
        }
        const savedByKey = new Map(
          (savedVariants || []).map((row) => [String(row.client_key || '').trim(), row]),
        );
        for (let i = 0; i < cleaned.length; i += 1) {
          const file = cleaned[i].photoFile;
          const aid = savedByKey.get(String(cleaned[i].key || '').trim())?.id;
          if (file && aid) await uploadWarehouseAssemblyImage(aid, file);
        }
        setSaving(false);
        saveInFlightRef.current = false;
        navigate(returnPath);
        return group;
      }
      const normalizedSku = normalizeWarehouseProductSku(productForm.family_sku);
      if (!normalizedSku) {
        setError('Product SKU is required.');
        setSaving(false);
        saveInFlightRef.current = false;
        return;
      }
      const nameCheck = await checkProductionProductName(productForm.name, {
        excludeAssemblyId: isNew ? '' : productId,
        farmCatalog: isFarmPortal,
      });
      const skuPeer = (assemblies || []).find((row) => (
        isFarmCatalogAssembly(row) === isFarmPortal
        && String(row.family_sku || '').trim()
        && String(row.family_sku).trim().toUpperCase() === normalizedSku
        && String(row.id) !== String(productId || '')
      ));
      if (nameCheck?.taken && !skuPeer) {
        setError(formatProductionNameClashMessage(nameCheck));
        setSaving(false);
        saveInFlightRef.current = false;
        return;
      }
      const finishedOnly = isWarehousePortal
        || productForm.inventory_mode === WAREHOUSE_INVENTORY_MODE.FINISHED;
      const turkishName = isWarehousePortal ? '' : String(productForm.turkish_name || '').trim();
      let farmStockLocationId = warehouseLocationId;
      let farmStockQty = null;
      if (isFarmPortal && !savingSet) {
        const { data: locRows, error: locErr } = await db.from('locations').select('id, name, metadata');
        if (locErr) throw new Error(locErr.message || 'Failed to load farm warehouse locations');
        const farmLoc = resolveFarmGroupWarehouseByKey(locRows || [], farmWarehouseKey);
        if (!farmLoc?.id) {
          throw new Error('Farm warehouse location is not configured — run node scripts/ensureFarmWarehouseLocation.js');
        }
        farmStockLocationId = farmLoc.id;
        farmStockQty = Math.max(0, Math.floor(Number(productForm.farm_qty) || 0));
      }
      const typedUnitsPerBox = finishedOnly
        ? assemblyUnitsPerCarton({ units_per_carton: productForm.units_per_carton })
        : 1;
      const floorStockFromBoxes = (raw) => {
        const boxes = Math.max(0, Math.floor(Number(raw) || 0));
        if (typedUnitsPerBox <= 1) return boxes;
        return finishedUnitsFromBoxCount(boxes, typedUnitsPerBox);
      };
      const dimRows = (sizeRows || []).filter((r) => (
        String(r.dim_length || '').trim()
        || String(r.dim_width || '').trim()
        || String(r.dim_height || '').trim()
        || String(r.qty || '').trim()
      ));
      const sizeList = dimRows.length ? dimRows : [emptySizeRow('primary')];
      if (!savingSet) {
        const seenDims = new Set();
        sizeList.forEach((r) => {
          const k = warehouseAssemblyDimensionKey(r);
          if (k === '||') return;
          if (seenDims.has(k)) {
            throw new Error('Each size must have different dimensions.');
          }
          seenDims.add(k);
        });
      }
      const primarySize = sizeList[0];
      const primaryQtyRaw = primarySize?.qty;
      if (isFarmPortal && !savingSet) {
        farmStockQty = Math.max(0, Math.floor(Number(primaryQtyRaw) || 0));
      }
      if (isNew && !String(productForm.country_of_origin || '').trim()) {
        setCountryFieldError(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
        setError(COUNTRY_OF_ORIGIN_REQUIRED_MESSAGE);
        setSaving(false);
        saveInFlightRef.current = false;
        return;
      }
      setCountryFieldError('');
      const productPayload = {
        ...productForm,
        catalog_kind: isWarehousePortal ? 'product' : productForm.catalog_kind,
        category_id: resolvedCategoryId || productForm.category_id,
        farm_catalog_number: productForm.farm_catalog_number,
        turkish_name: turkishName || null,
        inventory_mode: finishedOnly
          ? WAREHOUSE_INVENTORY_MODE.FINISHED
          : productForm.inventory_mode,
        ...(isWarehousePortal && !savingSet
          ? {
            has_color_variants: false,
            color_ids: [],
            packet_count: '',
            packet_links: [],
          }
          : {}),
        units_per_carton: finishedOnly ? productForm.units_per_carton : '1',
        family_sku: normalizedSku,
        dim_length: primarySize?.dim_length ?? productForm.dim_length,
        dim_width: primarySize?.dim_width ?? productForm.dim_width,
        dim_height: primarySize?.dim_height ?? productForm.dim_height,
        farm_qty: farmStockQty != null ? farmStockQty : (primaryQtyRaw ?? productForm.farm_qty),
        floor1_qty: (!isFarmPortal && !isFloor2Portal) ? (primaryQtyRaw ?? productForm.floor1_qty) : productForm.floor1_qty,
        floor2_wip_qty: isFloor2Portal ? (primaryQtyRaw ?? productForm.floor2_wip_qty) : productForm.floor2_wip_qty,
        country_of_origin: productForm.country_of_origin || '',
        accessory_subcategory_ids: productForm.accessory_subcategory_ids || [],
        pallet_location_number: productForm.pallet_location_number || '',
        set_location_id: savingSet ? warehouseSetRecipeLocationId : undefined,
        set_components: savingSet
          ? (productForm.set_components || []).filter((line) => String(line?.component_assembly_id || '').trim())
          : [],
      };
      setProductForm(productPayload);
      const saved = await saveWarehouseAssembly(
        {
          ...productPayload,
          floor1_qty: floorStockFromBoxes(productPayload.floor1_qty),
          floor2_wip_qty: floorStockFromBoxes(productPayload.floor2_wip_qty),
          create_portal: createPortal,
          require_country_of_origin: isNew,
          location_ids: savingSet ? (productPayload.location_ids || []) : [],
          warehouse_location_id: farmStockLocationId || warehouseLocationId,
          ...(farmStockLocationId ? { farm_stock_location_id: farmStockLocationId } : {}),
        },
        { id: editingProductId },
      );
      if (productForm.turkish_name?.trim()) {
        rememberLabelNameSync({
          sku: normalizedSku,
          kind: LABEL_NAME_MEMORY_KIND.PRODUCT_TURKISH,
          name: productForm.turkish_name.trim(),
        });
      }
      const assemblyId = saved?.id;
      if (isFarmPortal && !savingSet && assemblyId && farmStockLocationId && farmStockQty != null) {
        await postSetFarmProductStock(assemblyId, farmStockQty, farmStockLocationId);
      }
      if (isFarmPortal && !savingSet && pendingFarmWipFile && assemblyId) {
        let uploadPeers = assemblies;
        if (!saved?.warehouse_floor2_assembly_id) {
          try {
            const fresh = await fetchWarehouseCatalog();
            uploadPeers = fresh.assemblies || assemblies;
          } catch {
            /* use cached assemblies */
          }
        }
        const uploadTargetId = saved?.warehouse_floor2_assembly_id
          || resolveSkuFamilyFloor2ImageAssembly(
            { id: assemblyId, family_sku: normalizedSku },
            uploadPeers,
          )?.id
          || assemblyId;
        const squareFile = await fileToSquareCatalogImage(pendingFarmWipFile, undefined, { fit: 'contain' });
        await uploadWarehouseFloor2WipImage(uploadTargetId, squareFile);
        if (pendingFarmWipPreview) URL.revokeObjectURL(pendingFarmWipPreview);
        setPendingFarmWipFile(null);
        setPendingFarmWipPreview('');
      }
      if (!isFarmPortal && !savingSet && pendingFarmWipFile && assemblyId) {
        const squareFile = await fileToSquareCatalogImage(pendingFarmWipFile, undefined, { fit: 'contain' });
        if (isFloor2Portal) {
          await uploadWarehouseFloor2WipImage(assemblyId, squareFile);
        } else {
          await uploadWarehouseAssemblyImage(assemblyId, squareFile);
        }
        if (pendingFarmWipPreview) URL.revokeObjectURL(pendingFarmWipPreview);
        setPendingFarmWipFile(null);
        setPendingFarmWipPreview('');
      }
      if (!savingSet && assemblyId && sizeList.length > 1) {
        const extraLoc = isFarmPortal
          ? farmStockLocationId
          : (isFloor2Portal
            ? (resolveWarehouseFloor2Location((await db.from('locations').select('id, name')).data || [])?.id)
            : (warehouseLocationId || WAREHOUSE_FACTORY_LOCATION_ID));
        for (const extra of sizeList.slice(1)) {
          const extraQty = floorStockFromBoxes(extra.qty);
          if (extra.assemblyId && String(extra.assemblyId) !== String(assemblyId)) {
            await patchWarehouseAssemblyFields(extra.assemblyId, {
              name: productPayload.name,
              category_id: productPayload.category_id,
              dim_length: extra.dim_length,
              dim_width: extra.dim_width,
              dim_height: extra.dim_height,
            });
            if (extraLoc) await setWarehouseAssemblyQuantity(extra.assemblyId, extraLoc, extraQty);
            continue;
          }
          await saveWarehouseAssembly(
            {
              ...productPayload,
              dim_length: extra.dim_length,
              dim_width: extra.dim_width,
              dim_height: extra.dim_height,
              floor1_qty: (!isFarmPortal && !isFloor2Portal) ? extraQty : 0,
              floor2_wip_qty: isFloor2Portal ? extraQty : 0,
              farm_qty: isFarmPortal ? extraQty : 0,
              image_url: saved?.image_url || '',
              thumbnail_url: saved?.thumbnail_url || '',
              create_portal: createPortal,
              location_ids: [],
              warehouse_location_id: farmStockLocationId || warehouseLocationId,
              ...(farmStockLocationId ? { farm_stock_location_id: farmStockLocationId } : {}),
            },
            { id: undefined },
          );
        }
      }
      const assemblyLike = {
        inventory_mode: saved?.inventory_mode ?? productPayload.inventory_mode,
        units_per_carton: saved?.units_per_carton ?? productPayload.units_per_carton,
      };
      const boxPackets = linkedPacketsForForm.map((row) => ({
        ...row.packet,
        qty_per_unit: row.qty_per_unit,
      }));
      const packetBoxPrompt = finishedBoxReceivingPrompt(assemblyLike, boxPackets);
      const floor2QtyCaptured = isNew
        && createPortal === 'warehouse-floor-2'
        && !savingSet
        && String(productPayload.floor2_wip_qty ?? '').trim() !== '';
      const floor1QtyCaptured = isNew
        && (isFloor1Portal || createPortal === 'warehouse-products')
        && !savingSet
        && String(productPayload.floor1_qty ?? '').trim() !== '';
      const farmQtyCaptured = isFarmPortal && !savingSet;
      const showBoxModal = !savingSet
        && warehouseLocationId
        && assemblyId
        && !floor2QtyCaptured
        && !floor1QtyCaptured
        && !farmQtyCaptured
        && shouldPromptWarehouseBoxQtyOnProductSave(assemblyLike);
      const wantPrint = saveIntentRef.current === 'print' && canPrintLabels && !savingSet;
      if (showBoxModal && !wantPrint) {
        const unitsPerBox = assemblyUnitsPerCarton(assemblyLike);
        let currentBoxes = 0;
        if (packetBoxPrompt?.packet) {
          const invRow = (packetInventory || []).find(
            (row) => String(row.packet_id) === String(packetBoxPrompt.packet.id)
              && String(row.location_id) === String(warehouseLocationId),
          );
          currentBoxes = Math.max(0, Math.floor(Number(invRow?.quantity) || 0));
        } else {
          const asmInv = (assemblyInventory || []).find(
            (row) => String(row.assembly_id) === String(assemblyId)
              && String(row.location_id) === String(warehouseLocationId),
          );
          const units = Math.max(0, Math.floor(Number(asmInv?.quantity) || 0));
          currentBoxes = boxCountFromFinishedUnits(units, unitsPerBox);
        }
        setWarehouseBoxModal({
          productName: productPayload.name,
          assemblyId,
          unitsPerBox,
          boxes: String(currentBoxes),
          saveTarget: packetBoxPrompt?.packet ? 'packet' : 'assembly',
          packet: packetBoxPrompt?.packet || null,
        });
      } else if (wantPrint) {
        openLabelPrintForSavedProduct(saved, productPayload, farmStockQty);
      } else {
        navigate(returnPath);
      }
    } catch (err) {
      setError(err?.message || 'Save failed');
    } finally {
      saveIntentRef.current = 'list';
      setSaving(false);
      saveInFlightRef.current = false;
    }
  };

  const leaveAfterBoxModal = () => {
    setWarehouseBoxModal(null);
    navigate(returnPath);
  };

  const submitWarehouseBoxModal = async () => {
    if (!warehouseBoxModal || !warehouseLocationId) {
      leaveAfterBoxModal();
      return;
    }
    const boxes = Math.max(0, Math.floor(Number(warehouseBoxModal.boxes) || 0));
    setWarehouseBoxModalSaving(true);
    setError('');
    try {
      if (warehouseBoxModal.saveTarget === 'packet' && warehouseBoxModal.packet?.id) {
        await setWarehousePacketQuantity(
          warehouseBoxModal.packet.id,
          warehouseLocationId,
          boxes,
        );
      } else if (warehouseBoxModal.assemblyId) {
        const units = finishedUnitsFromBoxCount(boxes, warehouseBoxModal.unitsPerBox);
        await setWarehouseAssemblyQuantity(
          warehouseBoxModal.assemblyId,
          warehouseLocationId,
          units,
        );
      }
      leaveAfterBoxModal();
    } catch (err) {
      setError(err?.message || 'Failed to save box quantity');
    } finally {
      setWarehouseBoxModalSaving(false);
    }
  };

  const warehouseBoxModalUnits = warehouseBoxModal
    ? finishedUnitsFromBoxCount(warehouseBoxModal.boxes, warehouseBoxModal.unitsPerBox)
    : 0;

  const productFormFinishedOnly = isWarehousePortal
    || productForm.inventory_mode === WAREHOUSE_INVENTORY_MODE.FINISHED;
  const isSetForm = !isWarehousePortal && productForm.catalog_kind === 'set';

  const farmWipImageAssembly = useMemo(() => {
    if ((!isFarmPortal && !isWarehousePortal) || isNew || isSetForm) return null;
    const row = (assemblies || []).find((a) => String(a.id) === String(productId))
      || { id: productId, family_sku: productForm.family_sku };
    return resolveSkuFamilyFloor2ImageAssembly(row, assemblies) || row;
  }, [assemblies, isFarmPortal, isNew, isSetForm, isWarehousePortal, productForm.family_sku, productId]);

  const floor2WipImageAssembly = useMemo(() => {
    if (!isFloor2Portal || isNew || isSetForm) return null;
    return (assemblies || []).find((a) => String(a.id) === String(productId))
      || { id: productId, family_sku: productForm.family_sku };
  }, [assemblies, isFloor2Portal, isNew, isSetForm, productForm.family_sku, productId]);

  useEffect(() => () => {
    if (pendingFarmWipPreview) URL.revokeObjectURL(pendingFarmWipPreview);
  }, [pendingFarmWipPreview]);

  const onPendingFarmWipPhoto = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (pendingFarmWipPreview) URL.revokeObjectURL(pendingFarmWipPreview);
    if (!file) {
      setPendingFarmWipFile(null);
      setPendingFarmWipPreview('');
      return;
    }
    setPendingFarmWipFile(file);
    setPendingFarmWipPreview(URL.createObjectURL(file));
  };

  const componentProductOptions = useMemo(
    () => (assemblies || []).filter((a) => {
      if (!isWarehouseProductAssembly(a)) return false;
      if (!isNew && String(a.id) === String(productId)) return false;
      if (isFarmPortal) return isFarmCatalogAssembly(a);
      return !isFarmCatalogAssembly(a);
    }),
    [assemblies, isFarmPortal, isNew, productId],
  );

  const componentProductById = useMemo(
    () => new Map(componentProductOptions.map((a) => [String(a.id), a])),
    [componentProductOptions],
  );

  const componentOptionLabel = useCallback((assemblyId) => {
    const a = componentProductById.get(String(assemblyId || ''));
    if (!a) return '';
    return formatWarehouseAssemblySelectLabel(
      a,
      colorsByAssembly.get(String(a.id)) || [],
    );
  }, [componentProductById, colorsByAssembly]);

  const filterComponentProductOptions = useCallback((query) => {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return componentProductOptions.slice(0, 30);
    return componentProductOptions.filter((a) => {
      const colors = colorsByAssembly.get(String(a.id)) || [];
      const label = formatWarehouseAssemblySelectLabel(a, colors).toLowerCase();
      if (label.includes(q)) return true;
      if (String(a.family_sku || '').toLowerCase().includes(q)) return true;
      if (String(a.name || '').toLowerCase().includes(q)) return true;
      return colors.some((c) => String(c.name || '').toLowerCase().includes(q));
    }).slice(0, 25);
  }, [componentProductOptions, colorsByAssembly]);

  useEffect(() => {
    if (setComponentPickerOpen == null) return undefined;
    const onDocDown = (e) => {
      if (setComponentPickRef.current?.contains(e.target)) return;
      setSetComponentPickerOpen(null);
    };
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, [setComponentPickerOpen]);

  const pickSetComponent = (rowIndex, pickedAssemblyId) => {
    updateSetComponentLine(rowIndex, { component_assembly_id: pickedAssemblyId });
    setSetComponentPickerOpen(null);
    setSetComponentRowQuery((prev) => {
      const next = { ...prev };
      delete next[rowIndex];
      return next;
    });
  };

  const addSetComponentLine = () => {
    setProductForm((f) => ({
      ...f,
      set_components: [...(f.set_components || []), { component_assembly_id: '', quantity: 1 }],
    }));
  };

  const updateSetComponentLine = (index, patch) => {
    setProductForm((f) => {
      const next = [...(f.set_components || [])];
      next[index] = { ...next[index], ...patch };
      return { ...f, set_components: next };
    });
  };

  const removeSetComponentLine = (index) => {
    setProductForm((f) => ({
      ...f,
      set_components: (f.set_components || []).filter((_, i) => i !== index),
    }));
    setSetComponentRowQuery((prev) => {
      const next = {};
      Object.keys(prev).forEach((key) => {
        const i = Number(key);
        if (i === index) return;
        next[i > index ? i - 1 : i] = prev[key];
      });
      return next;
    });
    setSetComponentPickerOpen((open) => {
      if (open == null) return null;
      if (open === index) return null;
      return open > index ? open - 1 : open;
    });
  };

  if (!canManage && !(canAddProduct && (isNew || isFarmPortal))) return null;

  return (
    <div className={`products-container warehouse-products-page warehouse-product-edit-page${isWarehousePortal ? ' warehouse-product-edit-page--factory' : ''}`}>
      {error ? <div className="warehouse-edit-alert" role="alert">{error}</div> : null}
      {loading || !formReady ? <p>Loading…</p> : (
<form onSubmit={handleSaveProduct} className="product-form warehouse-form-panel warehouse-product-edit-form">
          <header className="warehouse-edit-hero">
            <span className={`warehouse-kind-badge warehouse-kind-badge--${isSetForm ? 'set' : 'product'}`}>
              {isSetForm ? 'Set' : 'Product'}
            </span>
            <h1 className="warehouse-edit-hero__title">
              {isNew
                ? (isSetForm ? 'New set' : (isWarehousePortal ? 'New warehouse product' : 'New product'))
                : (isSetForm ? 'Edit set' : 'Edit product')}
            </h1>
            <p className="warehouse-edit-hero__sub">
              {isSetForm
                ? 'Name, SKU, and the products that make one set.'
                : (isWarehousePortal
                  ? 'Name, SKU, pallet, sizes, and finished qty per box.'
                  : 'Name, SKU, sizes, and warehouse pallet. Extra options stay below.')}
            </p>
          </header>
          <p className="warehouse-edit-section-title warehouse-field--span-full">Details</p>
          <div className="warehouse-form-grid">
          {isNew && allowSetCreate ? (
            <div className="warehouse-field warehouse-field--catalog-type warehouse-field--span-full">
              <label>Catalog type</label>
              <div className="locations-checkbox-group warehouse-catalog-type-options">
                <label>
                  <input
                    type="checkbox"
                    className="locations-checkbox-input"
                    checked={!isSetForm}
                    onChange={(e) => {
                      if (!e.target.checked) return;
                      setProductForm((f) => ({
                        ...f,
                        catalog_kind: 'product',
                        set_components: [],
                      }));
                    }}
                  />
                  <span>Product (built from packets)</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    className="locations-checkbox-input"
                    checked={isSetForm}
                    onChange={(e) => {
                      if (!e.target.checked) return;
                      setProductForm((f) => ({
                        ...f,
                        catalog_kind: 'set',
                        inventory_mode: WAREHOUSE_INVENTORY_MODE.FINISHED,
                        packet_count: '',
                        packet_links: [],
                        set_components: [{ component_assembly_id: '', quantity: 1 }],
                      }));
                    }}
                  />
                  <span>Set (combine finished products)</span>
                </label>
              </div>
            </div>
          ) : null}
          <div className={`warehouse-field warehouse-field--stacked-names${isWarehousePortal ? '' : ' warehouse-field--span-full warehouse-edit-names'}`}>
            <div>
              <label htmlFor="wh-product-name">Name</label>
              <input
                id="wh-product-name"
                required
                placeholder="e.g. Venon Orta Sehpa"
                value={productForm.name}
                onChange={(e) => setProductForm((f) => ({ ...f, name: e.target.value }))}
              />
              {!isWarehousePortal ? (
              <div className="warehouse-generate-sku-row">
                <button
                  type="button"
                  className="warehouse-generate-sku-btn"
                  onClick={handleGenerateProductName}
                  disabled={nameGenBusy || saving}
                  title="Suggest a feminine first name or exotic place name from the production name list"
                >
                  {nameGenBusy ? 'Generating…' : 'Suggest a name'}
                </button>
              </div>
              ) : null}
            </div>
            {!isWarehousePortal ? (
            <div>
              <label htmlFor="wh-product-turkish-name">Turkish Name</label>
              <input
                id="wh-product-turkish-name"
                placeholder="e.g. ürün adı (Türkçe)"
                value={productForm.turkish_name}
                onChange={(e) => setProductForm((f) => ({ ...f, turkish_name: e.target.value }))}
              />
              <p className="warehouse-field-hint">Shown on factory labels and the catalog app.</p>
            </div>
            ) : null}
          </div>
          {isGroupedForm ? (
            <div className="warehouse-field warehouse-field--span-full">
              <label>Default country of origin</label>
              <CountryOfOriginSelect
                id="wh-product-country-default"
                value={defaultCountryOfOrigin}
                error={countryFieldError}
                onChange={(code) => {
                  setDefaultCountryOfOrigin(code);
                  setVariantDrafts((prev) => inheritDefaultCountryOfOrigin(prev, code));
                }}
              />
              <label>Variants</label>
              {(variantDrafts || []).map((row, index) => (
                <div key={row.key} className="warehouse-size-row" style={{ marginBottom: 8 }}>
                  {row.family_sku ? (
                    <span className="warehouse-field-hint" style={{ fontFamily: 'monospace' }}>{row.family_sku}</span>
                  ) : null}
                  <input
                    placeholder="Variant name"
                    value={row.variant_name}
                    onChange={(e) => setVariantDrafts((prev) => prev.map((v, i) => (
                      i === index ? { ...v, variant_name: e.target.value } : v
                    )))}
                  />
                  <input
                    placeholder="L cm"
                    value={row.dim_length}
                    onChange={(e) => setVariantDrafts((prev) => prev.map((v, i) => (
                      i === index ? { ...v, dim_length: e.target.value } : v
                    )))}
                  />
                  <input
                    placeholder="W cm"
                    value={row.dim_width}
                    onChange={(e) => setVariantDrafts((prev) => prev.map((v, i) => (
                      i === index ? { ...v, dim_width: e.target.value } : v
                    )))}
                  />
                  <input
                    placeholder="H cm"
                    value={row.dim_height}
                    onChange={(e) => setVariantDrafts((prev) => prev.map((v, i) => (
                      i === index ? { ...v, dim_height: e.target.value } : v
                    )))}
                  />
                  <CountryOfOriginSelect
                    compact
                    value={row.country_of_origin}
                    onChange={(code) => setVariantDrafts((prev) => prev.map((v, i) => (
                      i === index ? { ...v, country_of_origin: code, countryManual: true } : v
                    )))}
                  />
                  <input
                    placeholder="Qty"
                    value={row.farm_qty}
                    onChange={(e) => setVariantDrafts((prev) => prev.map((v, i) => (
                      i === index ? { ...v, farm_qty: e.target.value } : v
                    )))}
                  />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => setVariantDrafts((prev) => prev.map((v, i) => (
                      i === index ? { ...v, photoFile: e.target.files?.[0] || null } : v
                    )))}
                  />
                  <button
                    type="button"
                    className="warehouse-card-btn"
                    onClick={() => setVariantDrafts((prev) => prev.filter((_, i) => i !== index))}
                    disabled={variantDrafts.length < 2}
                  >
                    Remove
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="warehouse-card-btn"
                onClick={() => setVariantDrafts((prev) => [
                  ...prev,
                  {
                    key: generateVariantClientKey(),
                    variant_name: '',
                    dim_length: '',
                    dim_width: '',
                    dim_height: '',
                    farm_qty: '0',
                    country_of_origin: defaultCountryOfOrigin || '',
                    countryManual: false,
                  },
                ])}
              >
                + Add Variant
              </button>
              <p className="warehouse-field-hint">Each variant gets a 16-digit SKU. The parent has no SKU or stock.</p>
              <label>Parent photo</label>
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setParentPhotoFile(e.target.files?.[0] || null)}
              />
            </div>
          ) : null}
          {!isGroupedForm ? (
          <div className="warehouse-field">
            <label htmlFor="wh-product-country">Country of origin</label>
            <CountryOfOriginSelect
              id="wh-product-country"
              value={productForm.country_of_origin}
              error={countryFieldError}
              onChange={(code) => {
                setCountryFieldError('');
                setProductForm((f) => ({ ...f, country_of_origin: code }));
              }}
            />
          </div>
          ) : null}
          {!isGroupedForm ? (
          <div className="warehouse-field">
            <label htmlFor="wh-product-sku">SKU</label>
            <input
              id="wh-product-sku"
              required={!isGroupedForm}
              placeholder="e.g. 22VEM3300COCZ"
              value={productForm.family_sku}
              onChange={(e) => setProductForm((f) => ({ ...f, family_sku: e.target.value.toUpperCase() }))}
              onBlur={(e) => {
                const normalized = normalizeWarehouseProductSku(e.target.value);
                if (normalized && normalized !== e.target.value.trim()) {
                  setProductForm((f) => ({ ...f, family_sku: normalized }));
                }
                const sku = normalized || String(e.target.value || '').trim();
                if (!isNew || !isFarmPortal || !sku) {
                  setFarmFloor2SkuHint('');
                  return;
                }
                const hit = findAssemblyBySkuInScope(assemblies, sku, { farmCatalog: false });
                if (!hit) {
                  setFarmFloor2SkuHint('');
                  return;
                }
                setFarmFloor2SkuHint(`Matches Floor 2: ${hit.name || hit.family_sku}`);
                setProductForm((f) => ({
                  ...f,
                  family_sku: sku,
                  name: String(f.name || '').trim() ? f.name : (hit.name || f.name),
                  category_id: f.category_id || hit.category_id || '',
                  dim_length: String(f.dim_length || '').trim() ? f.dim_length : dimFieldValue(hit.dim_length),
                  dim_width: String(f.dim_width || '').trim() ? f.dim_width : dimFieldValue(hit.dim_width),
                  dim_height: String(f.dim_height || '').trim() ? f.dim_height : dimFieldValue(hit.dim_height),
                }));
              }}
              onKeyDown={(e) => {
                if (e.key !== 'Enter') return;
                const normalized = normalizeWarehouseProductSku(e.currentTarget.value);
                if (normalized && normalized !== e.currentTarget.value.trim()) {
                  setProductForm((f) => ({ ...f, family_sku: normalized }));
                }
              }}
              style={{ fontFamily: 'monospace' }}
            />
            {isNew && !isWarehousePortal ? (
              <div className="warehouse-generate-sku-row">
                <button
                  type="button"
                  className="warehouse-generate-sku-btn"
                  onClick={handleGenerateProductSku}
                  disabled={skuGenBusy || saving}
                  title="Generate random 16-character SKU"
                >
                  {skuGenBusy ? 'Generating…' : 'Random SKU'}
                </button>
              </div>
            ) : null}
            {isFarmPortal ? (
              <p className="warehouse-field-hint">
                {farmFloor2SkuHint || 'Type the Floor 2 SKU to link the same product. Farm catalog stays separate.'}
              </p>
            ) : null}
          </div>
          ) : null}
          {!isSetForm ? (
            <div className="warehouse-field">
              <label htmlFor="wh-pallet-location">Pallet #</label>
              <input
                id="wh-pallet-location"
                placeholder="e.g. A-12 or P-04"
                value={productForm.pallet_location_number}
                onChange={(e) => setProductForm((f) => ({
                  ...f,
                  pallet_location_number: e.target.value,
                }))}
                autoComplete="off"
                style={{ fontFamily: 'monospace' }}
              />
              <p className="warehouse-field-hint">
                {isWarehousePortal
                  ? 'Bay or pallet where this SKU sits in the warehouse.'
                  : 'Bay or pallet where this SKU sits on Floor 1.'}
              </p>
            </div>
          ) : null}
          {isWarehousePortal && !isSetForm ? (
            <div className="warehouse-field">
              <label htmlFor="wh-farm-catalog-number">Cat. #</label>
              <input
                id="wh-farm-catalog-number"
                placeholder="Catalog #"
                value={productForm.farm_catalog_number}
                onChange={(e) => setProductForm((f) => ({ ...f, farm_catalog_number: e.target.value }))}
              />
            </div>
          ) : null}
          {!isSetForm ? (
            <div className="warehouse-field warehouse-field--span-full">
              <span className="warehouse-inline-spec__label">Sizes (cm)</span>
              <p className="warehouse-field-hint">
                One SKU can have several sizes. Each size has its own qty.
              </p>
              {sizeRows.map((row, index) => (
                <div key={row.key} className="warehouse-size-row">
                  <span className="warehouse-inline-spec__dims warehouse-inline-spec__dims--labeled">
                    <span className="warehouse-inline-spec__dim-cell">
                      <span className="warehouse-inline-spec__dim-tag">L</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className="warehouse-inline-spec__input warehouse-inline-spec__input--dim"
                        placeholder="Length"
                        aria-label={`Length cm size ${index + 1}`}
                        value={row.dim_length}
                        onChange={(e) => setSizeRows((prev) => prev.map((r) => (
                          r.key === row.key ? { ...r, dim_length: e.target.value } : r
                        )))}
                      />
                    </span>
                    <span className="warehouse-inline-spec__sep" aria-hidden>×</span>
                    <span className="warehouse-inline-spec__dim-cell">
                      <span className="warehouse-inline-spec__dim-tag">W</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className="warehouse-inline-spec__input warehouse-inline-spec__input--dim"
                        placeholder="Width"
                        aria-label={`Width cm size ${index + 1}`}
                        value={row.dim_width}
                        onChange={(e) => setSizeRows((prev) => prev.map((r) => (
                          r.key === row.key ? { ...r, dim_width: e.target.value } : r
                        )))}
                      />
                    </span>
                    <span className="warehouse-inline-spec__sep" aria-hidden>×</span>
                    <span className="warehouse-inline-spec__dim-cell">
                      <span className="warehouse-inline-spec__dim-tag">H</span>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className="warehouse-inline-spec__input warehouse-inline-spec__input--dim"
                        placeholder="Height"
                        aria-label={`Height cm size ${index + 1}`}
                        value={row.dim_height}
                        onChange={(e) => setSizeRows((prev) => prev.map((r) => (
                          r.key === row.key ? { ...r, dim_height: e.target.value } : r
                        )))}
                      />
                    </span>
                  </span>
                  <label className="warehouse-size-row__qty">
                    <span>Qty</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={row.qty}
                      onChange={(e) => setSizeRows((prev) => prev.map((r) => (
                        r.key === row.key ? { ...r, qty: e.target.value } : r
                      )))}
                      aria-label={`Qty size ${index + 1}`}
                    />
                  </label>
                  {sizeRows.length > 1 ? (
                    <button
                      type="button"
                      className="product-form-btn product-form-btn--secondary"
                      onClick={() => setSizeRows((prev) => prev.filter((r) => r.key !== row.key))}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              ))}
              <button
                type="button"
                className="product-form-btn product-form-btn--secondary"
                onClick={() => setSizeRows((prev) => [...prev, emptySizeRow()])}
              >
                Add dimension
              </button>
            </div>
          ) : null}
          <p className="warehouse-edit-section-title warehouse-field--span-full">Category &amp; photo</p>
          {isFarmPortal && !isSetForm && !isWarehousePortal ? (
            <div className="warehouse-field">
              <label htmlFor="wh-farm-catalog-number">Cat. #</label>
              <input
                id="wh-farm-catalog-number"
                placeholder="Catalog / color #"
                value={productForm.farm_catalog_number}
                onChange={(e) => setProductForm((f) => ({ ...f, farm_catalog_number: e.target.value }))}
              />
              <p className="warehouse-field-hint">
                Optional. Saved on Farm, PEP, Lubambe, Factory, and Exterior Room. Enter on this form or on the warehouse list.
              </p>
            </div>
          ) : null}
          {isFarmPortal && !isSetForm && isNew && !isWarehousePortal ? (
            <div className="warehouse-field warehouse-field--span-full">
              <label htmlFor="wh-farm-wip-photo">Product photo (optional)</label>
              <input
                id="wh-farm-wip-photo"
                type="file"
                accept="image/*"
                onChange={onPendingFarmWipPhoto}
              />
              {pendingFarmWipPreview ? (
                <div className="warehouse-assembly-thumb-wrap has-image" style={{ width: 96, height: 96, marginTop: 8 }}>
                  <img src={pendingFarmWipPreview} alt="Selected product" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                </div>
              ) : null}
              <p className="warehouse-field-hint">
                Uploads after save as the Floor 2 WIP photo (same as the farm list). You can change it later on the list.
              </p>
            </div>
          ) : null}
          {isFarmPortal && !isSetForm && !isNew && farmWipImageAssembly?.id && !isWarehousePortal ? (
            <div className="warehouse-field warehouse-field--span-full">
              <label>Product photo</label>
              <WarehouseFloor2WipThumbnail
                assembly={farmWipImageAssembly}
                allAssemblies={assemblies}
                canEdit
                compactLabel="Photo"
                onError={(msg) => setError(msg || 'Failed to update photo')}
              />
              <p className="warehouse-field-hint">
                Shared by every size of this SKU. Shown on Farm, PEP, Lubambe, Factory, and Exterior Room lists.
              </p>
            </div>
          ) : null}
          {isFloor2Portal && !isSetForm && !isNew && floor2WipImageAssembly?.id ? (
            <div className="warehouse-field warehouse-field--span-full">
              <label>Product photo</label>
              <WarehouseFloor2WipThumbnail
                assembly={floor2WipImageAssembly}
                allAssemblies={assemblies}
                canEdit
                compactLabel="Photo"
                onError={(msg) => setError(msg || 'Failed to update photo')}
              />
              <p className="warehouse-field-hint">
                Remove or replace this Floor 2 WIP photo the same way as Farm.
              </p>
            </div>
          ) : null}
          {isNew && !isFarmPortal && !isSetForm && !isWarehousePortal ? (
            <div className="warehouse-field warehouse-field--span-full">
              <label htmlFor="wh-create-photo">Product photo (optional)</label>
              <input
                id="wh-create-photo"
                type="file"
                accept="image/*"
                onChange={onPendingFarmWipPhoto}
              />
              {pendingFarmWipPreview ? (
                <div className="warehouse-assembly-thumb-wrap has-image" style={{ width: 96, height: 96, marginTop: 8 }}>
                  <img src={pendingFarmWipPreview} alt="Selected product" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                </div>
              ) : null}
              <p className="warehouse-field-hint">
                {isFloor2Portal
                  ? 'Uploads after save as the Floor 2 WIP photo.'
                  : 'Uploads after save as the catalog photo. Same-SKU Kitwe and warehouse rows can share it.'}
              </p>
            </div>
          ) : null}
          <div className="warehouse-field">
            <label htmlFor="wh-product-category">Category</label>
            <select
              id="wh-product-category"
              value={productForm.category_id}
              onChange={(e) => setProductForm((f) => ({ ...f, category_id: e.target.value }))}
            >
              <option value="">Select category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div className="warehouse-field">
            <label htmlFor="wh-new-category-name">New category</label>
            <div className="warehouse-category-add-row">
              <input
                id="wh-new-category-name"
                type="text"
                className="warehouse-color-pick-input"
                placeholder="New category name"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return;
                  e.preventDefault();
                  handleAddCategory();
                }}
                disabled={categoryAddBusy || saving}
              />
              <button
                type="button"
                className="product-form-btn product-form-btn--secondary warehouse-category-add-btn"
                onClick={handleAddCategory}
                disabled={categoryAddBusy || saving || !newCategoryName.trim()}
              >
                {categoryAddBusy ? '…' : 'Add'}
              </button>
            </div>
          </div>
          <p className="warehouse-edit-section-title warehouse-field--span-full">Stock</p>
          {!isSetForm && !isWarehousePortal ? (
            <div className="warehouse-field warehouse-field--span-full">
              <label>Upholstery accessories (optional)</label>
              <p className="warehouse-field-hint">
                Shown next to L/W/H on an upholstery customer order.
              </p>
              <div className="locations-checkbox-group">
                {listAccessorySubcategories(assemblies).map((sub) => {
                  const checked = (productForm.accessory_subcategory_ids || []).includes(sub.id);
                  return (
                    <label key={sub.id}>
                      <input
                        type="checkbox"
                        className="locations-checkbox-input"
                        checked={checked}
                        onChange={(e) => {
                          setProductForm((f) => {
                            const cur = f.accessory_subcategory_ids || [];
                            const next = e.target.checked
                              ? [...new Set([...cur, sub.id])]
                              : cur.filter((id) => id !== sub.id);
                            return { ...f, accessory_subcategory_ids: next };
                          });
                        }}
                      />
                      <span>{sub.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}
          {isSetForm ? (
            <p className="warehouse-field-hint warehouse-field--span-full" style={{ marginTop: 0 }}>
              A set is built from other warehouse products (each with its own packet BOM). Stock is how many complete sets you can assemble from component on-hand — e.g. 1× table + 6× chairs.
            </p>
          ) : isWarehousePortal ? null : (
          <div className="warehouse-field warehouse-field--inventory-mode warehouse-field--span-full">
            <label className="warehouse-variant-colors-toggle">
              <input
                type="checkbox"
                className="warehouse-variant-colors-checkbox"
                checked={productFormFinishedOnly}
                onChange={(e) => {
                  const finished = e.target.checked;
                  setProductForm((f) => ({
                    ...f,
                    inventory_mode: finished
                      ? WAREHOUSE_INVENTORY_MODE.FINISHED
                      : WAREHOUSE_INVENTORY_MODE.PACKETS,
                    units_per_carton: finished ? f.units_per_carton : '1',
                    ...(finished
                      ? { packet_links: [], packet_count: '' }
                      : {}),
                  }));
                }}
              />
              <span>Finished units only — no packet BOM (pre-boxed stock)</span>
            </label>
            <p className="warehouse-field-hint">
              On for pre-boxed finished stock. Off to track cartons with a packet BOM.
            </p>
          </div>
          )}
          {!isSetForm && productFormFinishedOnly && (
            <div className="warehouse-field">
              <label htmlFor="wh-product-units-per-carton">
                {isWarehousePortal ? 'Qty per box' : 'Qty per box (finished units in one carton)'}
              </label>
              <input
                id="wh-product-units-per-carton"
                type="number"
                min="1"
                step="1"
                value={productForm.units_per_carton ?? '1'}
                onChange={(e) => setProductForm((f) => ({
                  ...f,
                  units_per_carton: e.target.value,
                }))}
              />
              {isWarehousePortal ? null : (
              <p className="warehouse-field-hint">
                Example: 2 dining chairs in one box → enter <strong>2</strong>. This does not change stock on hand. Total Qty is Box Qty × this number.
              </p>
              )}
            </div>
          )}
          {isWarehousePortal && !isSetForm && isNew ? (
            <div className="warehouse-field warehouse-field--photo-compact">
              <span className="warehouse-photo-file-heading">Photo</span>
              <label htmlFor="wh-create-photo" className="product-form-btn product-form-btn--primary warehouse-photo-file-btn">
                Choose file
              </label>
              <input
                id="wh-create-photo"
                className="warehouse-photo-file-input"
                type="file"
                accept="image/*"
                onChange={onPendingFarmWipPhoto}
              />
              {pendingFarmWipPreview ? (
                <div className="warehouse-assembly-thumb-wrap has-image warehouse-photo-file-thumb">
                  <img src={pendingFarmWipPreview} alt="" />
                </div>
              ) : null}
            </div>
          ) : null}
          {isWarehousePortal && !isSetForm && !isNew && (farmWipImageAssembly?.id || productId) ? (
            <div className="warehouse-field warehouse-field--photo-compact">
              <span className="warehouse-photo-file-heading">Photo</span>
              <WarehouseFloor2WipThumbnail
                assembly={farmWipImageAssembly || { id: productId, family_sku: productForm.family_sku }}
                allAssemblies={assemblies}
                canEdit
                compactLabel="Photo"
                onError={(msg) => setError(msg || 'Failed to update photo')}
              />
            </div>
          ) : null}
          {!isSetForm && !productFormFinishedOnly && (
            <div className="warehouse-field">
              <label htmlFor="wh-product-packet-count">Total packets</label>
              <input
                id="wh-product-packet-count"
                required
                type="number"
                min="1"
                placeholder="e.g. 4 — boxes needed for one product"
                value={productForm.packet_count}
                onChange={(e) => setProductForm((f) => ({ ...f, packet_count: e.target.value }))}
              />
              <p className="warehouse-field-hint">
                Total cartons needed for <strong>one</strong> finished unit (e.g. 7 different packets, or <strong>2</strong> of the same packet). Must equal the sum of <strong>Qty / product</strong> on all linked packet lines.
              </p>
            </div>
          )}
          {!isWarehousePortal ? (
          <div
            className={`warehouse-field warehouse-field--variant-colors${
              productForm.has_color_variants ? ' warehouse-field--span-full' : ''
            }`}
          >
            <label className="warehouse-variant-colors-toggle">
              <input
                type="checkbox"
                className="warehouse-variant-colors-checkbox"
                checked={Boolean(productForm.has_color_variants)}
                onChange={(e) => setProductForm((f) => ({
                  ...f,
                  has_color_variants: e.target.checked,
                  color_ids: e.target.checked ? f.color_ids : [],
                }))}
              />
              <span>{isSetForm ? 'This set has variant colors' : 'This product has variant colors'}</span>
            </label>
            {productForm.has_color_variants ? (
              <>
                <label htmlFor="wh-color-pick" className="warehouse-color-pick-label">Variant colors</label>
                {isSetForm ? (
                  <p className="warehouse-field-hint" style={{ marginTop: 0 }}>
                    Shown on the warehouse set card and in the catalog app on the set tile.
                  </p>
                ) : null}
                <div className="warehouse-color-pick-row">
                  <input
                    id="wh-color-pick"
                    type="text"
                    className="warehouse-color-pick-input"
                    placeholder="Type color (e.g. Mavi, Grey) — Enter to add"
                    value={colorDraft}
                    onChange={(e) => setColorDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitColorDraft();
                      }
                    }}
                    autoComplete="off"
                    list="wh-color-suggestions"
                    disabled={colorPickBusy}
                  />
                  <button
                    type="button"
                    className="product-form-btn product-form-btn--secondary warehouse-color-pick-add"
                    onClick={() => commitColorDraft()}
                    disabled={colorPickBusy || !colorDraft.trim()}
                  >
                    {colorPickBusy ? '…' : exactColorDraftMatch ? 'Add' : 'Add new'}
                  </button>
                </div>
                <datalist id="wh-color-suggestions">
                  {colorDraftSuggestions.map((c) => (
                    <option key={c.id} value={c.name} />
                  ))}
                </datalist>
                {colorDraft.trim() && exactColorDraftMatch && !linkedProductColorIds.has(String(exactColorDraftMatch.id)) ? (
                  <p className="warehouse-field-hint">
                    Matches existing color <strong>{exactColorDraftMatch.name}</strong> — press Enter or Add.
                  </p>
                ) : null}
                {colorDraft.trim() && !exactColorDraftMatch ? (
                  <p className="warehouse-field-hint">
                    New color <strong>{colorDraft.trim()}</strong> will be created when you add it.
                  </p>
                ) : null}
                {colorDraftSuggestions.length > 0 ? (
                  <ul className="warehouse-color-suggestions">
                    {colorDraftSuggestions.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          className="warehouse-color-suggestion-btn"
                          onClick={() => addColorIdToProduct(c.id)}
                        >
                          {c.name}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {linkedProductColors.length > 0 ? (
                  <div className="warehouse-color-chips">
                    {linkedProductColors.map((c) => (
                      <WarehouseColorChip
                        key={c.id}
                        name={c.name}
                        onRemove={() => removeColorFromProduct(c.id)}
                      />
                    ))}
                  </div>
                ) : (
                  <p className="warehouse-field-hint" style={{ marginTop: 8 }}>
                    Add at least one color variant for this {isSetForm ? 'set' : 'product'}.
                  </p>
                )}
              </>
            ) : null}
          </div>
          ) : null}
          {isSetForm ? (
            <div className="warehouse-field warehouse-field--set-components warehouse-field--span-full">
              <label>Set components (products)</label>
              <p className="warehouse-field-hint" style={{ marginTop: 0 }}>
                Each line is a warehouse product and how many go into one set
                {isFarmPortal ? ' at this warehouse.' : ' at Warehouse (factory).'}
              </p>
              <div className="warehouse-packet-linked-list">
                <div className="warehouse-packet-linked-header">
                  <span>Product</span>
                  <span>Qty / set</span>
                  <span />
                </div>
                {(productForm.set_components || []).map((line, index) => {
                  const assemblyId = String(line.component_assembly_id || '');
                  const pickerOpen = setComponentPickerOpen === index;
                  const searchValue = pickerOpen
                    ? (setComponentRowQuery[index] ?? '')
                    : (componentOptionLabel(assemblyId) || '');
                  const resultOptions = pickerOpen
                    ? filterComponentProductOptions(setComponentRowQuery[index] ?? '')
                    : [];
                  return (
                  <div key={`set-line-${index}`} className="warehouse-packet-linked-row">
                    <div
                      className="warehouse-set-component-pick"
                      ref={pickerOpen ? setComponentPickRef : null}
                      role="combobox"
                      aria-expanded={pickerOpen}
                      aria-haspopup="listbox"
                      aria-controls={pickerOpen ? `wh-set-component-results-${index}` : undefined}
                    >
                      <input
                        type="hidden"
                        value={assemblyId}
                        required
                        tabIndex={-1}
                        aria-hidden
                        onChange={() => {}}
                      />
                      <input
                        type="search"
                        className="warehouse-set-component-search"
                        placeholder="Search name, SKU, or color…"
                        value={searchValue}
                        autoComplete="off"
                        aria-label="Search set component product"
                        aria-autocomplete="list"
                        onFocus={() => {
                          setSetComponentPickerOpen(index);
                          setSetComponentRowQuery((prev) => ({
                            ...prev,
                            [index]: prev[index] ?? componentOptionLabel(assemblyId),
                          }));
                        }}
                        onChange={(e) => {
                          setSetComponentPickerOpen(index);
                          setSetComponentRowQuery((prev) => ({
                            ...prev,
                            [index]: e.target.value,
                          }));
                          if (!e.target.value.trim()) {
                            updateSetComponentLine(index, { component_assembly_id: '' });
                          }
                        }}
                      />
                      {pickerOpen ? (
                        <ul
                          id={`wh-set-component-results-${index}`}
                          className="warehouse-packet-pick-results warehouse-set-component-results"
                          role="listbox"
                        >
                          {!resultOptions.length ? (
                            <li className="warehouse-set-component-results__empty">
                              No products match — try another name or SKU.
                            </li>
                          ) : null}
                          {resultOptions.map((a) => (
                            <li key={a.id}>
                              <button
                                type="button"
                                className="warehouse-set-component-results__pick"
                                role="option"
                                aria-selected={String(a.id) === assemblyId}
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => pickSetComponent(index, a.id)}
                              >
                                {formatWarehouseAssemblySelectLabel(
                                  a,
                                  colorsByAssembly.get(String(a.id)) || [],
                                )}
                              </button>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      className="warehouse-packet-qty-input"
                      value={line.quantity}
                      onChange={(e) => updateSetComponentLine(index, {
                        quantity: Math.max(1, Number(e.target.value) || 1),
                      })}
                      aria-label="Quantity per set"
                    />
                    <button
                      type="button"
                      className="product-form-btn product-form-btn--secondary warehouse-packet-linked-remove"
                      onClick={() => removeSetComponentLine(index)}
                      disabled={(productForm.set_components || []).length <= 1}
                    >
                      Remove
                    </button>
                  </div>
                  );
                })}
              </div>
              <button
                type="button"
                className="product-form-btn product-form-btn--secondary"
                style={{ marginTop: 8 }}
                onClick={addSetComponentLine}
              >
                Add component
              </button>
            </div>
          ) : isWarehousePortal ? null : (
          <div className="warehouse-field warehouse-field--packet-links warehouse-field--span-full">
            <label htmlFor="wh-packet-pick-search">Packets that build this product</label>
            {productFormFinishedOnly ? (
              <p className="warehouse-field-hint" style={{ marginTop: 0 }}>
                Optional for now. When cartons arrive, create packets, link them here, set total packets, and turn off finished-only mode.
              </p>
            ) : null}
            <input
              id="wh-packet-pick-search"
              type="search"
              className="warehouse-packet-pick-search"
              placeholder="Search by packet SKU or name to add…"
              value={packetPickSearch}
              onChange={(e) => setPacketPickSearch(e.target.value)}
              autoComplete="off"
            />
            {packetPickSearch.trim()
              && packetPickSearchResults.length === 0
              && packetPickSearchBuckets.shared.length === 0
              && packetPickSearchBuckets.alreadyLinked.length === 0 ? (
                <p className="warehouse-field-hint">No packets match this search.</p>
              ) : null}
            {packetPickSearchResults.length > 0 ? (
              <ul className="warehouse-packet-pick-results">
                {packetPickSearchResults.map((packet) => (
                  <li key={packet.id}>
                    <div className="warehouse-packet-pick-results__text">
                      <code>{packet.sku}</code>
                      <span className="warehouse-packet-pick-results__name">{packet.name}</span>
                      <span className="warehouse-field-hint">#{packet.packet_number}</span>
                    </div>
                    <button
                      type="button"
                      className="product-form-btn product-form-btn--secondary warehouse-packet-pick-add"
                      onClick={() => addPacketToProduct(packet.id)}
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {packetPickSearchBuckets.shared.length > 0 ? (
              <ul className="warehouse-packet-pick-results">
                {packetPickSearchBuckets.shared.map(({ packet, owners }) => (
                  <li key={packet.id}>
                    <div className="warehouse-packet-pick-results__text">
                      <code>{packet.sku}</code>
                      <span className="warehouse-packet-pick-results__name">{packet.name}</span>
                      <span className="warehouse-field-hint">
                        Also used on{' '}
                        {owners.map((o) => o.name).join(', ')}
                        . Shared warehouse stock is split automatically from qty per product.
                      </span>
                    </div>
                    <button
                      type="button"
                      className="product-form-btn product-form-btn--secondary warehouse-packet-pick-add"
                      onClick={() => addPacketToProduct(packet.id)}
                    >
                      Add
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {packetPickSearchBuckets.alreadyLinked.length > 0 ? (
              <p className="warehouse-field-hint">
                Already linked on this product:{' '}
                {packetPickSearchBuckets.alreadyLinked.map((p) => p.sku).join(', ')}
              </p>
            ) : null}
            {linkedPacketsForForm.length === 0 ? (
              <p className="warehouse-field-hint" style={{ marginTop: 8 }}>
                {productFormFinishedOnly
                  ? 'No packets linked — you can save without them.'
                  : 'No packets linked yet. Create packets first, then search above to add them.'}
              </p>
            ) : (
              <div className="warehouse-packet-linked-list">
                <div className="warehouse-packet-linked-header">
                  <span>Packet</span>
                  <span>Qty / product</span>
                  <span />
                </div>
                {linkedPacketsForForm.map(({ packet, qty_per_unit }) => (
                  <div key={packet.id} className="warehouse-packet-linked-row">
                    <div className="warehouse-packet-linked-row__info">
                      <code>{packet.sku}</code>
                      <span>{packet.name}</span>
                      <span className="warehouse-field-hint">packet #{packet.packet_number}</span>
                    </div>
                    <input
                      type="number"
                      min="1"
                      step="1"
                      className="warehouse-packet-qty-input"
                      value={qty_per_unit}
                      onChange={(e) => setLinkedPacketQty(packet.id, e.target.value)}
                      aria-label={`Qty per product for ${packet.sku}`}
                    />
                    <button
                      type="button"
                      className="product-form-btn product-form-btn--secondary warehouse-packet-linked-remove"
                      onClick={() => removePacketFromProduct(packet.id)}
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
            {!productFormFinishedOnly && productFormBomPreview && (
              <p className="warehouse-field-hint" style={{ marginTop: 8 }}>
                {productFormBomPreview.isComplete
                  ? `BOM complete: ${productFormBomPreview.required} cartons per finished unit (${productFormBomPreview.linked} packet line(s), sum of qty per product).`
                  : `${productFormBomPreview.cartonsPerUnit} of ${productFormBomPreview.required} cartons per unit (${productFormBomPreview.linked} packet line(s)). Raise qty per product or link more packets until the total is ${productFormBomPreview.required}. Finished units stay 0 until then.`}
              </p>
            )}
            {!productFormFinishedOnly && linkedPacketsForForm.length > 0 ? (
              <p className="warehouse-field-hint" style={{ marginTop: 8 }}>
                <strong>Qty / product</strong> is cartons of that SKU per finished unit. If several products share one packet SKU, complete units are calculated from the communal pool (each round uses the sum of qty per product on all linked products); any cartons left over stay as excess warehouse stock.
              </p>
            ) : null}
          </div>
          )}
          <div className="warehouse-form-actions warehouse-field--span-full">
            <button
              type="submit"
              className="product-form-btn product-form-btn--primary"
              disabled={saving || !warehouseLocationId}
              onClick={() => { saveIntentRef.current = 'list'; }}
            >
              {saving ? 'Saving…' : (isSetForm ? 'Save set' : 'Save product')}
            </button>
            {canPrintLabels && !isSetForm ? (
              <button
                type="submit"
                className="product-form-btn product-form-btn--secondary"
                disabled={saving || !warehouseLocationId}
                onClick={() => { saveIntentRef.current = 'print'; }}
              >
                {saving ? 'Saving…' : 'Save & print labels'}
              </button>
            ) : null}
            <button type="button" className="product-form-btn product-form-btn--secondary" onClick={() => navigate(returnPath)}>Cancel</button>
          </div>
          </div>
        </form>
      )}
      <WarehouseProductionLabelPrintDialog
        open={Boolean(labelPrintItem)}
        item={labelPrintItem}
        onClose={closeCreateLabelPrint}
      />
      {warehouseBoxModal ? (
        <div
          className="products-adjust-modal-overlay warehouse-box-qty-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="warehouse-box-qty-modal-title"
          onClick={(e) => {
            if (e.target.classList.contains('products-adjust-modal-overlay')) {
              leaveAfterBoxModal();
            }
          }}
        >
          <div className="products-adjust-modal warehouse-box-qty-modal">
            <h2 id="warehouse-box-qty-modal-title" className="products-adjust-modal__title">
              {warehouseBoxModal.unitsPerBox > 1
                ? 'Warehouse boxes on hand'
                : 'Warehouse finished qty'}
            </h2>
            <p className="products-adjust-modal__meta">
              <strong>{warehouseBoxModal.productName}</strong>
              {' — '}
              saved. Enter
              {warehouseBoxModal.unitsPerBox > 1 ? (
                <> how many <strong>cartons</strong> are at {warehouseLocationName}</>
              ) : (
                <> <strong>finished on-hand</strong> at {warehouseLocationName}</>
              )}
              {warehouseBoxModal.packet?.sku ? (
                <>
                  {' '}for box packet <code>{warehouseBoxModal.packet.sku}</code>
                </>
              ) : warehouseBoxModal.unitsPerBox > 1 ? (
                ' (product stock — link a box packet later to track cartons on the packet instead)'
              ) : null}
              .
            </p>
            {warehouseBoxModal.unitsPerBox > 1 ? (
              <p className="warehouse-field-hint" style={{ marginBottom: 12 }}>
                {warehouseBoxModal.unitsPerBox} finished units per box — total units = boxes × {warehouseBoxModal.unitsPerBox}.
              </p>
            ) : null}
            <div className="products-adjust-modal__row">
              <label className="products-adjust-modal__label" htmlFor="wh-warehouse-boxes-on-hand">
                {warehouseBoxModal.unitsPerBox > 1 ? 'Boxes' : 'Units'}
              </label>
              <input
                id="wh-warehouse-boxes-on-hand"
                type="number"
                min="0"
                step="1"
                className="warehouse-qty-input"
                value={warehouseBoxModal.boxes}
                autoFocus
                onChange={(e) => setWarehouseBoxModal((m) => (
                  m ? { ...m, boxes: e.target.value } : m
                ))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitWarehouseBoxModal();
                  }
                }}
                style={{ width: 96, textAlign: 'right' }}
              />
              <span className="warehouse-field-hint">
                = <strong>{warehouseBoxModalUnits}</strong> finished units
              </span>
            </div>
            <div className="warehouse-form-actions" style={{ marginTop: 16 }}>
              <button
                type="button"
                className="product-form-btn product-form-btn--primary"
                disabled={warehouseBoxModalSaving}
                onClick={submitWarehouseBoxModal}
              >
                {warehouseBoxModalSaving ? 'Saving…' : 'Save & go to list'}
              </button>
              <button
                type="button"
                className="product-form-btn product-form-btn--secondary"
                disabled={warehouseBoxModalSaving}
                onClick={leaveAfterBoxModal}
              >
                Skip for now
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
