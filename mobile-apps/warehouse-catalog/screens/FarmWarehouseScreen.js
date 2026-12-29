import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  PixelRatio,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSharedMobileAccessGrant, useSharedMobileAccessUserEmail } from '../shared/MobileAccessGrantContext';
import {
  isCatalogLocationStockIncreaseAllowed,
  isCatalogPageLabelPrintAllowed,
} from '../shared/mobileAccessManifest';
import CatalogLabelPrintModal, { CatalogLabelPrintIconButton } from '../shared/CatalogLabelPrintModal';
import { warehouseMobileRequest } from '../shared/warehouseMobileApi';
import {
  clearFarmWarehouseListInflight,
  farmWarehouseListCacheFresh,
  peekFarmWarehouseListCache,
  setFarmWarehouseListCache,
  setFarmWarehouseListInflight,
  takeFarmWarehouseListInflight,
} from '../shared/farmWarehouseListCache';
import { FARM_GROUP_WAREHOUSE_DEFS } from '../vendor/repoSrc/constants/farmWarehouseLocations.js';
import { resolveProductImageUrl } from '../shared/lusakaStock/formatPrice';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import CatalogUniformThumb from '../shared/CatalogUniformThumb';
import CatalogProductPhotoZoomModal from '../shared/CatalogProductPhotoZoomModal';
import { readFarmCatalogNumber } from '../shared/farmBoardCatalogNumber';
import { readPalletLocationNumber } from '../shared/warehousePalletLocation';
import { assemblyIsMaterialRoll } from '../shared/warehouseMaterialRolls';
import {
  FARM_DELIVERY_ROUTE_KEYS,
  FARM_DELIVERY_ROUTE_LABELS,
  normalizeFarmDeliveryRoutes,
  readFarmDeliveryRoutes,
} from '../shared/farmDeliveryRoutes';
import {
  formatAssemblyDimensions,
  formatAssemblyVolumeLine,
  productGridDimensionLabel,
  productGridVolumeLabel,
  warehouseDimensionVolumeQty,
} from '../shared/warehouseAssemblySpecs';
import ProductGridSpecLines from '../shared/ProductGridSpecLines';
import { formatWarehouseDimensionQtyLine, withLabelPrintDimensionOptions } from '../shared/warehouseSkuDimensionVariants';
import {
  catalogGroupMatchesSearch,
  collapseWarehouseCatalogGroups,
  filterCatalogGroupsByQty,
  readVariantName,
  showViewVariantsControl,
} from '../shared/warehouseProductGroups';
import { formatCountryOfOriginDisplay, readCountryOfOrigin } from '../shared/countryOfOrigin';
import {
  leftoverQtyForFarmProduct,
  setQtyForFarmProduct,
  shouldShowFarmWarehouseSetAwareRow,
} from '../shared/farmWarehouseSetDisplay';
import { theme } from '../shared/theme';
import { CATALOG_LIST_PERF } from '../shared/catalogListPerf';
import { CatalogKeepAlivePane, useCatalogKeepAliveIds } from '../shared/CatalogKeepAlivePane';
import FarmWarehouseFootprintPanel from '../shared/components/FarmWarehouseFootprintPanel';
import {
  readWarehouseFootprintCapacityM3,
  sumFarmProductsStockVolumeM3,
  warehouseUtilizationPercent,
} from '../shared/farmWarehouseFootprint';
import { farmInventoryFinishedUnits, resolveFarmUnitsPerCarton } from '../shared/farmBoxStock';
import { formatWarehouseLocationBoxQty } from '../shared/warehouseUnitsPerCarton';
import {
  productGridCatalogCardStyle,
  productGridCatalogRowStyle,
} from '../shared/catalogGridCardHeight';

const CARD_MIN_SIZE = PixelRatio.roundToNearestPixel((8 * 160) / 2.54 / PixelRatio.get());
const CARD_GAP = 12;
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

const PRESET_SUFFIXES = [
  '3 Seater Recliner',
  '2 Seater Recliner',
  'Single Seater Recliner',
  '1 Seater Recliner',
  'Dresser Table Mirror',
  'Dresser Mirror',
  'Dresser Table',
  'Buffet Mirror',
  'Dining Table',
  'Dining Chair',
  'Coffee Table',
  'Lounge Chair',
  'Single Seater',
  'Corner Sofa',
  'Side Table',
  '3 Seater',
  '2 Seater',
  '1 Seater',
  'Recliner',
  'Curtains',
  'Pillows',
  'Buffet',
  'L Shape',
];

function extractBaseName(productName) {
  const n = String(productName || '').trim();
  if (!n) return '';
  for (const suffix of PRESET_SUFFIXES) {
    const tail = ` ${suffix}`;
    if (n.toLowerCase().endsWith(tail.toLowerCase())) {
      return n.slice(0, -tail.length).trim();
    }
  }
  return n;
}

function farmQty(item) {
  return Math.max(0, Math.floor(Number(item?.farm_qty ?? item?.quantity) || 0));
}

function productCardImageUrl(item) {
  const catalog = String(item?.image_url || '').trim();
  const wip = String(item?.floor2_image_url || '').trim();
  // Same as web Farm photo: WIP swatch first. Catalog image_url can be a
  // letterboxed portrait (Black Cherry) while WIP is the full square board.
  return resolveProductImageUrl(wip) || resolveProductImageUrl(catalog) || '';
}

/** One farm card per product group, shared SKU, or standalone product. */
function floor2ProductsAsFlatCards(products, groupRecords) {
  return collapseWarehouseCatalogGroups(products, { groupRecords }).map((g) => {
    const qtyByLocation = {};
    let totalFarm = 0;
    (g.variants || []).forEach((item) => {
      totalFarm += Math.max(0, Math.floor(Number(item.grand_qty ?? item.farm_qty ?? item.quantity) || 0));
      const byLoc = item.qty_by_location && typeof item.qty_by_location === 'object' ? item.qty_by_location : {};
      Object.keys(byLoc).forEach((lid) => {
        qtyByLocation[lid] = (qtyByLocation[lid] || 0)
          + Math.max(0, Math.floor(Number(byLoc[lid]) || 0));
      });
    });
    return {
      ...g,
      items: g.variants,
      totalFarm,
      qtyByLocation,
      imageUrl: g.imageUrl || productCardImageUrl(g.variants[0]),
    };
  }).sort((a, b) => a.displayName.localeCompare(b.displayName));
}

function formatQty(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return String(Math.max(0, Math.floor(n)));
}

function farmSlotStockText(product, qty, locationLabel = '') {
  const per = resolveFarmUnitsPerCarton(product);
  const units = farmInventoryFinishedUnits(qty, per);
  return formatWarehouseLocationBoxQty(locationLabel, units, per);
}

function qtyLineStyle(qty) {
  return qty > 0 ? farmCardStyles.qtyPositive : farmCardStyles.qtyZero;
}

function isFarmWarehouseSlot(wh, farmLocationId) {
  const id = String(wh?.id || '');
  const key = String(wh?.key || '').toLowerCase();
  const label = String(wh?.label || '').toLowerCase();
  return key === 'farm'
    || label === 'farm'
    || id === 'farm'
    || (farmLocationId && id === String(farmLocationId));
}

function mergeWarehouseSlots(apiList, farmLocationId) {
  const rows = Array.isArray(apiList) ? apiList : [];
  return FARM_GROUP_WAREHOUSE_DEFS.map((d) => {
    const hit = rows.find((w) => {
      const key = String(w.key || '').toLowerCase();
      const label = String(w.label || w.name || '').toLowerCase();
      return key === d.key || label === d.label.toLowerCase() || (d.key === 'farm' && String(w.id) === String(farmLocationId));
    });
    const metadata = hit?.metadata && typeof hit.metadata === 'object' ? { ...hit.metadata } : {};
    if (hit?.warehouse_footprint && typeof hit.warehouse_footprint === 'object') {
      metadata.warehouse_footprint = hit.warehouse_footprint;
    }
    return {
      id: String(hit?.id || (d.key === 'farm' ? farmLocationId : '') || d.key),
      key: d.key,
      label: d.label,
      name: d.name,
      metadata,
      warehouse_footprint: metadata.warehouse_footprint || hit?.warehouse_footprint || null,
      capacity_m3: hit?.capacity_m3 ?? hit?.capacityM3 ?? null,
    };
  });
}

function farmGroupScopeQty(group, locationFilterId, warehouses, farmLocationId) {
  if (locationFilterId) {
    const n = Number(group?.qtyByLocation?.[locationFilterId]);
    if (Number.isFinite(n)) return n;
    const hereWh = (warehouses || []).find((wh) => String(wh.id) === String(locationFilterId));
    if (!hereWh) return 0;
    return (group.items || []).reduce(
      (sum, item) => sum + qtyForWarehouseSlot(item, hereWh, farmLocationId),
      0,
    );
  }
  if (group?.displayQty != null) return Number(group.displayQty) || 0;
  return Number(group.totalFarm) || 0;
}

function qtyForWarehouseSlot(item, wh, farmLocationId) {
  if (item?.set_component === true) {
    return leftoverQtyForFarmProduct(item, wh?.id);
  }
  const by = item?.qty_by_location || {};
  const raw = by[wh?.id];
  if (raw != null && raw !== '') {
    const mapped = Number(raw);
    if (Number.isFinite(mapped)) return Math.max(0, Math.floor(mapped));
  }
  if (isFarmWarehouseSlot(wh, farmLocationId) && item?.farm_qty != null && item.farm_qty !== '') {
    return Math.max(0, Math.floor(Number(item.farm_qty) || 0));
  }
  return 0;
}

const FarmGroupListRow = memo(function FarmGroupListRow({
  group,
  busyId,
  onOpen,
  warehouses,
  canIncreaseStock,
  canPrintLabel,
  onPrintLabel,
  onPreviewImage,
  farmLocationId,
  locationFilterId,
}) {
  const product = group.items?.[0];
  const cardImage = group.imageUrl || productCardImageUrl(product);
  const cardBusy = group.items.some(
    (row) => busyId === String(row.assembly_id || row.id),
  );
  const sku = group.isProductGroup ? '' : String(product?.family_sku || '').trim();
  const allRooms = Array.isArray(warehouses) && warehouses.length
    ? warehouses
    : [{ id: farmLocationId || 'farm', label: 'Farm', key: 'farm' }];
  const rooms = locationFilterId
    ? allRooms.filter((wh) => String(wh.id) === String(locationFilterId))
    : allRooms;
  const productWithQty = {
    ...product,
    qty_by_location: group.qtyByLocation || product?.qty_by_location || {},
    farm_qty: product?.farm_qty ?? product?.quantity,
  };
  const grand = locationFilterId
    ? Number(group.qtyByLocation?.[locationFilterId] ?? 0) || 0
    : (group.displayQty != null
      ? Number(group.displayQty) || 0
      : allRooms.reduce(
        (sum, wh) => sum + qtyForWarehouseSlot(productWithQty, wh, farmLocationId),
        0,
      ));
  return (
    <View
      style={[
        farmCardStyles.gridCard,
        cardBusy && farmCardStyles.cardBusy,
      ]}
    >
      <View style={[farmCardStyles.cardPress, locationFilterId ? farmCardStyles.cardPressFiltered : null]}>
        <View style={farmCardStyles.cardBody}>
          <View style={farmCardStyles.thumbWrap}>
          {cardImage && !canIncreaseStock ? (
            <Pressable
              onPress={() => onPreviewImage?.(cardImage, group.displayName)}
              accessibilityRole="imagebutton"
              accessibilityLabel={`Enlarge photo for ${group.displayName}`}
            >
              <CatalogUniformThumb uri={cardImage} />
            </Pressable>
          ) : (
            <Pressable disabled={Boolean(busyId)} onPress={() => onOpen(group)}>
              <CatalogUniformThumb uri={cardImage} />
            </Pressable>
          )}
          {canPrintLabel ? (
            <View style={farmCardStyles.printFab} pointerEvents="box-none">
              <CatalogLabelPrintIconButton
                onPress={() => onPrintLabel?.(group, product)}
              />
            </View>
          ) : null}
          </View>
          <Pressable disabled={Boolean(busyId)} onPress={() => onOpen(group)}>
          <ProductGridSpecLines
            title={group.displayName}
            sku={sku}
            assembly={product}
            dimLines={(group.items || []).map((it) => ({
              text: formatWarehouseDimensionQtyLine(
                it,
                locationFilterId
                  ? qtyForWarehouseSlot({ ...it, qty_by_location: it.qty_by_location || {} }, rooms[0], farmLocationId)
                  : Math.max(0, Math.floor(Number(it.grand_qty ?? it.farm_qty ?? it.quantity) || 0)),
              ),
            }))}
            stockQty={warehouseDimensionVolumeQty(
              product,
              locationFilterId ? (rooms[0] ? qtyForWarehouseSlot(productWithQty, rooms[0], farmLocationId) : 0) : grand,
            )}
            extra={(
              <>
                {showViewVariantsControl(group) ? (
                  <Pressable
                    onPress={() => onOpen(group)}
                    accessibilityRole="button"
                    accessibilityLabel={`View Variants (${group.visibleCount || group.items.length})`}
                  >
                    <Text style={farmCardStyles.cardCat} numberOfLines={1}>
                      {`View Variants (${group.visibleCount || group.items.length})`}
                    </Text>
                  </Pressable>
                ) : null}
                {formatCountryOfOriginDisplay(readCountryOfOrigin(product)) && !showViewVariantsControl(group) ? (
                  <Text style={farmCardStyles.cardCat} numberOfLines={1}>
                    {formatCountryOfOriginDisplay(readCountryOfOrigin(product))}
                  </Text>
                ) : null}
                {readFarmCatalogNumber(product) ? (
                  <Text style={farmCardStyles.cardCat} numberOfLines={1}>
                    {`Cat. # ${readFarmCatalogNumber(product)}`}
                  </Text>
                ) : null}
                {readPalletLocationNumber(product) ? (
                  <Text style={farmCardStyles.cardCat} numberOfLines={1}>
                    {`Pallet ${readPalletLocationNumber(product)}`}
                  </Text>
                ) : null}
              </>
            )}
          />
          </Pressable>
        </View>
        <Pressable disabled={Boolean(busyId)} onPress={() => onOpen(group)}>
        <View style={[farmCardStyles.qtyFooter, locationFilterId ? farmCardStyles.qtyFooterFiltered : null]}>
          {rooms.map((wh) => {
            const qty = qtyForWarehouseSlot(productWithQty, wh, farmLocationId);
            if (qty <= 0) return null;
            return (
              <Text key={wh.id} style={[farmCardStyles.qtyLine, qtyLineStyle(qty)]} numberOfLines={4}>
                {farmSlotStockText(productWithQty, qty, wh.label)}
              </Text>
            );
          })}
          {!locationFilterId ? (
            <Text style={[farmCardStyles.qtyLine, farmCardStyles.qtyTotal, qtyLineStyle(grand)]} numberOfLines={4}>
              {farmSlotStockText(productWithQty, grand, 'Total')}
            </Text>
          ) : null}
        </View>
        </Pressable>
      </View>
    </View>
  );
});

const farmCardStyles = StyleSheet.create({
  gridCard: {
    ...productGridCatalogCardStyle,
    backgroundColor: theme.surface,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
  },
  cardPressed: { opacity: 0.92 },
  cardBusy: { opacity: 0.7 },
  cardPress: { padding: 4, paddingBottom: 0, justifyContent: 'flex-start' },
  cardPressFiltered: { paddingBottom: 0 },
  cardBody: { flexShrink: 1 },
  thumbWrap: { position: 'relative' },
  printFab: { position: 'absolute', top: 8, left: 8, zIndex: 2 },
  qtyTotal: { marginTop: 2 },
  cardCat: { color: '#38bdf8', fontSize: 11, fontWeight: '700', marginTop: 3, textAlign: 'center' },
  qtyFooterFiltered: {
    marginTop: 0,
    paddingTop: 0,
    minHeight: 0,
  },
  qtyFooter: {
    marginTop: 0,
    paddingTop: 2,
    paddingBottom: 0,
    minHeight: 0,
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
  qtyPositive: { color: '#069506' },
  qtyZero: { color: '#B30707' },
});

export default function FarmWarehouseScreen() {
  const navigation = useNavigation();
  const grant = useSharedMobileAccessGrant();
  const userEmail = useSharedMobileAccessUserEmail();
  const canIncreaseStock = isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_farm_1', userEmail);
  const canPrintLabel = isCatalogPageLabelPrintAllowed(grant, 'warehouse_farm_1', userEmail);
  const [labelPrintItem, setLabelPrintItem] = useState(null);
  const [catalogDraftById, setCatalogDraftById] = useState({});
  const [routeDraftById, setRouteDraftById] = useState({});

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [products, setProducts] = useState([]);
  const [groupRecords, setGroupRecords] = useState([]);
  const productsRef = useRef([]);
  productsRef.current = products;
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [inlayGroupKey, setInlayGroupKey] = useState('');
  const [farmLocationId, setFarmLocationId] = useState('');
  const [warehouses, setWarehouses] = useState(() => mergeWarehouseSlots([], ''));
  const [photoPreview, setPhotoPreview] = useState(null);
  const [locationFilterId, setLocationFilterId] = useState('');
  const [qtyZeroFilter, setQtyZeroFilter] = useState(false);
  const allWarehousesTab = !locationFilterId;
  const qtyZeroActive = qtyZeroFilter;
  const [categoryFilterOpen, setCategoryFilterOpen] = useState(false);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState(() => new Set());
  const [materialRollsView, setMaterialRollsView] = useState(false);
  const [materialRollCategoryIds, setMaterialRollCategoryIds] = useState([]);
  const [mCategoryFilter, setMCategoryFilter] = useState('');

  const applyFarmListPayload = useCallback((res) => {
    const list = Array.isArray(res?.products) ? res.products : [];
    const groupById = new Map((res?.product_groups || []).map((g) => [String(g.id), g]));
    const filtered = list
      .filter((row) => row?.farm_catalog === true || row?.farm_warehouse_product === true)
      .map((row) => {
        const gid = String(row?.metadata?.product_group_id || row?.product_group_id || '').trim();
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
    const farmId = String(res?.farm_location_id || '').trim();
    setProducts(filtered);
    setGroupRecords(Array.isArray(res?.product_groups) ? res.product_groups : []);
    setFarmLocationId(farmId);
    setWarehouses(mergeWarehouseSlots(res?.warehouses, farmId));
    setMaterialRollCategoryIds(Array.isArray(res?.material_roll_category_ids)
      ? res.material_roll_category_ids.map((id) => String(id))
      : []);
    setFarmWarehouseListCache({
      products: filtered,
      warehouses: res?.warehouses,
      farm_location_id: farmId,
    });
  }, []);

  const loadProducts = useCallback(async ({ fromPull = false } = {}) => {
    const memory = peekFarmWarehouseListCache();
    if (memory?.products?.length && productsRef.current.length === 0) {
      applyFarmListPayload(memory);
      setLoading(false);
    }
    const hasCached = productsRef.current.length > 0 || Boolean(memory?.products?.length);
    if (!hasCached) setLoading(true);
    else if (fromPull) setRefreshing(true);
    if (!fromPull && farmWarehouseListCacheFresh() && hasCached) {
      setLoading(false);
    }
    setError('');
    try {
      const pending = takeFarmWarehouseListInflight();
      const res = pending || setFarmWarehouseListInflight(warehouseMobileRequest('catalog-farm-list', {}));
      const data = await res;
      clearFarmWarehouseListInflight();
      applyFarmListPayload(data);
    } catch (e) {
      clearFarmWarehouseListInflight();
      setError(e?.message || 'Failed to load warehouse products');
      if (!hasCached) setProducts([]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [applyFarmListPayload]);

  useFocusEffect(
    useCallback(() => {
      loadProducts();
    }, [loadProducts]),
  );

  const allGroups = useMemo(() => floor2ProductsAsFlatCards(products, groupRecords), [products, groupRecords]);

  const categoryOptions = useMemo(() => {
    const counts = new Map();
    const names = new Map();
    products.forEach((item) => {
      const fakeGroup = {
        items: [item],
        qtyByLocation: item.qty_by_location || {},
        totalFarm: Math.max(0, Math.floor(Number(item.grand_qty ?? item.farm_qty ?? item.quantity) || 0)),
      };
      const scopeQty = farmGroupScopeQty(fakeGroup, locationFilterId, warehouses, farmLocationId);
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
  }, [products, locationFilterId, warehouses, farmLocationId, qtyZeroActive]);

  useEffect(() => {
    const valid = new Set(categoryOptions.map((o) => o.id));
    setSelectedCategoryIds((prev) => {
      if (!prev.size) return prev;
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [categoryOptions]);

  const categoryFilterActive = selectedCategoryIds.size > 0;

  const groupsForLocation = useCallback((locId, qtyZero) => {
    const q = String(deferredSearch || '').trim().toLowerCase();
    const qtyFor = (item) => farmGroupScopeQty({
      items: [item],
      qtyByLocation: item.qty_by_location || {},
      totalFarm: Math.max(0, Math.floor(Number(item.grand_qty ?? item.farm_qty ?? item.quantity) || 0)),
    }, locId, warehouses, farmLocationId);
    return filterCatalogGroupsByQty(allGroups, { qtyFor, qtyZero }).filter((group) => {
      const isRollGroup = (group.allVariants || group.items || []).some((item) => (
        assemblyIsMaterialRoll(item, materialRollCategoryIds)
      ));
      if (materialRollsView) {
        if (!isRollGroup) return false;
        if (mCategoryFilter) {
          const want = String(mCategoryFilter);
          if (!(group.allVariants || group.items || []).some((item) => String(item.category_id || '') === want)) {
            return false;
          }
        }
      } else if (isRollGroup) {
        return false;
      }
      if (selectedCategoryIds.size > 0) {
        const inCat = (group.allVariants || group.items || []).some((item) => (
          selectedCategoryIds.has(productCategoryKey(item))
        ));
        if (!inCat) return false;
      }
      if (!catalogGroupMatchesSearch(group, q)) return false;
      if (!(group.items || []).some((item) => shouldShowFarmWarehouseSetAwareRow(item, {
        leftoverQty: leftoverQtyForFarmProduct(item, locId),
        setQty: setQtyForFarmProduct(item, locId),
        searchActive: Boolean(q),
      }))) return false;
      return true;
    });
  }, [
    allGroups,
    deferredSearch,
    selectedCategoryIds,
    warehouses,
    farmLocationId,
    materialRollsView,
    materialRollCategoryIds,
    mCategoryFilter,
  ]);

  const farmTabIds = useMemo(
    () => ['', ...((warehouses.length ? warehouses : [{ id: farmLocationId || 'farm' }]).map((w) => String(w.id)))],
    [warehouses, farmLocationId],
  );
  const mountedFarmTabs = useCatalogKeepAliveIds(locationFilterId, farmTabIds);

  const groupsByTab = useMemo(() => {
    const next = {};
    farmTabIds.forEach((id) => {
      if (!mountedFarmTabs.has(id) && String(id) !== String(locationFilterId)) return;
      next[id] = groupsForLocation(id, qtyZeroActive);
    });
    return next;
  }, [farmTabIds, groupsForLocation, qtyZeroActive, mountedFarmTabs, locationFilterId]);

  const groups = groupsByTab[locationFilterId] || groupsByTab[''] || [];
  const inlayGroup = useMemo(
    () => groups.find((g) => g.key === inlayGroupKey)
      || allGroups.find((g) => g.key === inlayGroupKey)
      || null,
    [groups, allGroups, inlayGroupKey],
  );

  const toggleCategoryFilterId = useCallback((id) => {
    setSelectedCategoryIds((prev) => {
      const next = new Set(prev);
      const key = String(id);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const clearCategoryFilter = useCallback(() => {
    setSelectedCategoryIds(new Set());
  }, []);

  const resolveProductLocQty = useCallback((item, whId) => {
    const fakeGroup = {
      items: [item],
      qtyByLocation: item.qty_by_location || {},
      totalFarm: Math.max(0, Math.floor(Number(item.grand_qty ?? item.farm_qty ?? item.quantity) || 0)),
    };
    return farmGroupScopeQty(fakeGroup, whId || '', warehouses, farmLocationId);
  }, [warehouses, farmLocationId]);

  const activeWarehouseRecord = useMemo(
    () => warehouses.find((w) => String(w.id) === String(locationFilterId)),
    [warehouses, locationFilterId],
  );

  const footprintStockVolume = useMemo(() => {
    if (!locationFilterId) return null;
    return sumFarmProductsStockVolumeM3(products, {
      resolveLocQty: (item) => resolveProductLocQty(item, locationFilterId),
      peers: products,
    });
  }, [products, locationFilterId, resolveProductLocQty]);

  const warehouseFootprintSummaries = useMemo(() => {
    return warehouses.filter((wh) => String(wh.id || '').length > 8).map((wh) => {
      const vol = sumFarmProductsStockVolumeM3(products, {
        resolveLocQty: (item) => resolveProductLocQty(item, wh.id),
        peers: products,
      });
      const capacityM3 = readWarehouseFootprintCapacityM3(wh);
      return {
        wh,
        stockM3: vol.stockM3,
        capacityM3,
        linesMissingDims: vol.linesMissingDims,
        utilization: warehouseUtilizationPercent(vol.stockM3, capacityM3),
      };
    });
  }, [warehouses, products, resolveProductLocQty]);

  const allWarehousesFootprintTotals = useMemo(() => {
    let stockM3 = 0;
    let capacitySum = 0;
    let hasCapacity = false;
    let linesMissingDims = 0;
    warehouseFootprintSummaries.forEach((row) => {
      stockM3 += Number(row.stockM3) || 0;
      linesMissingDims += Number(row.linesMissingDims) || 0;
      if (row.capacityM3 != null && Number.isFinite(Number(row.capacityM3))) {
        capacitySum += Number(row.capacityM3);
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
  }, [warehouseFootprintSummaries]);

  const handleWarehouseFootprintSaved = useCallback(() => {}, []);

  const listHeader = useMemo(() => {
    if (loading && products.length === 0) return null;
    if (allWarehousesTab) {
      return (
        <FarmWarehouseFootprintPanel
          title="All warehouses"
          hideDimensions
          stockM3={allWarehousesFootprintTotals.stockM3}
          capacityM3={allWarehousesFootprintTotals.capacityM3}
          linesMissingDims={allWarehousesFootprintTotals.linesMissingDims}
        />
      );
    }
    if (locationFilterId && activeWarehouseRecord?.id) {
      return (
        <FarmWarehouseFootprintPanel
          warehouse={activeWarehouseRecord}
          stockM3={footprintStockVolume?.stockM3 ?? 0}
          linesMissingDims={footprintStockVolume?.linesMissingDims ?? 0}
          onSaved={handleWarehouseFootprintSaved}
        />
      );
    }
    return null;
  }, [
    loading,
    products.length,
    allWarehousesTab,
    warehouseFootprintSummaries,
    allWarehousesFootprintTotals,
    locationFilterId,
    activeWarehouseRecord,
    footprintStockVolume,
    handleWarehouseFootprintSaved,
  ]);

  const openPhotoPreview = useCallback((uri, title) => {
    const src = String(uri || '').trim();
    if (!src) return;
    setPhotoPreview({ uri: src, title: String(title || '').trim() });
  }, []);

  const openInlay = useCallback((group) => {
    if (busyId || !group?.items?.length) return;
    const cats = {};
    (group.items || []).forEach((item) => {
      const id = String(item.assembly_id || item.id || '');
      if (id) cats[id] = readFarmCatalogNumber(item);
    });
    setCatalogDraftById(cats);
    setInlayGroupKey(group.key);
  }, [busyId]);

  const closeInlay = useCallback(() => {
    if (busyId) return;
    setInlayGroupKey('');
  }, [busyId]);

  const openNewFarmProduct = useCallback(() => {
    if (!canIncreaseStock) return;
    navigation.navigate('ProductForm', {
      prefill: {},
      existing: false,
      createPortal: 'warehouse-farm-1',
      warehouseLocationId: farmLocationId || undefined,
      warehouseLocationName: 'Warehouses',
    });
  }, [canIncreaseStock, farmLocationId, navigation]);

  const handleSaveFarmDeliveryRoutes = async (item) => {
    if (!canIncreaseStock || busyId) return;
    const aid = String(item?.assembly_id || item?.id || '').trim();
    if (!aid) return;
    const next = normalizeFarmDeliveryRoutes(
      routeDraftById[aid] ?? readFarmDeliveryRoutes(item),
    );
    setBusyId(`routes-${aid}`);
    try {
      const res = await warehouseMobileRequest('catalog-farm-set-delivery-routes', {
        assembly_id: aid,
        farm_delivery_routes: next,
      });
      const saved = normalizeFarmDeliveryRoutes(res?.farm_delivery_routes || next);
      setProducts((prev) => prev.map((row) => (
        String(row.assembly_id || row.id) === aid
          ? { ...row, farm_delivery_routes: saved }
          : row
      )));
      setRouteDraftById((prev) => {
        const copy = { ...prev };
        delete copy[aid];
        return copy;
      });
    } catch (e) {
      Alert.alert('Delivery routes', e?.message || 'Could not save routes.');
    } finally {
      setBusyId('');
    }
  };

  const handleSaveFarmCatalogNumber = async (item) => {
    if (!canIncreaseStock || busyId) return;
    const aid = String(item?.assembly_id || item?.id || '').trim();
    if (!aid) return;
    const next = String(catalogDraftById[aid] ?? '').trim().toUpperCase();
    setBusyId(`cat-${aid}`);
    setError('');
    try {
      const res = await warehouseMobileRequest('catalog-farm-set-catalog-number', {
        assembly_id: aid,
        catalog_number: next,
      });
      setProducts((prev) => prev.map((row) => (
        String(row.assembly_id || row.id) === aid
          ? { ...row, catalog_number: res?.catalog_number || next }
          : row
      )));
    } catch (e) {
      Alert.alert('Catalog number', e?.message || 'Could not save catalog number.');
    } finally {
      setBusyId('');
    }
  };

  const openFarmLabelPrint = useCallback((group, product) => {
    const host = product || group?.items?.[0] || {};
    const qtyFor = (it) => Math.max(
      0,
      Math.floor(Number(it?.farm_qty ?? it?.quantity ?? it?.grand_qty) || 0),
    );
    const qty = Math.max(
      1,
      Math.floor(Number(group?.totalFarm ?? host.grand_qty ?? host.farm_qty ?? host.quantity) || 1),
    );
    setLabelPrintItem(withLabelPrintDimensionOptions({
      name: group?.displayName || host.name,
      sku: host.family_sku || host.sku,
      defaultCopies: qty,
      catalogNumber: readFarmCatalogNumber(host),
      dimLength: host.dim_length,
      dimWidth: host.dim_width,
      dimHeight: host.dim_height,
    }, group?.items, qtyFor));
  }, []);

  const renderGroupCardFor = useCallback((locId) => ({ item: group }) => (
    <FarmGroupListRow
      group={group}
      busyId={busyId}
      onOpen={openInlay}
      warehouses={warehouses}
      canIncreaseStock={canIncreaseStock}
      canPrintLabel={canPrintLabel}
      onPrintLabel={openFarmLabelPrint}
      onPreviewImage={openPhotoPreview}
      farmLocationId={farmLocationId}
      locationFilterId={locId}
    />
  ), [busyId, canIncreaseStock, canPrintLabel, farmLocationId, openFarmLabelPrint, openInlay, openPhotoPreview, warehouses]);

  const hasSearch = Boolean(String(search || '').trim());
  const hasFilters = hasSearch || Boolean(locationFilterId) || categoryFilterActive || materialRollsView;

  const mCategoryOptions = useMemo(() => {
    const ids = new Set(materialRollCategoryIds.map((id) => String(id)));
    if (!ids.size) return [];
    const names = new Map();
    products.forEach((item) => {
      const id = String(item?.category_id || '');
      if (!ids.has(id)) return;
      if (!names.has(id)) names.set(id, productCategoryName(item));
    });
    return [...ids].map((id) => ({
      id,
      name: names.get(id) || 'Category',
    }));
  }, [materialRollCategoryIds, products]);

  return (
    <View style={styles.root}>
      <View style={styles.topToolbar}>
        <View style={styles.searchRow}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search warehouse product or SKU…"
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
          <Pressable
            style={[styles.qtyZeroBtn, materialRollsView && styles.filterBtnActive]}
            onPress={() => {
              setMaterialRollsView((prev) => {
                const next = !prev;
                if (!next) setMCategoryFilter('');
                return next;
              });
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: materialRollsView }}
            accessibilityLabel="Material Rolls"
          >
            <Text style={[styles.qtyZeroBtnText, materialRollsView && styles.qtyZeroBtnTextActive]}>
              M
            </Text>
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.locationChipRow}
        >
          <Pressable
            style={[styles.locationChip, !locationFilterId && styles.locationChipActive]}
            onPress={() => setLocationFilterId('')}
            accessibilityRole="button"
            accessibilityState={{ selected: !locationFilterId }}
            accessibilityLabel="All warehouse locations"
          >
            <Text style={[styles.locationChipText, !locationFilterId && styles.locationChipTextActive]}>
              All
            </Text>
          </Pressable>
          {(warehouses.length
            ? warehouses
            : [{ id: farmLocationId || 'farm', label: 'Farm' }]
          ).map((wh) => {
            const selected = String(locationFilterId) === String(wh.id);
            return (
              <Pressable
                key={wh.id}
                style={[styles.locationChip, selected && styles.locationChipActive]}
                onPress={() => {
                  const next = selected ? '' : String(wh.id);
                  setLocationFilterId(next);
                  if (next) setQtyZeroFilter(false);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={`Filter by ${wh.label}`}
              >
                <Text style={[styles.locationChipText, selected && styles.locationChipTextActive]}>
                  {wh.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
        {materialRollsView ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.locationChipRow}
          >
            <Pressable
              style={[styles.locationChip, !mCategoryFilter && styles.locationChipActive]}
              onPress={() => setMCategoryFilter('')}
            >
              <Text style={[styles.locationChipText, !mCategoryFilter && styles.locationChipTextActive]}>
                All rolls
              </Text>
            </Pressable>
            {mCategoryOptions.map((cat) => {
              const selected = mCategoryFilter === cat.id;
              return (
                <Pressable
                  key={cat.id}
                  style={[styles.locationChip, selected && styles.locationChipActive]}
                  onPress={() => setMCategoryFilter(selected ? '' : cat.id)}
                >
                  <Text style={[styles.locationChipText, selected && styles.locationChipTextActive]}>
                    {cat.name}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      {loading && products.length === 0 ? (
        <ActivityIndicator color={theme.primary} style={{ marginVertical: 16 }} />
      ) : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      <View style={styles.list}>
        {farmTabIds.map((locId) => {
          const paneGroups = groupsByTab[locId] || [];
          const summary = warehouseFootprintSummaries.find((row) => String(row.wh.id) === String(locId));
          const paneHeader = !locId
            ? (
              <FarmWarehouseFootprintPanel
                title="All warehouses"
                hideDimensions
                stockM3={allWarehousesFootprintTotals.stockM3}
                capacityM3={allWarehousesFootprintTotals.capacityM3}
                linesMissingDims={allWarehousesFootprintTotals.linesMissingDims}
              />
            )
            : (summary ? (
              <FarmWarehouseFootprintPanel
                warehouse={summary.wh}
                stockM3={summary.stockM3}
                linesMissingDims={summary.linesMissingDims}
                onSaved={handleWarehouseFootprintSaved}
              />
            ) : null);
          return (
            <CatalogKeepAlivePane
              key={locId || 'all'}
              mounted={mountedFarmTabs.has(locId)}
              active={String(locationFilterId) === String(locId)}
            >
              <FlatList
                style={styles.list}
                data={paneGroups}
                keyExtractor={(group) => group.key}
                ListHeaderComponent={paneHeader}
                refreshing={refreshing}
                onRefresh={() => loadProducts({ fromPull: true })}
                numColumns={2}
                columnWrapperStyle={styles.gridRow}
                contentContainerStyle={paneGroups.length === 0 ? styles.listEmpty : styles.gridContent}
                renderItem={renderGroupCardFor(locId)}
                keyboardShouldPersistTaps="handled"
                ListEmptyComponent={
                  !loading && !error ? (
                    <Text style={styles.emptyText}>
                      {materialRollsView
                        ? (materialRollCategoryIds.length
                          ? 'No Material Rolls in this warehouse.'
                          : 'No M categories yet. Set them on the web portal: Presets → M.')
                        : (hasFilters
                          ? 'No warehouse products match this search or filter.'
                          : 'No warehouse products yet. Tap + to add one like Floor 1 (photo, Random SKU). SKU may match Floor 1 or Floor 2.')}
                    </Text>
                  ) : null
                }
                {...CATALOG_LIST_PERF}
              />
            </CatalogKeepAlivePane>
          );
        })}
      </View>

      {/* Variant / Stock Inlay Modal */}
      <Modal visible={Boolean(inlayGroup)} transparent animationType="fade" onRequestClose={closeInlay}>
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeInlay} accessibilityLabel="Close product" />
          <View style={styles.inlayCard}>
            <Text style={styles.modalTitle}>{inlayGroup?.displayName || 'Warehouse product'}</Text>
            <Text style={styles.modalSub}>
              Qty is per warehouse (Farm, PEP, Lubambe, Factory, Exterior Room). Total is the sum of the same SKU.
            </Text>
            <ScrollView
              style={styles.inlayScroll}
              contentContainerStyle={styles.inlayScrollContent}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
              showsVerticalScrollIndicator
            >
              {(inlayGroup?.items || []).map((item) => {
                const id = String(item.assembly_id || item.id);
                const rowImage = productCardImageUrl(item);
                const grand = Math.max(0, Math.floor(Number(item.grand_qty ?? item.quantity) || 0));
                const rooms = warehouses.length
                  ? warehouses
                  : [{ id: farmLocationId || 'farm', label: 'Farm' }];
                return (
                  <View key={id} style={styles.inlayRow}>
                    <View style={styles.inlayRowTop}>
                      <Pressable
                        onPress={() => openPhotoPreview(rowImage, readVariantName(item) || item.raw_name || item.name)}
                        accessibilityRole="imagebutton"
                        accessibilityLabel={`Enlarge photo for ${item.raw_name || item.name || 'product'}`}
                      >
                        <CatalogUniformThumb uri={rowImage} style={styles.inlayThumb} />
                      </Pressable>
                      <View style={styles.inlayInfo}>
                        <Text style={styles.inlayProductName} numberOfLines={2}>
                          {item.raw_name || item.name || '—'}
                        </Text>
                        {formatCountryOfOriginDisplay(readCountryOfOrigin(item)) ? (
                          <Text style={styles.inlaySku}>{formatCountryOfOriginDisplay(readCountryOfOrigin(item))}</Text>
                        ) : null}
                        {item.family_sku ? (
                          <Text style={styles.inlaySku}>{item.family_sku}</Text>
                        ) : null}
                        {readPalletLocationNumber(item) ? (
                          <Text style={styles.inlaySku}>{`Pallet ${readPalletLocationNumber(item)}`}</Text>
                        ) : null}
                        {(
                          <View style={styles.catalogEditRow}>
                            <TextInput
                              style={styles.catalogInput}
                              value={catalogDraftById[id] !== undefined ? String(catalogDraftById[id]) : readFarmCatalogNumber(item)}
                              editable={canIncreaseStock && busyId !== `cat-${id}`}
                              autoCapitalize="characters"
                              placeholder="Cat. #"
                              placeholderTextColor={theme.textMuted}
                              onChangeText={(txt) => setCatalogDraftById((prev) => ({ ...prev, [id]: txt }))}
                              accessibilityLabel="Farm catalog number"
                            />
                            {canIncreaseStock ? (
                              <Pressable
                                style={styles.catalogSave}
                                disabled={Boolean(busyId)}
                                onPress={() => handleSaveFarmCatalogNumber(item)}
                              >
                                <Text style={styles.catalogSaveText}>
                                  {busyId === `cat-${id}` ? '…' : 'Save #'}
                                </Text>
                              </Pressable>
                            ) : null}
                          </View>
                        )}
                        <Text style={styles.routeHint}>
                          {productGridDimensionLabel(formatAssemblyDimensions(item))}
                        </Text>
                        <Text style={styles.routeHint}>
                          {productGridVolumeLabel(
                            formatAssemblyVolumeLine(item, warehouseDimensionVolumeQty(item, grand)),
                          )}
                        </Text>
                        <Text style={styles.routeHint}>Delivery routes</Text>
                        <View style={styles.routeRow}>
                          {FARM_DELIVERY_ROUTE_KEYS.map((key) => {
                            const current = normalizeFarmDeliveryRoutes(
                              routeDraftById[id] ?? readFarmDeliveryRoutes(item),
                            );
                            const on = current.includes(key);
                            return (
                              <Pressable
                                key={key}
                                style={[styles.routeChip, on && styles.routeChipOn]}
                                disabled={!canIncreaseStock}
                                onPress={() => {
                                  const set = new Set(current);
                                  if (set.has(key)) set.delete(key);
                                  else set.add(key);
                                  setRouteDraftById((prev) => ({
                                    ...prev,
                                    [id]: FARM_DELIVERY_ROUTE_KEYS.filter((k) => set.has(k)),
                                  }));
                                }}
                              >
                                <Text style={[styles.routeChipText, on && styles.routeChipTextOn]}>
                                  {FARM_DELIVERY_ROUTE_LABELS[key]}
                                </Text>
                              </Pressable>
                            );
                          })}
                          {canIncreaseStock ? (
                            <Pressable
                              style={styles.catalogSave}
                              disabled={Boolean(busyId)}
                              onPress={() => handleSaveFarmDeliveryRoutes(item)}
                            >
                              <Text style={styles.catalogSaveText}>
                                {busyId === `routes-${id}` ? '…' : 'Save'}
                              </Text>
                            </Pressable>
                          ) : null}
                        </View>
                      </View>
                      <Text style={styles.inlayQtyRight}>Total: {grand}</Text>
                    </View>
                    <View style={styles.roomGrid}>
                      {rooms.map((wh) => {
                        const qty = qtyForWarehouseSlot(item, wh, farmLocationId);
                        return (
                          <View key={wh.id} style={styles.roomCell}>
                            <View style={styles.roomHead}>
                              <Text style={styles.roomName}>{wh.label}</Text>
                              <Text style={[styles.roomQty, qtyLineStyle(qty)]} numberOfLines={4}>
                                {farmSlotStockText(item, qty)}
                              </Text>
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                );
              })}
            </ScrollView>
            <View style={styles.modalFooterBtns}>
              <Pressable
                style={[styles.closeBtn, { flex: 1 }]}
                onPress={closeInlay}
                disabled={Boolean(busyId)}
              >
                <Text style={styles.closeBtnText}>Close</Text>
              </Pressable>
            </View>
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
              <Text style={styles.categoryPickerTitle}>Categories in Warehouses</Text>
              {categoryFilterActive ? (
                <Pressable
                  onPress={clearCategoryFilter}
                  accessibilityRole="button"
                  accessibilityLabel="Clear category filter"
                >
                  <Text style={styles.categoryPickerClear}>Clear</Text>
                </Pressable>
              ) : null}
            </View>
            <Text style={styles.categoryPickerHint}>
              Only categories used by Farm, PEP, Lubambe, Factory, and Exterior Room products. Leave none selected to show all.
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
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked }}
                      accessibilityLabel={`${opt.name}, ${opt.count} product${opt.count === 1 ? '' : 's'}`}
                    >
                      <MaterialCommunityIcons
                        name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
                        size={22}
                        color={checked ? '#38bdf8' : '#64748b'}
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
              accessibilityRole="button"
              accessibilityLabel="Done filtering categories"
            >
              <Text style={styles.categoryPickerDoneText}>Done</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      <CatalogProductPhotoZoomModal
        visible={Boolean(photoPreview?.uri)}
        uri={photoPreview?.uri}
        title={photoPreview?.title}
        onClose={() => setPhotoPreview(null)}
      />
      <CatalogLabelPrintModal
        visible={Boolean(labelPrintItem)}
        item={labelPrintItem}
        onClose={() => setLabelPrintItem(null)}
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
  plusFab: {
    width: 48,
    height: 48,
    borderRadius: theme.radiusSm,
    backgroundColor: theme.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusFabText: {
    color: '#0f172a',
    fontSize: 28,
    fontWeight: '300',
    lineHeight: 30,
  },
  plusCreateBtnPressed: {
    opacity: 0.85,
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
  locationChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 2,
  },
  locationChip: {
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
    lineHeight: 18,
  },
  categoryPickerEmpty: {
    color: theme.textMuted,
    fontSize: 14,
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
    marginTop: 10,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  categoryPickerDoneText: { color: '#f8fafc', fontWeight: '700', fontSize: 15 },
  errorText: {
    color: theme.danger,
    marginBottom: 10,
    fontWeight: '600',
  },
  list: { flex: 1 },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  gridContent: { paddingHorizontal: 10, paddingBottom: 24 },
  gridRow: productGridCatalogRowStyle,
  emptyText: {
    color: theme.textMuted,
    textAlign: 'center',
    marginTop: 24,
    fontSize: 15,
  },
  tile: {
    width: '100%',
    aspectRatio: 1,
    minHeight: CARD_MIN_SIZE,
    marginBottom: CARD_GAP,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.card,
    overflow: 'hidden',
  },
  tileImage: {
    ...StyleSheet.absoluteFillObject,
    width: '100%',
    height: '100%',
  },
  tileImagePlaceholder: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: theme.surface,
  },
  tileNoImageCenter: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 56,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  tileOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  tilePressed: { opacity: 0.92, borderColor: theme.primary },
  tileBusy: { opacity: 0.65 },
  tileNameBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: 14,
    paddingHorizontal: 52,
    zIndex: 1,
    alignItems: 'center',
  },
  tileName: {
    fontSize: 22,
    fontWeight: '700',
    color: theme.text,
    lineHeight: 26,
    textAlign: 'center',
  },
  tileStockSub: {
    marginTop: 4,
    fontSize: 14,
    fontWeight: '700',
    color: '#e2e8f0',
  },
  inlayBtn: {
    position: 'absolute',
    top: 12,
    right: 12,
    zIndex: 2,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.primary,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 44,
  },
  inlayBtnText: {
    color: '#fff',
    fontSize: 18,
    fontWeight: '800',
  },
  tileSpinner: {
    position: 'absolute',
    bottom: 12,
    alignSelf: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    justifyContent: 'center',
    padding: 12,
  },
  inlayCard: {
    backgroundColor: theme.surfaceElevated,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 12,
    maxHeight: '88%',
    zIndex: 1,
  },
  modalTitle: { fontSize: 20, fontWeight: '700', marginBottom: 6, color: theme.text },
  modalSub: { fontSize: 13, color: theme.textMuted, marginBottom: 12 },
  inlayScroll: { maxHeight: 520 },
  inlayScrollContent: { paddingBottom: 8, flexGrow: 1 },
  inlayRow: {
    paddingVertical: 8,
    paddingHorizontal: 0,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
    gap: 10,
  },
  inlayRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  inlayInfo: {
    flex: 1,
    minWidth: 0,
  },
  inlayProductName: {
    fontSize: 16,
    fontWeight: '600',
    color: theme.text,
  },
  inlaySku: {
    fontSize: 12,
    color: theme.textMuted,
    marginTop: 2,
  },
  catalogEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  catalogInput: {
    flex: 1,
    minWidth: 72,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 8,
    color: theme.text,
    fontWeight: '800',
    paddingVertical: 6,
    paddingHorizontal: 8,
    fontSize: 13,
  },
  catalogSave: {
    backgroundColor: theme.primary,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  catalogSaveText: { color: '#0f172a', fontWeight: '800', fontSize: 12 },
  routeHint: { color: theme.textMuted, fontSize: 12, fontWeight: '700', marginTop: 8 },
  routeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, alignItems: 'center', marginTop: 6 },
  routeChip: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 999,
    paddingVertical: 6,
    paddingHorizontal: 10,
    backgroundColor: theme.surface,
  },
  routeChipOn: { backgroundColor: theme.primary, borderColor: theme.primary },
  routeChipText: { color: theme.textMuted, fontWeight: '800', fontSize: 12 },
  routeChipTextOn: { color: '#0f172a' },
  inlayThumbCol: {
    alignItems: 'center',
    gap: 4,
  },
  inlayRemovePhotoBtn: {
    padding: 2,
  },
  inlayThumbBtn: {
    borderRadius: 8,
  },
  inlayThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: theme.surface,
  },
  inlayThumbPlaceholder: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: theme.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inlayQtyRight: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.primary,
  },
  roomGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  roomCell: {
    flexBasis: '47%',
    flexGrow: 1,
    maxWidth: '48.5%',
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    padding: 8,
  },
  roomHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
    gap: 6,
  },
  roomName: { color: theme.text, fontWeight: '700', fontSize: 13, flex: 1, flexShrink: 1 },
  roomQty: { fontWeight: '800', fontSize: 14 },
  stockActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  qtyInput: {
    width: 52,
    flexGrow: 0,
    flexShrink: 0,
    minWidth: 52,
    maxWidth: 52,
    height: 36,
    backgroundColor: theme.bg,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 8,
    color: theme.text,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  stepBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnMinus: {
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
  },
  stepBtnMinusText: {
    color: theme.text,
    fontSize: 22,
    fontWeight: '800',
    lineHeight: 24,
  },
  stepBtnPlus: {
    backgroundColor: theme.primary,
  },
  stepBtnPlusText: {
    color: '#0f172a',
    fontSize: 22,
    fontWeight: '800',
    lineHeight: 24,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  closeBtn: {
    marginTop: 14,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  closeBtnText: {
    color: theme.text,
    fontSize: 16,
    fontWeight: '700',
  },
  fieldLabel: {
    color: theme.textSecondary,
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 6,
    marginTop: 8,
  },
  formInput: {
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 8,
    color: theme.text,
    fontSize: 15,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  photoPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 12,
  },
  photoPickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.primary,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  photoPickBtnText: {
    color: theme.primary,
    fontWeight: '700',
    fontSize: 14,
  },
  photoPreviewThumb: {
    width: 48,
    height: 48,
    borderRadius: 8,
    backgroundColor: theme.surface,
  },
  presetList: {
    gap: 6,
    marginTop: 4,
  },
  presetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
  },
  presetRowSelected: {
    borderColor: theme.primary,
  },
  presetCheckArea: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  presetRowLabel: {
    color: theme.text,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  presetQtyInput: {
    width: 68,
    backgroundColor: theme.bg,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 6,
    color: theme.text,
    fontSize: 14,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 5,
    paddingHorizontal: 8,
  },
  modalFooterBtns: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
  },
  primarySaveBtn: {
    backgroundColor: theme.primary,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primarySaveBtnText: {
    color: '#0f172a',
    fontSize: 16,
    fontWeight: '800',
  },
});
