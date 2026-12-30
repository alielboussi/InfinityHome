import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  I18nManager,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useSharedMobileAccessGrant, useSharedMobileAccessUserEmail } from '../shared/MobileAccessGrantContext';
import {
  isCatalogLocationPhotoUploadAllowed,
  isCatalogLocationStockCorrectAllowed,
  isCatalogLocationStockIncreaseAllowed,
  isCatalogPageLabelPrintAllowed,
} from '../shared/mobileAccessManifest';
import {
  formatOccupancyBreakdown,
  formatStoreroomPackagingSummary,
  packagingFromAssembly,
  packagingHierarchyLines,
  packagingIsEnabled,
  packagingTypeLabel,
  unitsFromPackagingEntry,
} from '../shared/storeroomPackaging';
import { formatVolumeM3, occupiedVolumeForAssembly } from '../shared/storeroomVolume';
import {
  clearPendingStockOp,
  fingerprintStockOpPayload,
  storeroomStockDraftKey,
  takePendingStockOp,
} from '../shared/storeroomPendingStockOp';
import CatalogLabelPrintModal, { CatalogLabelPrintIconButton } from '../shared/CatalogLabelPrintModal';
import { prepareCatalogPhotoForUpload } from '../shared/prepareCatalogPhotoUpload';
import { warehouseMobileRequest } from '../shared/warehouseMobileApi';
import { API_BASE, getFirebaseIdToken } from '../shared/firebase';
import { fetchWithApiBaseFallback } from '../shared/apiBaseFetch';
import { resolveProductImageUrl } from '../shared/lusakaStock/formatPrice';
import CatalogUniformThumb from '../shared/CatalogUniformThumb';
import CatalogProductPhotoZoomModal from '../shared/CatalogProductPhotoZoomModal';
import { theme } from '../shared/theme';
import {
  productGridCatalogCardStyle,
  productGridCatalogRowStyle,
} from '../shared/catalogGridCardHeight';
import { CATALOG_LIST_PERF } from '../shared/catalogListPerf';
import { CatalogKeepAlivePane, useCatalogKeepAliveIds } from '../shared/CatalogKeepAlivePane';
import FarmWarehouseFootprintPanel from '../shared/components/FarmWarehouseFootprintPanel';
import {
  readWarehouseFootprintCapacityM3,
  sumFarmProductsStockVolumeM3,
  warehouseUtilizationPercent,
} from '../shared/farmWarehouseFootprint';
import {
  formatAssemblyDimensions,
  formatAssemblyVolumeLine,
  warehouseDimensionVolumeQty,
} from '../shared/warehouseAssemblySpecs';
import ProductGridSpecLines from '../shared/ProductGridSpecLines';
import { labelFromMaterialUomCode, slugifyMaterialUomCode } from '../shared/repoSrc/constants/carpentryUom';
import {
  catalogGroupMatchesSearch,
  collapseWarehouseCatalogGroups,
  filterCatalogGroupsByQty,
  readVariantName,
  showViewVariantsControl,
} from '../shared/warehouseProductGroups';
import { formatCountryOfOriginDisplay, readCountryOfOrigin } from '../shared/countryOfOrigin';
import { withLabelPrintDimensionOptions } from '../shared/warehouseSkuDimensionVariants';

const UNCATEGORIZED_KEY = '__uncategorized__';

function productCategoryKey(item) {
  const id = String(item?.category_id || '').trim();
  return id || UNCATEGORIZED_KEY;
}

function productCategoryName(item) {
  const name = String(item?.category_name || '').trim();
  if (name) return name;
  return productCategoryKey(item) === UNCATEGORIZED_KEY ? 'Uncategorized' : 'Category';
}

function itemScopeQty(item, locationFilterId) {
  if (locationFilterId) {
    const n = Number(item?.qty_by_location?.[locationFilterId]);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }
  const by = item?.qty_by_location || {};
  const sum = Object.values(by).reduce((total, n) => {
    const q = Number(n);
    return total + (Number.isFinite(q) && q > 0 ? q : 0);
  }, 0);
  if (sum > 0) return sum;
  const grand = Number(item?.grand_qty);
  return Number.isFinite(grand) && grand > 0 ? grand : 0;
}

const STOCK_I18N = {
  en: {
    boxes: 'Full boxes',
    packets: 'Additional packets',
    loose: 'Additional loose units',
    direct: 'Direct units',
    liveTotal: 'Calculated total',
    current: 'Current stock',
    resulting: 'Resulting stock',
    receive: 'Receive stock',
    confirmReceive: 'Confirm receive',
    correct: 'Correct stock',
    reason: 'Correction reason',
    addUnits: 'Add units',
    occupied: 'Occupied space',
    enterTotal: 'Enter total units instead',
    enterPacks: 'Enter packaging instead',
    unequal: 'Each pack contains a different quantity',
    addPack: 'Add pack',
  },
  ar: {
    boxes: 'كراتين كاملة',
    packets: 'عبوات إضافية',
    loose: 'وحدات سائبة إضافية',
    direct: 'وحدات مباشرة',
    liveTotal: 'الإجمالي المحسوب',
    current: 'المخزون الحالي',
    resulting: 'المخزون بعد العملية',
    receive: 'استلام مخزون',
    confirmReceive: 'تأكيد الاستلام',
    correct: 'تصحيح المخزون',
    reason: 'سبب التصحيح',
    addUnits: 'إضافة وحدات',
    occupied: 'المساحة المشغولة',
    enterTotal: 'أدخل الإجمالي مباشرة',
    enterPacks: 'أدخل العبوات',
    unequal: 'كل عبوة تحتوي كمية مختلفة',
    addPack: 'إضافة عبوة',
  },
};

function stockLabel(key) {
  const ar = STOCK_I18N.ar[key] || key;
  const en = STOCK_I18N.en[key] || key;
  return I18nManager.isRTL ? `${ar} / ${en}` : `${en} / ${ar}`;
}

function formatQty(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return '0';
  const rounded = Math.round(n * 10000) / 10000;
  return String(rounded);
}

function qtyLineStyle(qty) {
  return Number(qty) > 0 ? styles.qtyPositive : styles.qtyZero;
}

function uomMapFromRows(rows) {
  const map = {};
  (rows || []).forEach((row) => {
    const code = slugifyMaterialUomCode(row?.code || row?.value);
    const label = String(row?.label || '').trim();
    if (code && label) map[code] = label;
  });
  return map;
}

function storeroomUomLabel(item, uomByCode = {}) {
  const code = slugifyMaterialUomCode(item?.uom);
  const fromTable = (code && uomByCode[code]) || '';
  const raw = String(fromTable || item?.uom_label || '').trim();
  if (raw) return raw.replace(/^uom\s+/i, '').trim();
  return '';
}

async function fetchMaterialUomLabelMap() {
  try {
    const res = await warehouseMobileRequest('catalog-material-uoms-list', {});
    const fromMobile = uomMapFromRows(res?.uoms || res?.options);
    if (Object.keys(fromMobile).length) return fromMobile;
  } catch {
    /* live API may not expose this op yet */
  }
  const token = await getFirebaseIdToken();
  if (!token) return {};
  const response = await fetchWithApiBaseFallback(
    '/api/admin?adminAction=carpentry-catalog',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ op: 'list-material-uoms' }),
    },
    API_BASE,
  );
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) return {};
  return uomMapFromRows(payload?.uoms || payload?.options || []);
}

export default function WarehouseStoreroomScreen() {
  const grant = useSharedMobileAccessGrant();
  const userEmail = useSharedMobileAccessUserEmail();
  const canUploadPhoto = isCatalogLocationPhotoUploadAllowed(grant, 'warehouse_storerooms', userEmail)
    || isCatalogLocationPhotoUploadAllowed(grant, 'warehouse_storeroom_1', userEmail)
    || isCatalogLocationPhotoUploadAllowed(grant, 'warehouse_storeroom_2', userEmail)
    || isCatalogLocationPhotoUploadAllowed(grant, 'warehouse_storeroom_3', userEmail);
  const canPrintLabel = isCatalogPageLabelPrintAllowed(grant, 'warehouse_storerooms', userEmail);
  const canReceiveStock = isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_storerooms', userEmail)
    || isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_storeroom_1', userEmail)
    || isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_storeroom_2', userEmail)
    || isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_storeroom_3', userEmail);
  const canCorrectStock = isCatalogLocationStockCorrectAllowed(grant, 'warehouse_storerooms', userEmail)
    || isCatalogLocationStockCorrectAllowed(grant, 'warehouse_storeroom_1', userEmail)
    || isCatalogLocationStockCorrectAllowed(grant, 'warehouse_storeroom_2', userEmail)
    || isCatalogLocationStockCorrectAllowed(grant, 'warehouse_storeroom_3', userEmail);
  const receiveOpIdRef = useRef({});
  const [labelPrintItem, setLabelPrintItem] = useState(null);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [storerooms, setStorerooms] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [groupRecords, setGroupRecords] = useState([]);
  const materialsRef = useRef([]);
  materialsRef.current = materials;
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [photoBusyId, setPhotoBusyId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [photoPreview, setPhotoPreview] = useState(null);
  const [locationFilterId, setLocationFilterId] = useState('');
  const [uomByCode, setUomByCode] = useState({});
  const [qtyZeroFilter, setQtyZeroFilter] = useState(false);
  const [addUnitsById, setAddUnitsById] = useState({});
  const [receiveBusyId, setReceiveBusyId] = useState('');
  const [receiveBoxesById, setReceiveBoxesById] = useState({});
  const [receivePacketsById, setReceivePacketsById] = useState({});
  const [receiveLooseById, setReceiveLooseById] = useState({});
  const [receiveLevelQtyById, setReceiveLevelQtyById] = useState({});
  const [receiveVariableById, setReceiveVariableById] = useState({});
  const [receiveDirectModeById, setReceiveDirectModeById] = useState({});
  const [correctQtyById, setCorrectQtyById] = useState({});
  const [correctReasonById, setCorrectReasonById] = useState({});
  const [categoryFilterOpen, setCategoryFilterOpen] = useState(false);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState(() => new Set());
  const allStoreroomsTab = !locationFilterId;
  const qtyZeroActive = qtyZeroFilter;

  const loadMaterials = useCallback(async ({ fromPull = false } = {}) => {
    const hasCached = materialsRef.current.length > 0;
    if (!hasCached) setLoading(true);
    else if (fromPull) setRefreshing(true);
    setError('');
    try {
      const [res, liveUoms] = await Promise.all([
        warehouseMobileRequest('catalog-storerooms-list', {}),
        fetchMaterialUomLabelMap().catch(() => ({})),
      ]);
      setStorerooms(Array.isArray(res?.storerooms) ? res.storerooms : []);
      const groupById = new Map((res?.product_groups || []).map((g) => [String(g.id), g]));
      const list = (Array.isArray(res?.materials) ? res.materials : []).map((row) => {
        const gid = String(row?.product_group_id || row?.metadata?.product_group_id || '').trim();
        const rec = gid ? groupById.get(gid) : null;
        if (!rec) return row;
        return {
          ...row,
          parent_name: rec.name,
          parent_image_url: rec.image_url,
          metadata: {
            ...(row.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
            product_group_id: gid,
            parent_name: rec.name,
            parent_image_url: rec.image_url,
          },
        };
      });
      setMaterials(list);
      setGroupRecords(Array.isArray(res?.product_groups) ? res.product_groups : []);
      setUomByCode({
        ...uomMapFromRows(res?.uoms),
        ...liveUoms,
      });
    } catch (e) {
      setError(e?.message || 'Failed to load storeroom products');
      if (!hasCached) {
        setStorerooms([]);
        setMaterials([]);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadMaterials();
    }, [loadMaterials]),
  );

  const categoryOptions = useMemo(() => {
    const counts = new Map();
    const names = new Map();
    materials.forEach((item) => {
      const scopeQty = itemScopeQty(item, locationFilterId);
      if (qtyZeroActive ? scopeQty > 0 : scopeQty <= 0) return;
      const key = productCategoryKey(item);
      counts.set(key, (counts.get(key) || 0) + 1);
      if (!names.has(key)) names.set(key, productCategoryName(item));
    });
    const options = [...counts.entries()].map(([id, count]) => ({
      id,
      name: names.get(id) || 'Uncategorized',
      count,
    }));
    options.sort((a, b) => {
      if (a.id === UNCATEGORIZED_KEY) return 1;
      if (b.id === UNCATEGORIZED_KEY) return -1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    return options;
  }, [materials, locationFilterId, qtyZeroActive]);

  useEffect(() => {
    const valid = new Set(categoryOptions.map((o) => o.id));
    setSelectedCategoryIds((prev) => {
      if (!prev.size) return prev;
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [categoryOptions]);

  const categoryFilterActive = selectedCategoryIds.size > 0;

  const allGroups = useMemo(() => collapseWarehouseCatalogGroups(materials, { groupRecords }).map((g) => {
    const qtyByLocation = {};
    (g.variants || []).forEach((item) => {
      const by = item.qty_by_location || {};
      Object.keys(by).forEach((lid) => {
        qtyByLocation[lid] = (qtyByLocation[lid] || 0) + (Number(by[lid]) || 0);
      });
    });
    return {
      ...g,
      items: g.variants,
      qtyByLocation,
      displayName: g.displayName || g.variants[0]?.name || '',
    };
  }), [materials, groupRecords]);

  const filterForLocation = useCallback((locId, qtyZero) => {
    const q = String(search || '').trim().toLowerCase();
    const qtyFor = (item) => itemScopeQty(item, locId);
    return filterCatalogGroupsByQty(allGroups, { qtyFor, qtyZero }).filter((group) => {
      if (selectedCategoryIds.size > 0) {
        const inCat = (group.allVariants || group.items || []).some((item) => (
          selectedCategoryIds.has(productCategoryKey(item))
        ));
        if (!inCat) return false;
      }
      if (!catalogGroupMatchesSearch(group, q)
        && !(group.allVariants || []).some((item) => (
          String(item.uom || '').toLowerCase().includes(q)
          || String(item.uom_label || '').toLowerCase().includes(q)
          || String(storeroomUomLabel(item, uomByCode) || '').toLowerCase().includes(q)
        ))) {
        if (q) return false;
      }
      return true;
    });
  }, [allGroups, search, uomByCode, selectedCategoryIds]);

  const storeroomTabIds = useMemo(
    () => ['', ...storerooms.map((room) => String(room.id))],
    [storerooms],
  );
  const mountedStoreroomTabs = useCatalogKeepAliveIds(locationFilterId, storeroomTabIds);

  const filteredByTab = useMemo(() => {
    const next = {};
    storeroomTabIds.forEach((id) => {
      next[id] = filterForLocation(id, qtyZeroActive);
    });
    return next;
  }, [storeroomTabIds, filterForLocation, qtyZeroActive]);

  const filtered = filteredByTab[locationFilterId] || filteredByTab[''] || [];

  const toggleCategoryFilterId = useCallback((id) => {
    setSelectedCategoryIds((prev) => {
      const next = new Set(prev);
      const key = String(id);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const selectedGroup = useMemo(
    () => (filtered.find((g) => g.key === selectedId)
      || allGroups.find((g) => g.key === selectedId)
      || null),
    [filtered, allGroups, selectedId],
  );
  const selectedMaterial = selectedGroup?.items?.[0] || null;

  const roomQty = useCallback((item, room) => {
    const n = Number(item?.qty_by_location?.[room.id]);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, []);

  const activeStoreroom = useMemo(
    () => storerooms.find((r) => String(r.id) === String(locationFilterId)) || null,
    [storerooms, locationFilterId],
  );

  const footprintStockVolume = useMemo(() => {
    if (!locationFilterId) return null;
    return sumFarmProductsStockVolumeM3(materials, {
      resolveLocQty: (item) => Math.max(0, Math.floor(Number(item?.qty_by_location?.[locationFilterId]) || 0)),
      peers: materials,
    });
  }, [materials, locationFilterId]);

  const allStoreroomsFootprintTotals = useMemo(() => {
    if (!allStoreroomsTab) return { stockM3: 0, capacityM3: null, linesMissingDims: 0 };
    let stockM3 = 0;
    let capacitySum = 0;
    let hasCapacity = false;
    let linesMissingDims = 0;
    storerooms.forEach((room) => {
      const vol = sumFarmProductsStockVolumeM3(materials, {
        resolveLocQty: (item) => Math.max(0, Math.floor(Number(item?.qty_by_location?.[room.id]) || 0)),
        peers: materials,
      });
      stockM3 += vol.stockM3;
      linesMissingDims += vol.linesMissingDims;
      const cap = readWarehouseFootprintCapacityM3(room);
      if (cap != null && Number.isFinite(cap)) {
        capacitySum += cap;
        hasCapacity = true;
      }
    });
    const capacityM3 = hasCapacity ? capacitySum : null;
    return {
      stockM3,
      capacityM3,
      linesMissingDims,
      utilization: warehouseUtilizationPercent(stockM3, capacityM3),
    };
  }, [allStoreroomsTab, storerooms, materials]);

  const listHeader = useMemo(() => {
    if (loading && materials.length === 0) return null;
    if (allStoreroomsTab) {
      return (
        <FarmWarehouseFootprintPanel
          title="All storerooms"
          hideDimensions
          stockM3={allStoreroomsFootprintTotals.stockM3}
          capacityM3={allStoreroomsFootprintTotals.capacityM3}
          linesMissingDims={allStoreroomsFootprintTotals.linesMissingDims}
        />
      );
    }
    if (activeStoreroom?.id) {
      return (
        <FarmWarehouseFootprintPanel
          warehouse={activeStoreroom}
          stockM3={footprintStockVolume?.stockM3 ?? 0}
          linesMissingDims={footprintStockVolume?.linesMissingDims ?? 0}
        />
      );
    }
    return null;
  }, [
    loading,
    materials.length,
    allStoreroomsTab,
    allStoreroomsFootprintTotals,
    activeStoreroom,
    footprintStockVolume,
  ]);

  const openModal = (itemOrGroup) => {
    if (photoBusyId || !itemOrGroup) return;
    setSelectedId(String(itemOrGroup.key || itemOrGroup.assembly_id || itemOrGroup.id));
  };

  const closeModal = () => {
    if (photoBusyId) return;
    setSelectedId('');
  };

  const pickAndUploadPhoto = async (assemblyId) => {
    if (!canUploadPhoto || photoBusyId) return;
    const aid = String(assemblyId || '').trim();
    if (!aid) return;
    const firstRoom = storerooms[0];
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Photo permission', 'Photo library permission is required to import an image.');
        return;
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
        allowsEditing: false,
        aspect: [1, 1],
      });
      if (picked.canceled || !picked.assets?.[0]?.uri) return;
      setPhotoBusyId(aid);
      const imageBase64 = await prepareCatalogPhotoForUpload({ uri: picked.assets[0].uri });
      const res = await warehouseMobileRequest('catalog-storeroom-photo-upload', {
        storeroom_index: firstRoom?.storeroom_index || 1,
        assembly_id: aid,
        image_base64: imageBase64,
      });
      const nextUrl = String(res?.image_url || '').trim();
      if (nextUrl) {
        setMaterials((prev) =>
          prev.map((row) => {
            const rid = String(row.assembly_id || row.id || '');
            return rid === aid ? { ...row, image_url: nextUrl } : row;
          }),
        );
      }
      await loadMaterials();
    } catch (e) {
      Alert.alert('Image upload failed', e?.message || 'Could not upload material image.');
    } finally {
      setPhotoBusyId('');
    }
  };

  const submitReceiveUnits = async (assemblyId, room, item) => {
    if (!canReceiveStock || receiveBusyId) return;
    const aid = String(assemblyId || '').trim();
    const locId = String(room?.id || room?.storeroom_index || '');
    const locKey = `${aid}::${locId}`;
    const pkg = packagingFromAssembly(item);
    const current = Number(item?.qty_by_location?.[room.id] || 0);
    let units = 0;
    const payload = {
      storeroom_index: room.storeroom_index,
      assembly_id: aid,
      expected_quantity: current,
    };
    if (packagingIsEnabled(pkg)) {
      const boxes = receiveBoxesById[locKey];
      const packets = receivePacketsById[locKey];
      const loose = receiveLooseById[locKey];
      const direct = addUnitsById[locKey];
      if (receiveDirectModeById[locKey] === true) {
        units = Number(direct);
        payload.quantity = units;
        payload.quantity_entry = 'direct';
      } else {
        payload.quantity_entry = 'packaging';
        payload.boxes = boxes;
        payload.packets = packets;
        payload.loose = loose;
        const variable = (receiveVariableById[locKey] || []).filter((row) => String(row.base_qty || '').trim() !== '');
        if (variable.length) {
          payload.variable_containers = variable;
        } else {
          payload.qty_by_level = receiveLevelQtyById[locKey] || undefined;
        }
        try {
          units = unitsFromPackagingEntry(pkg, payload);
        } catch (err) {
          Alert.alert(stockLabel('receive'), err?.message || 'Invalid packaging quantity');
          return;
        }
      }
    } else {
      units = Number(addUnitsById[locKey] || 0);
      payload.quantity = units;
    }
    if (!aid || !room?.storeroom_index || !(units > 0)) {
      Alert.alert(stockLabel('receive'), 'Enter a quantity greater than zero.');
      return;
    }
    const draftKey = storeroomStockDraftKey('recv', aid, locId);
    const payloadFp = fingerprintStockOpPayload({ ...payload, expected_quantity: current });
    payload.stock_op_id = takePendingStockOp(receiveOpIdRef.current, draftKey, payloadFp);
    Alert.alert(
      stockLabel('confirmReceive'),
      `${stockLabel('current')}: ${formatQty(current)}\n${stockLabel('liveTotal')}: ${formatQty(units)}\n${stockLabel('resulting')}: ${formatQty(current + units)}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: stockLabel('receive'),
          onPress: async () => {
            try {
              setReceiveBusyId(locKey);
              await warehouseMobileRequest('catalog-storeroom-stock-increase', payload);
              clearPendingStockOp(receiveOpIdRef.current, draftKey);
              setAddUnitsById((prev) => ({ ...prev, [locKey]: '' }));
              setReceiveBoxesById((prev) => ({ ...prev, [locKey]: '' }));
              setReceivePacketsById((prev) => ({ ...prev, [locKey]: '' }));
              setReceiveLooseById((prev) => ({ ...prev, [locKey]: '' }));
              setReceiveLevelQtyById((prev) => ({ ...prev, [locKey]: {} }));
              setReceiveVariableById((prev) => ({ ...prev, [locKey]: [] }));
              setReceiveDirectModeById((prev) => ({ ...prev, [locKey]: false }));
              await loadMaterials();
            } catch (e) {
              Alert.alert('Stock receive failed', e?.message || 'Could not add stock.');
            } finally {
              setReceiveBusyId('');
            }
          },
        },
      ],
    );
  };

  const submitCorrectUnits = async (assemblyId, room, item) => {
    if (!canCorrectStock || receiveBusyId) return;
    const aid = String(assemblyId || '').trim();
    const locId = String(room?.id || room?.storeroom_index || '');
    const locKey = `${aid}::${locId}`;
    const rawNext = correctQtyById[locKey];
    if (rawNext === '' || rawNext == null) {
      Alert.alert(stockLabel('correct'), 'Enter a quantity of zero or more.');
      return;
    }
    const nextQty = Number(rawNext);
    const reason = String(correctReasonById[locKey] || '').trim();
    if (!Number.isFinite(nextQty) || nextQty < 0) {
      Alert.alert(stockLabel('correct'), 'Enter a quantity of zero or more.');
      return;
    }
    if (!reason) {
      Alert.alert(stockLabel('correct'), stockLabel('reason'));
      return;
    }
    const current = Number(item?.qty_by_location?.[room.id] || 0);
    const draftKey = storeroomStockDraftKey('correct', aid, locId);
    const payloadFp = fingerprintStockOpPayload({
      quantity: nextQty,
      quantity_entry: 'direct',
      correct: true,
      expected_quantity: current,
    });
    const stockOpId = takePendingStockOp(receiveOpIdRef.current, draftKey, payloadFp);
    try {
      setReceiveBusyId(locKey);
      await warehouseMobileRequest('catalog-storeroom-stock-increase', {
        storeroom_index: room.storeroom_index,
        assembly_id: aid,
        quantity: nextQty,
        quantity_entry: 'direct',
        correct: true,
        reason,
        expected_quantity: current,
        stock_op_id: stockOpId,
      });
      clearPendingStockOp(receiveOpIdRef.current, draftKey);
      setCorrectQtyById((prev) => ({ ...prev, [locKey]: '' }));
      setCorrectReasonById((prev) => ({ ...prev, [locKey]: '' }));
      await loadMaterials();
    } catch (e) {
      Alert.alert('Stock correction failed', e?.message || 'Could not correct stock.');
    } finally {
      setReceiveBusyId('');
    }
  };

  const renderCardFor = (locId) => ({ item: group }) => {
    const item = group.items?.[0] || group;
    const cardImage = resolveProductImageUrl(group.imageUrl || item?.image_url || item?.parent_image_url);
    const rooms = locId
      ? storerooms.filter((r) => String(r.id) === String(locId))
      : storerooms;
    const productWithQty = {
      ...item,
      qty_by_location: group.qtyByLocation || item?.qty_by_location || {},
    };
    const grand = locId
      ? Number(group.qtyByLocation?.[locId] || 0)
      : (group.displayQty != null
        ? Number(group.displayQty) || 0
        : rooms.reduce((sum, room) => sum + roomQty(productWithQty, room), 0));
    const volumeQty = locId
      ? (rooms[0] ? roomQty(productWithQty, rooms[0]) : 0)
      : grand;
    const uom = storeroomUomLabel(item, uomByCode);
    const title = group.displayName || item.name;
    const parentSku = group.isProductGroup ? '' : (item.family_sku || '');
    return (
      <View style={styles.gridCard}>
        <View style={[styles.cardPress, locId ? styles.cardPressFiltered : null]}>
          <View style={styles.cardBody}>
            <View style={styles.thumbWrap}>
              {cardImage ? (
                <Pressable
                  onPress={() => setPhotoPreview({ uri: cardImage, title })}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`Enlarge photo for ${title}`}
                >
                  <CatalogUniformThumb uri={cardImage} />
                </Pressable>
              ) : (
                <Pressable onPress={() => openModal(group)}>
                  <CatalogUniformThumb uri={cardImage} />
                </Pressable>
              )}
              {canPrintLabel ? (
                <View style={styles.printFab} pointerEvents="box-none">
                  <CatalogLabelPrintIconButton
                    onPress={() => setLabelPrintItem(withLabelPrintDimensionOptions({
                      name: title,
                      sku: item.family_sku || item.sku,
                      defaultCopies: Math.max(1, grand),
                      boxLine: uom,
                      boxRowKind: uom ? 'uom' : '',
                      dimLength: item.dim_length,
                      dimWidth: item.dim_width,
                      dimHeight: item.dim_height,
                    }, group.items, (row) => itemScopeQty(row, locId)))}
                  />
                </View>
              ) : null}
            </View>
            <Pressable onPress={() => openModal(group)}>
            <ProductGridSpecLines
              title={title}
              sku={parentSku}
              assembly={item}
              stockQty={volumeQty}
              extra={(
                <>
                  {showViewVariantsControl(group) ? (
                    <Pressable
                      onPress={() => openModal(group)}
                      accessibilityRole="button"
                      accessibilityLabel={`View Variants (${group.visibleCount || group.items.length})`}
                    >
                      <Text style={styles.cardUom} numberOfLines={1}>
                        {`View Variants (${group.visibleCount || group.items.length})`}
                      </Text>
                    </Pressable>
                  ) : null}
                  {uom ? (
                    <Text style={styles.cardUom} numberOfLines={1}>{uom}</Text>
                  ) : null}
                  {(() => {
                    const pkg = packagingFromAssembly(item);
                    if (!pkg.enabled) return null;
                    const locQty = locId
                      ? Number(group.qtyByLocation?.[locId] || 0)
                      : Number(group.displayQty != null ? group.displayQty : 0);
                    const br = breakdownFromBaseUnits(locQty || volumeQty, pkg);
                    return (
                      <>
                        <Text style={styles.cardUom} numberOfLines={2}>
                          {formatStoreroomPackagingSummary(pkg)}
                        </Text>
                        <Text style={styles.cardUom} numberOfLines={2}>
                          {`${br.boxes} boxes · ${br.packets} packets · ${br.loose} loose · ${br.total} units`}
                        </Text>
                      </>
                    );
                  })()}
                </>
              )}
            />
            </Pressable>
          </View>
          <Pressable onPress={() => openModal(group)}>
          <View style={[styles.qtyFooter, locId ? styles.qtyFooterFiltered : null]}>
            {rooms.map((room) => {
              const qty = roomQty(productWithQty, room);
              if (locId && qty <= 0) {
                return (
                  <Text key={room.id} style={[styles.qtyLine, qtyLineStyle(0)]} numberOfLines={1}>
                    {room.label} Qty {formatQty(qty)}
                  </Text>
                );
              }
              if (!locId && qty <= 0) return null;
              return (
                <Text key={room.id} style={[styles.qtyLine, qtyLineStyle(qty)]} numberOfLines={1}>
                  {room.label} Qty {formatQty(qty)}
                </Text>
              );
            })}
            {!locId ? (
              <Text style={[styles.qtyLine, styles.qtyTotal, qtyLineStyle(grand)]} numberOfLines={1}>
                Total {formatQty(grand)}
              </Text>
            ) : null}
          </View>
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.topToolbar}>
        <View style={styles.searchRow}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search storeroom product or SKU…"
            placeholderTextColor={theme.textMuted}
            value={search}
            onChangeText={setSearch}
            autoCorrect={false}
            autoCapitalize="none"
            clearButtonMode="while-editing"
          />
          <Pressable
            style={[styles.filterBtn, categoryFilterActive && styles.filterBtnActive]}
            onPress={() => setCategoryFilterOpen(true)}
            accessibilityLabel={categoryFilterActive
              ? `Category filter active (${selectedCategoryIds.size} selected)`
              : 'Filter by category'}
          >
            <MaterialCommunityIcons
              name="filter-outline"
              size={22}
              color={categoryFilterActive ? '#38bdf8' : '#94a3b8'}
            />
          </Pressable>
          <Pressable
            style={[
              styles.qtyZeroBtn,
              qtyZeroActive && styles.filterBtnActive,
            ]}
            onPress={() => {
              setQtyZeroFilter((prev) => !prev);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: qtyZeroActive }}
            accessibilityLabel={qtyZeroActive ? 'Qty 0 filter on' : 'Qty 0 filter'}
          >
            <Text style={[styles.qtyZeroBtnText, qtyZeroActive && styles.qtyZeroBtnTextActive]}>
              Qty 0
            </Text>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.locationChipScroll}
          contentContainerStyle={styles.locationChipRow}
        >
          <Pressable
            style={[styles.locationChip, !locationFilterId && styles.locationChipActive]}
            onPress={() => setLocationFilterId('')}
            accessibilityRole="button"
            accessibilityState={{ selected: !locationFilterId }}
            accessibilityLabel="All storerooms"
          >
            <Text style={[styles.locationChipText, !locationFilterId && styles.locationChipTextActive]}>
              All
            </Text>
          </Pressable>
          {storerooms.map((room) => {
            const selected = String(locationFilterId) === String(room.id);
            return (
              <Pressable
                key={room.id}
                style={[styles.locationChip, selected && styles.locationChipActive]}
                onPress={() => {
                  const next = selected ? '' : String(room.id);
                  setLocationFilterId(next);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Filter by ${room.label}`}
              >
                <Text style={[styles.locationChipText, selected && styles.locationChipTextActive]}>
                  {room.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>
      {loading && materials.length === 0 ? (
        <ActivityIndicator color={theme.primary} style={{ marginVertical: 16 }} />
      ) : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      <View style={styles.list}>
        {storeroomTabIds.map((locId) => {
          const paneData = filteredByTab[locId] || [];
          const room = storerooms.find((r) => String(r.id) === String(locId));
          const paneVol = locId
            ? sumFarmProductsStockVolumeM3(materials, {
              resolveLocQty: (item) => Math.max(0, Math.floor(Number(item?.qty_by_location?.[locId]) || 0)),
              peers: materials,
            })
            : null;
          const paneHeader = !locId
            ? (
              <FarmWarehouseFootprintPanel
                title="All storerooms"
                hideDimensions
                stockM3={allStoreroomsFootprintTotals.stockM3}
                capacityM3={allStoreroomsFootprintTotals.capacityM3}
                linesMissingDims={allStoreroomsFootprintTotals.linesMissingDims}
              />
            )
            : (room ? (
              <FarmWarehouseFootprintPanel
                warehouse={room}
                stockM3={paneVol?.stockM3 ?? 0}
                linesMissingDims={paneVol?.linesMissingDims ?? 0}
              />
            ) : null);
          return (
            <CatalogKeepAlivePane
              key={locId || 'all'}
              mounted={mountedStoreroomTabs.has(locId)}
              active={String(locationFilterId) === String(locId)}
            >
              <FlatList
                style={styles.list}
                data={paneData}
                keyExtractor={(item) => String(item.key || item.assembly_id || item.id)}
                ListHeaderComponent={paneHeader}
                numColumns={2}
                columnWrapperStyle={styles.gridRow}
                refreshing={refreshing}
                onRefresh={() => loadMaterials({ fromPull: true })}
                contentContainerStyle={paneData.length === 0 ? styles.listEmpty : styles.gridContent}
                renderItem={renderCardFor(locId)}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  !loading && !error ? (
                    <Text style={styles.emptyText}>
                      {search.trim()
                        ? 'No matching storeroom products.'
                        : (!locId && qtyZeroActive)
                          ? 'No storeroom products with zero stock.'
                          : 'No in-stock storeroom products. Tap Qty 0 to view zero stock.'}
                    </Text>
                  ) : null
                }
                {...CATALOG_LIST_PERF}
              />
            </CatalogKeepAlivePane>
          );
        })}
      </View>

      <Modal visible={Boolean(selectedMaterial)} transparent animationType="fade" onRequestClose={closeModal}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeModal} accessibilityLabel="Close product" />
          <View style={styles.inlayCard}>
            <Text style={styles.modalTitle}>{selectedGroup?.displayName || selectedMaterial?.name || 'Storeroom product'}</Text>
            <Text style={styles.modalSub}>
              Qty is per storeroom (read-only). Variants keep their own SKU and quantity.
            </Text>
            {selectedMaterial ? (() => {
              const rows = selectedGroup?.items?.length ? selectedGroup.items : [selectedMaterial];
              return (
                <ScrollView style={styles.inlayScroll} keyboardShouldPersistTaps="handled">
                  {rows.map((row) => {
                    const aid = String(row.assembly_id || row.id);
                    const cardImage = resolveProductImageUrl(row);
                    const volumeQty = warehouseDimensionVolumeQty(
                      row,
                      itemScopeQty(row, locationFilterId),
                    );
                    return (
                      <View key={aid} style={styles.inlayBlock}>
                  {canUploadPhoto ? (
                    <Pressable
                      style={styles.photoBtn}
                      onPress={() => pickAndUploadPhoto(aid)}
                      disabled={Boolean(photoBusyId)}
                    >
                      <Text style={styles.photoBtnText}>
                        {photoBusyId ? 'Uploading photo…' : 'Change photo'}
                      </Text>
                    </Pressable>
                  ) : null}
                  <View style={styles.inlayRowTop}>
                    <Pressable onPress={() => setPhotoPreview({ uri: cardImage, title: readVariantName(row) || row.name })}>
                      <CatalogUniformThumb uri={cardImage} style={styles.inlayThumb} />
                    </Pressable>
                    <View style={styles.inlayInfo}>
                      <Text style={styles.inlaySku}>{readVariantName(row) || row.name}</Text>
                      {formatCountryOfOriginDisplay(readCountryOfOrigin(row)) ? (
                        <Text style={styles.inlaySku}>{formatCountryOfOriginDisplay(readCountryOfOrigin(row))}</Text>
                      ) : null}
                      {row.family_sku ? (
                        <Text style={styles.inlaySku}>{row.family_sku}</Text>
                      ) : null}
                      {(() => {
                        const pkg = packagingFromAssembly(row);
                        if (!pkg.enabled) return null;
                        const locId = locationFilterId || '';
                        const qty = itemScopeQty(row, locId);
                        const occ = locId
                          ? row.occupancy_by_location?.[locId]
                          : null;
                        const vol = occupiedVolumeForAssembly({
                          ...row,
                          quantity: qty,
                          location_id: locId,
                          physical_occupancy: occ,
                          inventory_revision: locId ? row.revision_by_location?.[locId] : null,
                        }, qty);
                        const uom = storeroomUomLabel(row, uomByCode) || 'units';
                        return (
                          <>
                            <Text style={styles.routeHint}>{formatStoreroomPackagingSummary(pkg, uom)}</Text>
                            <Text style={styles.routeHint}>
                              {formatOccupancyBreakdown(pkg, occ, qty, uom, {
                                unitDims: {
                                  length: row.dim_length,
                                  width: row.dim_width,
                                  height: row.dim_height,
                                  dim_unit: row.dim_unit,
                                },
                                inventoryRevision: locId ? row.revision_by_location?.[locId] : null,
                              })}
                            </Text>
                            <Text style={styles.routeHint}>
                              Occupied space: {vol.complete ? `${formatVolumeM3(vol.occupiedM3)} m³` : 'estimate incomplete'}
                              {vol.estimated ? ' (estimate)' : ''}
                            </Text>
                          </>
                        );
                      })()}
                      <Text style={styles.routeHint}>
                        {formatAssemblyDimensions(selectedMaterial) || 'Dimensions (cm) —'}
                      </Text>
                      <Text style={styles.routeHint}>
                        {formatAssemblyVolumeLine(selectedMaterial, volumeQty) || 'Total volume (m³) —'}
                      </Text>
                    </View>
                  </View>
                  {storerooms.map((room) => {
                    const qty = roomQty(row, room);
                    const locKey = `${aid}::${room.id}`;
                    const showReceive = canReceiveStock && (!locationFilterId || String(room.id) === String(locationFilterId));
                    return (
                      <View key={room.id} style={styles.roomRow}>
                        <View style={styles.roomHead}>
                          <Text style={styles.roomName}>{room.label}</Text>
                          <Text style={[styles.roomQty, qtyLineStyle(qty)]}>{formatQty(qty)}</Text>
                        </View>
                        {showReceive ? (
                          <View style={{ gap: 8, marginTop: 8 }}>
                            {(() => {
                              const pkg = packagingFromAssembly(row);
                              const packaged = packagingIsEnabled(pkg);
                              const directMode = Boolean(receiveDirectModeById[locKey]) || !packaged;
                              const levels = pkg.levels || [];
                              if (packaged && !directMode) {
                                const outer = levels[0];
                                const flexible = outer && ['packet', 'bag', 'carrier_bag', 'sack', 'bundle'].includes(outer.type);
                                const variableRows = receiveVariableById[locKey] || [];
                                const variableOn = variableRows.length > 0;
                                const outerName = packagingTypeLabel(outer?.type, outer?.custom_name).toLowerCase() || 'pack';
                                return (
                              <>
                                {packagingHierarchyLines(pkg).map((line) => (
                                  <Text key={line} style={styles.routeHint}>{line}</Text>
                                ))}
                                {flexible ? (
                                  <Pressable
                                    onPress={() => setReceiveVariableById((p) => ({
                                      ...p,
                                      [locKey]: variableOn ? [] : [{ base_qty: '' }],
                                    }))}
                                  >
                                    <Text style={styles.routeHint}>
                                      {I18nManager.isRTL
                                        ? `${stockLabel('unequal').split(' / ')[0]} / Each ${outerName} contains a different quantity`
                                        : `Each ${outerName} contains a different quantity / ${STOCK_I18N.ar.unequal}`}
                                    </Text>
                                  </Pressable>
                                ) : null}
                                {variableOn ? (
                                  <>
                                    {variableRows.map((rowVar, i) => (
                                      <TextInput
                                        key={`var-${i}`}
                                        style={[styles.searchInput, { minHeight: 40 }]}
                                        keyboardType="decimal-pad"
                                        placeholder={`${packagingTypeLabel(outer?.type, outer?.custom_name)} ${i + 1}`}
                                        placeholderTextColor={theme.textMuted}
                                        value={rowVar.base_qty || ''}
                                        onChangeText={(v) => setReceiveVariableById((prev) => {
                                          const next = [...(prev[locKey] || [])];
                                          next[i] = { ...next[i], base_qty: v };
                                          return { ...prev, [locKey]: next };
                                        })}
                                      />
                                    ))}
                                    <Pressable onPress={() => setReceiveVariableById((p) => ({
                                      ...p,
                                      [locKey]: [...(p[locKey] || []), { base_qty: '' }],
                                    }))}
                                    >
                                      <Text style={styles.routeHint}>{stockLabel('addPack')}</Text>
                                    </Pressable>
                                  </>
                                ) : (
                                  <>
                                {levels.length ? levels.map((lvl, index) => (
                                  <TextInput
                                    key={lvl.id}
                                    style={[styles.searchInput, { minHeight: 40 }]}
                                    keyboardType="number-pad"
                                    placeholder={`${packagingTypeLabel(lvl.type, lvl.custom_name)}${index === 0 ? '' : ' additional'}`}
                                    placeholderTextColor={theme.textMuted}
                                    value={(receiveLevelQtyById[locKey] || {})[lvl.id] || ''}
                                    onChangeText={(v) => setReceiveLevelQtyById((prev) => ({
                                      ...prev,
                                      [locKey]: { ...(prev[locKey] || {}), [lvl.id]: v },
                                    }))}
                                  />
                                )) : (
                                  <>
                                    <TextInput
                                      style={[styles.searchInput, { minHeight: 40 }]}
                                      keyboardType="number-pad"
                                      placeholder={stockLabel('boxes')}
                                      placeholderTextColor={theme.textMuted}
                                      value={receiveBoxesById[locKey] || ''}
                                      onChangeText={(v) => setReceiveBoxesById((prev) => ({ ...prev, [locKey]: v }))}
                                    />
                                    <TextInput
                                      style={[styles.searchInput, { minHeight: 40 }]}
                                      keyboardType="number-pad"
                                      placeholder={stockLabel('packets')}
                                      placeholderTextColor={theme.textMuted}
                                      value={receivePacketsById[locKey] || ''}
                                      onChangeText={(v) => setReceivePacketsById((prev) => ({ ...prev, [locKey]: v }))}
                                    />
                                  </>
                                )}
                                <TextInput
                                  style={[styles.searchInput, { minHeight: 40 }]}
                                  keyboardType="number-pad"
                                  placeholder={stockLabel('loose')}
                                  placeholderTextColor={theme.textMuted}
                                  value={receiveLooseById[locKey] || ''}
                                  onChangeText={(v) => setReceiveLooseById((prev) => ({ ...prev, [locKey]: v }))}
                                />
                                  </>
                                )}
                                <Pressable onPress={() => setReceiveDirectModeById((p) => ({ ...p, [locKey]: true }))}>
                                  <Text style={styles.routeHint}>{stockLabel('enterTotal')}</Text>
                                </Pressable>
                              </>
                                );
                              }
                              return (
                              <>
                                <TextInput
                                  style={[styles.searchInput, { minHeight: 40 }]}
                                  keyboardType="decimal-pad"
                                  placeholder={stockLabel(packaged ? 'direct' : 'addUnits')}
                                  placeholderTextColor={theme.textMuted}
                                  value={addUnitsById[locKey] || ''}
                                  onChangeText={(v) => setAddUnitsById((prev) => ({ ...prev, [locKey]: v }))}
                                />
                                {packaged ? (
                                  <Pressable onPress={() => setReceiveDirectModeById((p) => ({ ...p, [locKey]: false }))}>
                                    <Text style={styles.routeHint}>{stockLabel('enterPacks')}</Text>
                                  </Pressable>
                                ) : null}
                              </>
                              );
                            })()}
                            <Text style={styles.routeHint}>
                              {`${stockLabel('current')}: ${formatQty(qty)}`}
                            </Text>
                            <Pressable
                              style={styles.photoBtn}
                              disabled={Boolean(receiveBusyId)}
                              onPress={() => submitReceiveUnits(aid, room, row)}
                            >
                              <Text style={styles.photoBtnText}>{receiveBusyId === locKey ? 'Saving…' : stockLabel('confirmReceive')}</Text>
                            </Pressable>
                          </View>
                        ) : null}
                        {canCorrectStock && (!locationFilterId || String(room.id) === String(locationFilterId)) ? (
                          <View style={{ gap: 8, marginTop: 8 }}>
                            <TextInput
                              style={[styles.searchInput, { minHeight: 40 }]}
                              keyboardType="decimal-pad"
                              placeholder={stockLabel('correct')}
                              placeholderTextColor={theme.textMuted}
                              value={correctQtyById[locKey] || ''}
                              onChangeText={(v) => setCorrectQtyById((prev) => ({ ...prev, [locKey]: v }))}
                            />
                            <TextInput
                              style={[styles.searchInput, { minHeight: 40 }]}
                              placeholder={stockLabel('reason')}
                              placeholderTextColor={theme.textMuted}
                              value={correctReasonById[locKey] || ''}
                              onChangeText={(v) => setCorrectReasonById((prev) => ({ ...prev, [locKey]: v }))}
                            />
                            <Pressable
                              style={styles.photoBtn}
                              disabled={Boolean(receiveBusyId)}
                              onPress={() => submitCorrectUnits(aid, room, row)}
                            >
                              <Text style={styles.photoBtnText}>{stockLabel('correct')}</Text>
                            </Pressable>
                          </View>
                        ) : null}
                      </View>
                    );
                  })}
                  <Text style={[styles.qtyLine, styles.qtyTotal, qtyLineStyle(itemScopeQty(row, ''))]}>
                    Total {formatQty(itemScopeQty(row, ''))}
                  </Text>
                      </View>
                    );
                  })}
                </ScrollView>
              );
            })() : null}
            <Pressable style={styles.closeBtn} onPress={closeModal} disabled={Boolean(photoBusyId)}>
              <Text style={styles.closeBtnText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      <Modal
        visible={categoryFilterOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCategoryFilterOpen(false)}
      >
        <Pressable style={styles.categoryModalBackdrop} onPress={() => setCategoryFilterOpen(false)}>
          <View style={styles.categoryPickerSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.categoryPickerHeader}>
              <Text style={styles.categoryPickerTitle}>Categories in Storerooms</Text>
              {categoryFilterActive ? (
                <Pressable
                  onPress={() => setSelectedCategoryIds(new Set())}
                  accessibilityLabel="Clear category filter"
                >
                  <Text style={styles.categoryPickerClear}>Clear</Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={styles.categoryPickerHint}>
              {qtyZeroActive
                ? 'Only categories with products at qty 0.'
                : 'Only categories with products in stock (qty > 0).'}
            </Text>
            {categoryOptions.length === 0 ? (
              <Text style={styles.categoryPickerEmpty}>No products to filter yet.</Text>
            ) : (
              <ScrollView style={styles.categoryPickerList} keyboardShouldPersistTaps="handled">
                {categoryOptions.map((opt) => {
                  const checked = selectedCategoryIds.has(opt.id);
                  return (
                    <Pressable
                      key={opt.id}
                      style={[styles.categoryPickerRow, checked && styles.categoryPickerRowActive]}
                      onPress={() => toggleCategoryFilterId(opt.id)}
                    >
                      <MaterialCommunityIcons
                        name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                        size={22}
                        color={checked ? '#38bdf8' : '#94a3b8'}
                      />
                      <Text style={styles.categoryPickerRowText} numberOfLines={2}>
                        {opt.name}
                      </Text>
                      <Text style={styles.categoryPickerCount}>{opt.count}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            )}
            <Pressable
              style={styles.categoryPickerDone}
              onPress={() => setCategoryFilterOpen(false)}
            >
              <Text style={styles.categoryPickerDoneText}>Done</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      <CatalogLabelPrintModal
        visible={Boolean(labelPrintItem)}
        item={labelPrintItem}
        onClose={() => setLabelPrintItem(null)}
      />
      <CatalogProductPhotoZoomModal
        visible={Boolean(photoPreview?.uri)}
        uri={photoPreview?.uri}
        title={photoPreview?.title}
        onClose={() => setPhotoPreview(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.bg,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  topToolbar: {
    marginBottom: 12,
    gap: 10,
    zIndex: 8,
    elevation: 12,
    backgroundColor: theme.bg,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  searchInput: {
    flex: 1,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: theme.radiusSm,
    color: theme.text,
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  filterBtn: {
    width: 48,
    height: 48,
    borderRadius: theme.radiusSm,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterBtnActive: {
    borderColor: '#38bdf8',
    backgroundColor: 'rgba(12, 74, 110, 0.45)',
  },
  qtyZeroBtn: {
    height: 48,
    paddingHorizontal: 10,
    borderRadius: theme.radiusSm,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyZeroBtnDisabled: {
    opacity: 0.55,
  },
  qtyZeroBtnText: {
    color: theme.textMuted,
    fontSize: 12,
    fontWeight: '700',
  },
  qtyZeroBtnTextActive: {
    color: '#e0f2fe',
  },
  errorText: { color: theme.danger, marginBottom: 10, fontWeight: '600' },
  list: { flex: 1 },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  gridContent: { paddingHorizontal: 10, paddingBottom: 24 },
  gridRow: productGridCatalogRowStyle,
  locationChipScroll: {
    flexGrow: 0,
    flexShrink: 0,
  },
  locationChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  locationChip: {
    alignSelf: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
  },
  locationChipActive: {
    borderColor: '#38bdf8',
    backgroundColor: 'rgba(12, 74, 110, 0.45)',
  },
  locationChipText: {
    color: theme.textMuted,
    fontSize: 13,
    fontWeight: '700',
  },
  locationChipTextActive: {
    color: '#e0f2fe',
  },
  gridCard: {
    ...productGridCatalogCardStyle,
    backgroundColor: theme.surface,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
  },
  cardPressed: { opacity: 0.92 },
  cardPress: { padding: 4, paddingBottom: 0, justifyContent: 'flex-start' },
  cardPressFiltered: { paddingBottom: 0 },
  cardBody: { flexShrink: 1 },
  cardDims: { color: theme.textMuted, fontSize: 11, marginTop: 2 },
  cardVol: { color: theme.textMuted, fontSize: 11, marginTop: 1 },
  cardUom: { color: '#38bdf8', fontSize: 11, fontWeight: '700', marginTop: 3, textAlign: 'center' },
  thumbWrap: { position: 'relative' },
  printFab: { position: 'absolute', top: 8, left: 8, zIndex: 2 },
  thumb: { width: '100%', aspectRatio: 1, borderRadius: 8, backgroundColor: '#ffffff' },
  thumbEmpty: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 8,
    backgroundColor: theme.surface,
  },
  cardTitle: { color: theme.text, fontSize: 13, fontWeight: '700', marginTop: 6 },
  cardSku: { color: theme.textMuted, fontSize: 11, marginTop: 1, minHeight: 15 },
  qtyFooterFiltered: {
    marginTop: 0,
    paddingTop: 0,
    minHeight: 0,
  },
  qtyFooter: {
    marginTop: 0,
    paddingTop: 2,
    paddingBottom: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexGrow: 0,
    flexShrink: 0,
  },
  qtyLine: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '800',
    textAlign: 'center',
    width: '100%',
    paddingHorizontal: 2,
  },
  qtyTotal: { marginTop: 2 },
  qtyPositive: { color: '#069506' },
  qtyZero: { color: '#B30707' },
  emptyText: { color: theme.textMuted, textAlign: 'center', padding: 24 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.62)',
    justifyContent: 'center',
    padding: 18,
  },
  inlayCard: {
    backgroundColor: theme.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 16,
    maxHeight: '82%',
  },
  modalTitle: { color: theme.text, fontSize: 18, fontWeight: '800' },
  modalSub: { color: theme.textMuted, fontSize: 13, marginTop: 6, marginBottom: 10 },
  inlayScroll: { maxHeight: 420 },
  inlayRowTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 8,
  },
  inlayInfo: { flex: 1, minWidth: 0 },
  inlaySku: { fontSize: 12, color: theme.textMuted, marginTop: 2 },
  inlayThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: theme.surface,
  },
  routeHint: { color: theme.textMuted, fontSize: 12, fontWeight: '700', marginTop: 8 },
  photoBtn: {
    alignSelf: 'flex-start',
    marginBottom: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: theme.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.border,
  },
  photoBtnText: { color: theme.primary, fontWeight: '700' },
  roomRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    paddingVertical: 10,
  },
  roomHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roomName: { color: theme.text, fontWeight: '700', fontSize: 15 },
  roomQty: { fontSize: 16, fontWeight: '800' },
  categoryModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    justifyContent: 'flex-end',
  },
  categoryPickerSheet: {
    backgroundColor: theme.surfaceElevated,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 20,
    borderWidth: 1,
    borderColor: theme.border,
  },
  categoryPickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryPickerTitle: { color: theme.text, fontSize: 16, fontWeight: '700', flex: 1 },
  categoryPickerClear: { color: '#38bdf8', fontSize: 14, fontWeight: '600', paddingVertical: 4, paddingLeft: 12 },
  categoryPickerHint: {
    color: theme.textMuted,
    fontSize: 13,
    marginBottom: 10,
  },
  categoryPickerEmpty: {
    color: theme.textMuted,
    paddingVertical: 16,
  },
  categoryPickerList: { maxHeight: 360 },
  categoryPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  categoryPickerRowActive: { backgroundColor: 'rgba(12, 74, 110, 0.35)' },
  categoryPickerRowText: { color: theme.text, fontSize: 15, flex: 1 },
  categoryPickerCount: { color: theme.textMuted, fontSize: 13, fontWeight: '600', minWidth: 28, textAlign: 'right' },
  categoryPickerDone: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: theme.primary,
    alignItems: 'center',
  },
  categoryPickerDoneText: { color: '#f8fafc', fontWeight: '700', fontSize: 15 },
  inlayBlock: {
    marginBottom: 16,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  closeBtn: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#334155',
    alignItems: 'center',
  },
  closeBtnText: { color: '#f8fafc', fontWeight: '700' },
});
