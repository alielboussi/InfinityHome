import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useFocusEffect } from '@react-navigation/native';
import { useSharedMobileAccessGrant, useSharedMobileAccessUserEmail } from '../shared/MobileAccessGrantContext';
import {
  isCatalogPageLabelPrintAllowed,
  isWarehouseCatalogPhotoImportAllowed,
  isWarehouseProductStockQtyEditAllowed,
} from '../shared/mobileAccessManifest';
import {
  formatWarehouseSetDimensionsLabel,
  formatWarehouseSetTotalVolumeAmount,
} from '../shared/warehouseSetAssemblySpecs';
import CatalogLabelPrintModal, { CatalogLabelPrintIconButton } from '../shared/CatalogLabelPrintModal';
import { CatalogProductPhotoIconButton } from '../shared/CatalogProductPhotoCapture';
import CatalogProductPhotoZoomModal from '../shared/CatalogProductPhotoZoomModal';
import { attachCatalogProductPhoto } from '../shared/catalogPhotoApi';
import { pickCatalogProductPhotoFromLibrary } from '../lib/pickCatalogProductPhoto';
import { prepareCatalogPhotoForUpload } from '../shared/prepareCatalogPhotoUpload';
import { isMattressCatalogProductName } from '../vendor/repoSrc/utils/isMattressCatalogProductName.js';
import { floor1CatalogImageUri, floor2WipCatalogImageUri } from '../shared/floor1CatalogImageUri';
import CatalogUniformThumb from '../shared/CatalogUniformThumb';
import { buildPacketsByAssembly } from '../shared/warehousePacketGrouping';
import { useWarehouseCatalog } from '../shared/WarehouseCatalogContext';
import { catalogStockMaps } from '../shared/warehouseCatalogStockMaps';
import {
  expandWarehouseSkuMatchKeys,
  normalizeWarehousePacketScan,
  normalizeWarehouseProductSku,
  normalizeWarehouseWedgeScanInput,
} from '../shared/warehouseScanResolver';
import { wedgeAwareTextChange } from '../shared/useKeepSoftKeyboardOnScanSubmit';
import {
  analyzeAssemblyPacketBom,
  assemblyDerivesWarehouseStockFromPackets,
  isCompleteCatalogProduct,
  isIncompletePacketBomProduct,
  isSetAssembly,
} from '../shared/warehouseCatalogProductCompleteness';
import {
  assemblyUnitsPerCarton,
  formatWarehouseBoxAndUnitStock,
  formatWarehouseLocationBoxQty,
} from '../shared/warehouseUnitsPerCarton';
import { theme } from '../shared/theme';
import {
  buildWarehouseCategoryIndex,
  resolveWarehouseCategoryName,
} from '../shared/warehouseCategoryLookup';
import {
  buildWarehouseCatalogColorsByAssembly,
  warehouseCatalogLabelColorForPrint,
} from '../shared/warehouseCatalogLabelColor';
import WarehouseCatalogColorChips from '../shared/WarehouseCatalogColorChips';
import {
  assemblyHasDimensions,
  formatAssemblyDimensions,
  formatAssemblyVolumeAmount,
  formatAssemblyVolumeLine,
  warehouseDimensionVolumeQty,
} from '../shared/warehouseAssemblySpecs';
import ProductGridSpecLines from '../shared/ProductGridSpecLines';
import {
  collapseWarehouseAssembliesBySku,
  dimensionQtyLinesForVariants,
  sumVariantQty,
  withLabelPrintDimensionOptions,
} from '../shared/warehouseSkuDimensionVariants';
import {
  catalogGroupMatchesSearch,
  collapseWarehouseCatalogGroups,
  filterCatalogGroupsByQty,
  readParentProductName,
  readVariantName,
  resolveLiveInlayGroup,
  showViewVariantsControl,
} from '../shared/warehouseProductGroups';
import { formatCountryOfOriginDisplay, readCountryOfOrigin } from '../shared/countryOfOrigin';
import { firstLinkedPacketWithDims } from '../shared/warehousePacketDimensions';
import FarmWarehouseFootprintPanel from '../shared/components/FarmWarehouseFootprintPanel';
import { warehouseMobileRequest } from '../shared/warehouseMobileApi';
import {
  readWarehouseFootprintCapacityM3,
  sumFarmProductsStockVolumeM3,
} from '../shared/farmWarehouseFootprint';
import {
  mergeOccupancyVolume,
  sumFloor1OccupancyExtrasM3,
} from '../shared/warehouseFloor1OccupancyVolume';
import { readFarmCatalogNumber } from '../shared/farmBoardCatalogNumber';
import {
  buildWarehouseCatalogSetEntries,
  collectFactorySetComponentAssemblyIds,
  expandKeyProduct,
  expandKeySet,
  expandKeySetPackets,
} from '../shared/warehouseCatalogSetList';
import { isWarehouseFloorProductListed } from '../shared/warehouseFloorListFilter';
import { farmProductHasFloor1Route } from '../shared/farmDeliveryRoutes';
import { buildWarehouseFloorLeftoverByScope } from '../shared/warehouseFloorLeftoverMaps';
import { CATALOG_LIST_PERF } from '../shared/catalogListPerf';
import { CatalogKeepAlivePane, useCatalogKeepAliveIds } from '../shared/CatalogKeepAlivePane';

import {
  productGridCatalogCardStyle,
  productGridCatalogRowStyle,
} from '../shared/catalogGridCardHeight';

const UNCATEGORIZED_CATEGORY_KEY = '__none__';

function assemblyCategoryKey(assembly, categoryIndex) {
  const raw = assembly?.category_id;
  if (raw == null || raw === '') return UNCATEGORIZED_CATEGORY_KEY;
  const key = String(raw).trim();
  if (!key) return UNCATEGORIZED_CATEGORY_KEY;
  const resolved = resolveWarehouseCategoryName(key, categoryIndex);
  if (!resolved) return UNCATEGORIZED_CATEGORY_KEY;
  return key;
}

function ProductThumbnail({ assembly, imageUri }) {
  const uri = imageUri || floor1CatalogImageUri(assembly);
  return <CatalogUniformThumb uri={uri} />;
}

function CardSpecLines({
  assembly,
  stockQty,
  dimHost,
  dimLines,
  setRecipeLines,
  resolveSetComponent,
  volumePeers,
  title,
  sku,
}) {
  const setDerived = Boolean(setRecipeLines?.length && typeof resolveSetComponent === 'function');
  const spec = dimHost || assembly;
  const dims = setDerived
    ? (formatWarehouseSetDimensionsLabel(setRecipeLines, resolveSetComponent) || '')
    : (assemblyHasDimensions(spec) ? formatAssemblyDimensions(spec) : '');
  const vol = setDerived
    ? (() => {
      const amount = formatWarehouseSetTotalVolumeAmount(
        setRecipeLines,
        resolveSetComponent,
        stockQty,
        volumePeers,
      );
      return amount != null ? String(amount) : '';
    })()
    : (dims
      ? formatAssemblyVolumeAmount(spec, warehouseDimensionVolumeQty(spec, stockQty))
      : '');
  const catNo = String(readFarmCatalogNumber(assembly) || '').trim();
  return (
    <ProductGridSpecLines
      title={title}
      sku={sku}
      dimText={dims}
      dimLines={dimLines}
      volText={vol}
      extra={(
        <>
          {catNo ? <Text style={styles.cardCatNo} numberOfLines={1}>{`Cat. # ${catNo}`}</Text> : null}
          {sku && formatCountryOfOriginDisplay(readCountryOfOrigin(assembly)) ? (
            <Text style={styles.cardCatNo} numberOfLines={1}>
              {formatCountryOfOriginDisplay(readCountryOfOrigin(assembly))}
            </Text>
          ) : null}
        </>
      )}
    />
  );
}

export default function WarehouseProductsScreen({ navigation, route }) {
  const catalogMode = route?.name === 'WarehouseIncompleteProducts'
    || route?.params?.catalogMode === 'incomplete'
    ? 'incomplete'
    : 'complete';
  const {
    catalog,
    initialLoading,
    refreshing,
    error: catalogError,
    ensureFresh,
    refresh,
  } = useWarehouseCatalog();
  const grant = useSharedMobileAccessGrant();
  const userEmail = useSharedMobileAccessUserEmail();
  const canPrintLabel = isCatalogPageLabelPrintAllowed(grant, 'warehouse_products', userEmail);
  const canImportPhoto = isWarehouseCatalogPhotoImportAllowed(grant, userEmail);
  const canEditSetRecipe = isWarehouseProductStockQtyEditAllowed(grant);
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const searchRef = useRef(null);
  /** '' = all floors. floor1 | floor2 = list only that floor's on-hand (shared SKU). */
  const [floorFilter, setFloorFilter] = useState(() => {
    if (route?.name === 'WarehouseFloor2') return 'floor2';
    const p = String(route?.params?.floorFilter || '').toLowerCase();
    if (p === 'floor1' || p === 'floor2') return p;
    return '';
  });
  const [qtyZeroFilter, setQtyZeroFilter] = useState(false);
  const allFloorsTab = catalogMode === 'complete' && !floorFilter;
  const qtyZeroActive = qtyZeroFilter;
  const [categoryFilterOpen, setCategoryFilterOpen] = useState(false);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState(() => new Set());
  const [photoPreview, setPhotoPreview] = useState(null);
  const [labelPrintItem, setLabelPrintItem] = useState(null);
  const [photoBusyAssemblyId, setPhotoBusyAssemblyId] = useState('');
  const [expanded, setExpanded] = useState(() => new Set());
  const [setRecipeDraft, setSetRecipeDraft] = useState({});
  const [setRecipeSavingId, setSetRecipeSavingId] = useState('');
  const [inlayAssembly, setInlayAssembly] = useState(null);
  const [hassanInboundLines, setHassanInboundLines] = useState([]);

  useFocusEffect(
    useCallback(() => {
      ensureFresh({ fullPackets: false });
      if (catalogMode !== 'complete') return undefined;
      let cancelled = false;
      warehouseMobileRequest('orders-kitwe-hassan-inbound', {})
        .then((res) => {
          if (!cancelled) setHassanInboundLines(Array.isArray(res?.lines) ? res.lines : []);
        })
        .catch(() => {
          if (!cancelled) setHassanInboundLines([]);
        });
      return () => {
        cancelled = true;
      };
    }, [catalogMode, ensureFresh]),
  );

  const packetsByAssembly = useMemo(
    () => buildPacketsByAssembly(catalog?.assemblyPackets, catalog?.packets),
    [catalog],
  );

  const categoryIndex = useMemo(
    () => buildWarehouseCategoryIndex(catalog?.categories),
    [catalog?.categories],
  );

  const categoryName = useMemo(() => {
    return (id, assembly) => {
      const fromAssembly = String(assembly?.category_name || '').trim();
      if (fromAssembly) return fromAssembly;
      return resolveWarehouseCategoryName(id, categoryIndex);
    };
  }, [categoryIndex]);

  const { assemblyWarehouseQty, assemblyFloor2Qty, packetWarehouseQty } = useMemo(
    () => catalogStockMaps(catalog),
    [catalog],
  );

  const colorsByAssembly = useMemo(
    () => buildWarehouseCatalogColorsByAssembly(catalog),
    [catalog],
  );

  const assemblyColorList = useCallback(
    (assembly) => colorsByAssembly.get(String(assembly?.id || '')) || [],
    [colorsByAssembly],
  );

  const setComponentIds = useMemo(
    () => collectFactorySetComponentAssemblyIds(
      catalog?.setItems,
      catalog?.warehouseLocationId,
    ),
    [catalog?.setItems, catalog?.warehouseLocationId],
  );

  const leftoverByScope = useMemo(() => buildWarehouseFloorLeftoverByScope({
    floor1QtyMap: assemblyWarehouseQty,
    floor2QtyMap: assemblyFloor2Qty,
    setItems: catalog?.setItems || [],
    assemblies: catalog?.assemblies || [],
    recipeLocationId: catalog?.warehouseLocationId,
  }), [
    catalog?.assemblies,
    catalog?.setItems,
    catalog?.warehouseLocationId,
    assemblyWarehouseQty,
    assemblyFloor2Qty,
  ]);

  const leftoverFloorPair = useCallback((assemblyId) => {
    const id = String(assemblyId);
    return {
      floor1: Math.max(0, Math.floor(Number(leftoverByScope.floor1[id]) || 0)),
      floor2: Math.max(0, Math.floor(Number(leftoverByScope.floor2[id]) || 0)),
    };
  }, [leftoverByScope]);

  const leftoverQtyForFloor = useCallback((assemblyId, paneFloor) => {
    const extra = leftoverFloorPair(assemblyId);
    if (paneFloor === 'floor2') return extra.floor2;
    if (paneFloor === 'floor1') return extra.floor1;
    return extra.floor1 + extra.floor2;
  }, [leftoverFloorPair]);
  const floorTabIds = useMemo(
    () => (catalogMode === 'complete' ? ['', 'floor1', 'floor2'] : ['']),
    [catalogMode],
  );
  const mountedFloorTabs = useCatalogKeepAliveIds(floorFilter, floorTabIds);

  const catalogSetEntries = useMemo(() => {
    if (catalogMode !== 'complete') return [];
    return buildWarehouseCatalogSetEntries(catalog?.setItems, catalog?.assemblies);
  }, [catalog?.assemblies, catalog?.setItems, catalogMode]);

  const productAssemblies = useMemo(
    () => (catalog?.assemblies || []).filter((a) => {
      if (isSetAssembly(a)) return false;
      const pktList = packetsByAssembly.get(String(a.id)) || [];
      if (farmProductHasFloor1Route(a)) return catalogMode === 'complete';
      if (catalogMode === 'incomplete') {
        return isIncompletePacketBomProduct(a, pktList);
      }
      return isCompleteCatalogProduct(a, pktList);
    }),
    [
      catalog?.assemblies,
      catalogMode,
      packetsByAssembly,
      setComponentIds,
      leftoverFloorPair,
      qtyZeroActive,
    ],
  );

  const assembliesForCategoryCounts = useMemo(() => productAssemblies, [productAssemblies]);

  const warehouseCategoryOptions = useMemo(() => {
    const counts = new Map();
    assembliesForCategoryCounts.forEach((a) => {
      const id = String(a.id);
      const floor1 = Number(assemblyWarehouseQty[id] ?? 0);
      const floor2 = Number(assemblyFloor2Qty[id] ?? 0);
      if (!isWarehouseFloorProductListed(floor1, floor2, floorFilter, {
        qtyZero: qtyZeroActive,
        listOnFloor1WhenZero: farmProductHasFloor1Route(a),
      })) return;
      const key = assemblyCategoryKey(a, categoryIndex);
      counts.set(key, (counts.get(key) || 0) + 1);
    });
    const options = [...counts.entries()].map(([id, count]) => {
      const name = id === UNCATEGORIZED_CATEGORY_KEY
        ? 'Uncategorized'
        : (categoryName(id) || 'Uncategorized');
      return { id, name, count };
    });
    options.sort((a, b) => {
      if (a.id === UNCATEGORIZED_CATEGORY_KEY) return 1;
      if (b.id === UNCATEGORIZED_CATEGORY_KEY) return -1;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    return options;
  }, [
    assembliesForCategoryCounts,
    categoryName,
    categoryIndex,
    assemblyWarehouseQty,
    assemblyFloor2Qty,
    setComponentIds,
    leftoverFloorPair,
    floorFilter,
    qtyZeroActive,
  ]);

  const categoryFilterActive = selectedCategoryIds.size > 0;

  useEffect(() => {
    setSelectedCategoryIds(new Set());
  }, [catalogMode]);

  useEffect(() => {
    const valid = new Set(warehouseCategoryOptions.map((o) => o.id));
    setSelectedCategoryIds((prev) => {
      if (!prev.size) return prev;
      const next = new Set([...prev].filter((id) => valid.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [warehouseCategoryOptions]);

  const toggleCategoryFilterId = (id) => {
    setSelectedCategoryIds((prev) => {
      const next = new Set(prev);
      const key = String(id);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const clearCategoryFilter = () => setSelectedCategoryIds(new Set());

  const matchesProductSearch = useCallback((a, qLower, qProductKeys, qPacketKeys) => {
    const pktList = packetsByAssembly.get(String(a.id)) || [];
    const cat = categoryName(a.category_id, a);
    const keysOverlap = (storedSku, queryKeys, normalizer) => {
      const storedKeys = expandWarehouseSkuMatchKeys(normalizer(storedSku));
      for (const k of queryKeys) {
        if (k && storedKeys.has(k)) return true;
      }
      return false;
    };
    if (String(a.name || '').toLowerCase().includes(qLower)) return true;
    if (cat.toLowerCase().includes(qLower)) return true;
    if (String(a.family_sku || '').toLowerCase().includes(qLower)) return true;
    if (keysOverlap(a.family_sku, qProductKeys, normalizeWarehouseProductSku)) return true;
    return pktList.some(
      (p) => String(p.name || '').toLowerCase().includes(qLower)
        || String(p.sku || '').toLowerCase().includes(qLower)
        || keysOverlap(p.sku, qPacketKeys, normalizeWarehousePacketScan),
    );
  }, [packetsByAssembly, categoryName]);

  const matchesSetEntrySearch = useCallback((entry, qLower, qProductKeys, qPacketKeys) => {
    const setAsm = entry.setAssembly;
    if (matchesProductSearch(setAsm, qLower, qProductKeys, qPacketKeys)) return true;
    return entry.components.some((line) => {
      const product = line.component;
      if (!product) return false;
      if (matchesProductSearch(product, qLower, qProductKeys, qPacketKeys)) return true;
      const pktList = packetsByAssembly.get(String(product.id)) || [];
      return pktList.some(
        (p) => String(p.name || '').toLowerCase().includes(qLower)
          || String(p.sku || '').toLowerCase().includes(qLower),
      );
    });
  }, [matchesProductSearch, packetsByAssembly]);

  const buildFiltered = useCallback((paneFloor, paneQtyZero) => {
    const rows = [];
    const applyCategory = (a) => {
      if (selectedCategoryIds.size === 0) return true;
      return selectedCategoryIds.has(assemblyCategoryKey(a, categoryIndex));
    };

    productAssemblies.forEach((a) => {
      if (!applyCategory(a)) return;
      rows.push({ listKind: 'product', id: String(a.id), assembly: a });
    });

    const raw = deferredSearch.trim();
    let base = rows;
    if (catalogMode !== 'complete') {
      if (raw) {
        const qLower = raw.toLowerCase();
        const qProductKeys = expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(raw));
        const qPacketKeys = expandWarehouseSkuMatchKeys(normalizeWarehousePacketScan(raw));
        base = base.filter((row) => matchesProductSearch(row.assembly, qLower, qProductKeys, qPacketKeys));
      }
      return base.sort((a, b) => String(a.assembly.name || '').localeCompare(String(b.assembly.name || ''), undefined, { sensitivity: 'base' }));
    }
    const products = base.map((row) => row.assembly);
    const familyGroups = collapseWarehouseCatalogGroups(products);
    const collapsed = [];
    familyGroups.forEach((g) => {
      if (g.isProductGroup) {
        collapsed.push(g);
        return;
      }
      collapseWarehouseAssembliesBySku(g.allVariants || g.variants).forEach((sg) => {
        collapsed.push({
          ...sg,
          allVariants: sg.variants,
          displayName: sg.assembly?.name || '',
          isProductGroup: false,
        });
      });
    });
    const qtyFor = (assembly) => {
      const id = String(assembly.id);
      const floor1 = Number(assemblyWarehouseQty[id] ?? 0);
      const floor2 = Number(assemblyFloor2Qty[id] ?? 0);
      if (paneFloor === 'floor1') return floor1;
      if (paneFloor === 'floor2') return floor2;
      return floor1 + floor2;
    };
    let groups = collapsed;
    if (raw) {
      groups = groups.filter((g) => catalogGroupMatchesSearch(g, raw));
    }
    groups = filterCatalogGroupsByQty(groups, { qtyFor, qtyZero: paneQtyZero });
    groups.sort((a, b) => String(a.displayName || '').localeCompare(String(b.displayName || ''), undefined, { sensitivity: 'base' }));
    return groups.map((g) => ({
      listKind: 'product',
      id: g.key,
      assembly: g.assembly,
      variants: g.variants,
      group: g,
      displayName: g.displayName,
      displayQty: g.displayQty,
      isProductGroup: Boolean(g.isProductGroup),
    }));
  }, [
    catalogSetEntries,
    productAssemblies,
    deferredSearch,
    categoryIndex,
    selectedCategoryIds,
    matchesProductSearch,
    matchesSetEntrySearch,
    assemblyWarehouseQty,
    assemblyFloor2Qty,
    setComponentIds,
    leftoverFloorPair,
    catalogMode,
  ]);

  const filtered = useMemo(
    () => buildFiltered(floorFilter, qtyZeroActive),
    [buildFiltered, floorFilter, qtyZeroActive],
  );
  const floorTabData = useMemo(() => ({
    '': buildFiltered('', qtyZeroActive),
    floor1: buildFiltered('floor1', qtyZeroActive),
    floor2: buildFiltered('floor2', qtyZeroActive),
  }), [buildFiltered, qtyZeroActive]);

  const floor1Location = catalog?.floor1Location
    || (catalog?.locations || []).find((l) => String(l.id) === String(catalog?.warehouseLocationId))
    || null;
  const floor2Location = catalog?.floor2Location
    || (catalog?.locations || []).find((l) => String(l.id) === String(catalog?.floor2LocationId))
    || null;

  const listedFloorQty = useCallback((assembly, which) => {
    const id = String(assembly?.id || '');
    if (isSetAssembly(assembly)) return 0;
    if (which === 'floor2') {
      return Math.max(0, Math.floor(Number(assemblyFloor2Qty[id]) || 0));
    }
    return Math.max(0, Math.floor(Number(assemblyWarehouseQty[id]) || 0));
  }, [assemblyFloor2Qty, assemblyWarehouseQty]);

  const resolveCatalogAssembly = useCallback(
    (assemblyId) => (catalog?.assemblies || []).find((row) => String(row.id) === String(assemblyId || '')) || null,
    [catalog?.assemblies],
  );

  const setRecipeKey = (setId, componentId) => `${setId}:${componentId}`;

  const getSetComponentQtyDraft = useCallback((setId, line) => {
    const cid = String(line?.component_assembly_id || '');
    const key = setRecipeKey(setId, cid);
    if (setRecipeDraft[key] !== undefined) return setRecipeDraft[key];
    return String(Math.max(1, Number(line?.quantity) || 1));
  }, [setRecipeDraft]);

  const saveSetRecipeQuantities = useCallback(async (setAssembly, componentLines) => {
    const setId = String(setAssembly?.id || '');
    if (!setId || !canEditSetRecipe) return;
    setSetRecipeSavingId(setId);
    try {
      const lines = (componentLines || []).map((line) => ({
        component_assembly_id: line.component_assembly_id,
        quantity: Math.max(1, Math.floor(Number(getSetComponentQtyDraft(setId, line)) || 1)),
      }));
      await warehouseMobileRequest('set-recipe-quantities-save', {
        set_assembly_id: setId,
        location_id: catalog?.warehouseLocationId,
        set_components: lines,
        portal: 'warehouse-products',
      });
      setSetRecipeDraft((prev) => {
        const next = { ...prev };
        componentLines.forEach((line) => {
          delete next[setRecipeKey(setId, line.component_assembly_id)];
        });
        return next;
      });
      await refresh({ force: true, background: true, fullPackets: false });
    } catch (err) {
      Alert.alert('Save failed', String(err?.message || 'Could not save set components.'));
    } finally {
      setSetRecipeSavingId('');
    }
  }, [
    canEditSetRecipe,
    catalog?.warehouseLocationId,
    getSetComponentQtyDraft,
    refresh,
  ]);

  const floorFootprintByPane = useMemo(() => {
    if (catalogMode !== 'complete') return { '': null };
    const peers = assembliesForCategoryCounts;
    const volFor = (which) => sumFarmProductsStockVolumeM3(peers, {
      resolveLocQty: (item) => listedFloorQty(item, which),
      peers,
    });
    const floor1ListedQtyById = {};
    (catalog?.assemblies || []).forEach((row) => {
      floor1ListedQtyById[String(row.id)] = listedFloorQty(row, 'floor1');
    });
    const extras = sumFloor1OccupancyExtrasM3({
      assemblies: catalog?.assemblies || [],
      packets: catalog?.packets || [],
      assemblyPackets: catalog?.assemblyPackets || [],
      assemblyWarehouseQty,
      floor1ListedQtyById,
      packetWarehouseQty,
      hassanLines: hassanInboundLines,
    });
    const floor1 = mergeOccupancyVolume(volFor('floor1'), extras);
    const floor2 = volFor('floor2');
    return {
      '': mergeOccupancyVolume(floor1, floor2),
      floor1,
      floor2,
    };
  }, [
    assembliesForCategoryCounts,
    assemblyWarehouseQty,
    catalog?.assemblies,
    catalog?.assemblyPackets,
    catalog?.packets,
    catalogMode,
    hassanInboundLines,
    listedFloorQty,
    packetWarehouseQty,
  ]);

  const floorCapacityByPane = useMemo(() => {
    if (catalogMode !== 'complete') return { '': { capacityM3: null } };
    const c1 = readWarehouseFootprintCapacityM3(floor1Location);
    const c2 = readWarehouseFootprintCapacityM3(floor2Location);
    let capacitySum = 0;
    let hasCapacity = false;
    if (c1 != null && Number.isFinite(c1)) {
      capacitySum += c1;
      hasCapacity = true;
    }
    if (c2 != null && Number.isFinite(c2)) {
      capacitySum += c2;
      hasCapacity = true;
    }
    return {
      '': { loc: null, capacityM3: hasCapacity ? capacitySum : null },
      floor1: { loc: floor1Location, capacityM3: c1 },
      floor2: { loc: floor2Location, capacityM3: c2 },
    };
  }, [catalogMode, floor1Location, floor2Location]);

  const floorFootprintVolume = floorFootprintByPane[floorFilter] || floorFootprintByPane[''];
  const floorFootprintCapacity = floorCapacityByPane[floorFilter] || floorCapacityByPane[''];

  const inlayLive = useMemo(() => {
    if (!inlayAssembly?.id && !inlayAssembly?._group) return null;
    return resolveLiveInlayGroup(inlayAssembly, filtered) || inlayAssembly;
  }, [filtered, inlayAssembly]);

  const openInlay = (assembly, group) => {
    if (group?.isProductGroup || (group?.variants || []).length > 1) {
      setInlayAssembly({
        ...assembly,
        _group: group,
        name: group.displayName || assembly?.name,
      });
      return;
    }
    if (!assembly?.id) return;
    setInlayAssembly(assembly);
  };

  const closeInlay = () => {
    setInlayAssembly(null);
  };

  const toggleExpanded = (id) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      const key = String(id);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const formatQty = (value) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return '0';
    return String(Math.max(0, Math.floor(n)));
  };

  const renderFloorQtyLines = (floor1Qty, floor2Qty, assembly, paneFloor = '') => {
    const f1 = Math.max(0, Math.floor(Number(floor1Qty) || 0));
    const f2 = Math.max(0, Math.floor(Number(floor2Qty) || 0));
    const total = paneFloor === 'floor1' ? f1 : paneFloor === 'floor2' ? f2 : (f1 + f2);
    const per = assemblyUnitsPerCarton(assembly);
    return (
      <>
        {paneFloor !== 'floor2' ? (
          <Text style={[styles.floorQtyLine, f1 > 0 ? styles.qtyValuePositive : styles.qtyValueZero]} numberOfLines={4}>
            {formatWarehouseLocationBoxQty('Floor 1', f1, per)}
          </Text>
        ) : null}
        {paneFloor !== 'floor1' ? (
          <Text style={[styles.floorQtyLine, f2 > 0 ? styles.qtyValuePositive : styles.qtyValueZero]} numberOfLines={4}>
            {formatWarehouseLocationBoxQty('Floor 2', f2, per)}
          </Text>
        ) : null}
        <Text style={[styles.floorQtyLine, total > 0 ? styles.qtyValuePositive : styles.qtyValueZero]} numberOfLines={4}>
          {formatWarehouseLocationBoxQty('Total', total, per)}
        </Text>
      </>
    );
  };

  const openLabelPrint = (name, sku, assemblyForColor = null, variants = null, qtyFor = null) => {
    const labelName = String(name || '').trim();
    const labelSku = String(sku || '').trim();
    if (!labelName || !labelSku) return;
    const color = warehouseCatalogLabelColorForPrint(catalog, {
      assembly: assemblyForColor,
      sku: labelSku,
    });
    setLabelPrintItem(withLabelPrintDimensionOptions({
      name: labelName,
      sku: labelSku,
      defaultCopies: 1,
      color,
      dimLength: assemblyForColor?.dim_length,
      dimWidth: assemblyForColor?.dim_width,
      dimHeight: assemblyForColor?.dim_height,
    }, variants, qtyFor));
  };

  const importProductPhoto = async (assembly) => {
    if (!canImportPhoto || !assembly?.id) return;
    const productName = String(assembly.name || '').trim();
    if (isMattressCatalogProductName(productName)) {
      Alert.alert('Photo not available', 'Mattress photos are added from web admin.');
      return;
    }
    if (photoBusyAssemblyId) return;
    const assemblyId = String(assembly.id);
    try {
      const picked = await pickCatalogProductPhotoFromLibrary();
      if (!picked?.uri) return;
      setPhotoBusyAssemblyId(assemblyId);
      const imageBase64 = await prepareCatalogPhotoForUpload(picked);
      await attachCatalogProductPhoto({
        assemblyId,
        imageBase64,
        forceReupload: true,
      });
      await refresh({ force: true, background: true });
    } catch (err) {
      Alert.alert('Photo import failed', String(err?.message || 'Could not upload photo.'));
    } finally {
      setPhotoBusyAssemblyId('');
    }
  };

  const renderCardPhotoActions = (assembly, variants, qtyFor) => {
    const id = String(assembly?.id || '');
    if (!canImportPhoto && !canPrintLabel) return null;
    const busy = photoBusyAssemblyId === id;
    return (
      <View style={styles.printFab}>
        {canImportPhoto ? (
          <CatalogProductPhotoIconButton
            onPress={() => importProductPhoto(assembly)}
            disabled={Boolean(photoBusyAssemblyId && !busy)}
            busy={busy}
          />
        ) : null}
        {canPrintLabel ? (
          <CatalogLabelPrintIconButton
            onPress={() => openLabelPrint(assembly.name, assembly.family_sku, assembly, variants, qtyFor)}
            disabled={busy}
          />
        ) : null}
      </View>
    );
  };

  const renderPacket = (packet) => {
    const whQty = packetWarehouseQty[String(packet.id)] ?? 0;
    return (
      <View key={packet.id} style={styles.packetRow}>
        <View style={styles.packetRowMain}>
          <Text style={styles.packetSku} numberOfLines={1}>{packet.sku}</Text>
          <Text style={styles.packetName} numberOfLines={2}>{packet.name}</Text>
          <Text style={styles.packetQty}>WH {formatQty(whQty)}</Text>
        </View>
        {canPrintLabel ? (
          <CatalogLabelPrintIconButton
            onPress={() => {
              const parentAssembly = (catalog?.assemblies || []).find(
                (a) => String(a.id) === String(packet.assembly_id || ''),
              );
              openLabelPrint(packet.name, packet.sku, parentAssembly || null);
            }}
          />
        ) : null}
      </View>
    );
  };

  const renderItemForFloor = (paneFloor) => ({ item }) => {
    if (item.listKind === 'set') {
      return renderSetCard(item.entry, paneFloor);
    }
    return renderProductCard(item.assembly, paneFloor, item.variants, item);
  };

  const renderSetCard = (entry, paneFloor = floorFilter) => {
    const setAssembly = entry.setAssembly;
    const setId = String(setAssembly.id);
    const productsOpenKey = expandKeySet(setId);
    const packetsOpenKey = expandKeySetPackets(setId);
    const productsOpen = expanded.has(productsOpenKey);
    const packetsOpen = expanded.has(packetsOpenKey);
    const cat = categoryName(setAssembly.category_id, setAssembly);
    const componentLines = (entry.components || []).filter((line) => line?.component);
    const setComponentAssemblies = componentLines.map((line) => line.component).filter(Boolean);
    const imageUri = paneFloor === 'floor2'
      ? floor2WipCatalogImageUri(setAssembly)
      : floor1CatalogImageUri(setAssembly);
    const packetLines = componentLines.flatMap((line) => {
      const product = line.component;
      const prodId = String(product.id);
      const pktList = packetsByAssembly.get(prodId) || [];
      const perSet = Math.max(1, Number(line.quantity) || 1);
      return pktList.map((packet) => ({ packet, product, perSet }));
    });

    const buildableQty = assemblyWarehouseQty[setId] ?? 0;

    return (
      <Pressable style={styles.gridCard} onPress={() => openInlay(setAssembly)}>
        <View style={styles.cardBody}>
        <View style={[styles.cardPress, paneFloor ? styles.cardPressFiltered : null]}>
          <View style={styles.cardMain}>
            <View style={styles.thumbWrap}>
              <Pressable
                onPress={() => {
                  if (imageUri) setPhotoPreview({ uri: imageUri, title: setAssembly.name });
                }}
                disabled={!imageUri}
              >
                <ProductThumbnail assembly={setAssembly} imageUri={imageUri} />
              </Pressable>
              {renderCardPhotoActions(setAssembly)}
            </View>
            <CardSpecLines
              title={setAssembly.name}
              sku={setAssembly.family_sku}
              assembly={setAssembly}
              stockQty={buildableQty}
              setRecipeLines={componentLines}
              resolveSetComponent={resolveCatalogAssembly}
              volumePeers={catalog?.assemblies || []}
            />
            <View style={[styles.colorSlot, paneFloor ? styles.colorSlotFiltered : null]}>
              <WarehouseCatalogColorChips colors={assemblyColorList(setAssembly)} compact />
            </View>
            <Text style={styles.cardMeta} numberOfLines={1}>
              Set · {cat || '—'}
            </Text>
          </View>
          <View style={[styles.qtyFooter, paneFloor ? styles.qtyFooterFiltered : null]}>
            {renderFloorQtyLines(buildableQty, assemblyFloor2Qty[setId] ?? 0)}
            {(componentLines.length > 0 || packetLines.length > 0) ? (
            <View style={styles.setInlayBar}>
              {componentLines.length > 0 ? (
              <Pressable
                style={styles.setInlayToggle}
                onPress={() => toggleExpanded(productsOpenKey)}
                accessibilityLabel={productsOpen ? 'Hide set products' : 'Show set products'}
              >
                <Text style={[styles.setExpandIcon, productsOpen && styles.expandIconOpen]}>▶</Text>
                <Text style={styles.setInlayLabel}>
                  Components ({componentLines.length})
                </Text>
              </Pressable>
              ) : null}
              {packetLines.length > 0 ? (
              <Pressable
                style={styles.setInlayToggle}
                onPress={() => toggleExpanded(packetsOpenKey)}
                accessibilityLabel={packetsOpen ? 'Hide set packets' : 'Show set packets'}
              >
                <Text style={[styles.setExpandIcon, packetsOpen && styles.expandIconOpen]}>▶</Text>
                <Text style={styles.setInlayLabel}>
                  Packets ({packetLines.length})
                </Text>
              </Pressable>
              ) : null}
            </View>
            ) : null}
          </View>
        </View>
        </View>
        {productsOpen ? (
          <View style={styles.setRecipeList}>
            {componentLines.length === 0 ? (
              <Text style={styles.packetEmpty}>No products in this set.</Text>
            ) : (
              componentLines.map((line) => {
                const product = line.component;
                const cid = String(line.component_assembly_id || product?.id || '');
                const perSet = Math.max(1, Number(line.quantity) || 1);
                return (
                  <View key={cid} style={styles.setProductLine}>
                    <Text style={styles.setProductName} numberOfLines={2}>
                      {product?.name || 'Product'}
                    </Text>
                    {canEditSetRecipe ? (
                      <View style={styles.setQtyEditRow}>
                        <Text style={styles.setQtyEditLabel}>×</Text>
                        <TextInput
                          style={styles.setQtyInput}
                          keyboardType="number-pad"
                          value={getSetComponentQtyDraft(setId, line)}
                          onChangeText={(text) => {
                            setSetRecipeDraft((prev) => ({
                              ...prev,
                              [setRecipeKey(setId, cid)]: text,
                            }));
                          }}
                        />
                        <Text style={styles.setQtyEditLabel}>per set</Text>
                      </View>
                    ) : (
                      <Text style={styles.setProductQty}>×{perSet} per set</Text>
                    )}
                  </View>
                );
              })
            )}
            {canEditSetRecipe && componentLines.length > 0 ? (
              <Pressable
                style={styles.setRecipeSaveBtn}
                disabled={setRecipeSavingId === setId}
                onPress={() => saveSetRecipeQuantities(setAssembly, componentLines)}
              >
                <Text style={styles.setRecipeSaveBtnText}>
                  {setRecipeSavingId === setId ? 'Saving…' : 'Save set components'}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {packetsOpen ? (
          <View style={[styles.setRecipeList, styles.setPacketInlay]}>
            {packetLines.length === 0 ? (
              <Text style={styles.packetEmpty}>No packets on set products.</Text>
            ) : (
              packetLines.map(({ packet, product, perSet }) => (
                <View key={`${product.id}-${packet.id}`} style={styles.setPacketGroup}>
                  <Text style={styles.setPacketProductHint} numberOfLines={1}>
                    {product.name} ×{perSet}
                  </Text>
                  {renderPacket(packet)}
                </View>
              ))
            )}
          </View>
        ) : null}
      </Pressable>
    );
  };

  const renderProductCard = (assembly, paneFloor = floorFilter, variants, listItem) => {
    const skuVariants = (variants?.length ? variants : [assembly]);
    const isProductGroup = Boolean(listItem?.isProductGroup);
    const cardTitle = isProductGroup
      ? (listItem.displayName || readParentProductName(assembly) || assembly.name)
      : assembly.name;
    const cardSku = isProductGroup ? '' : assembly.family_sku;
    const id = String(assembly.id);
    const expandKey = expandKeyProduct(id);
    const isOpen = expanded.has(expandKey);
    const pktList = packetsByAssembly.get(id) || [];
    const qtyFloor1Of = (a) => assemblyWarehouseQty[String(a.id)] ?? 0;
    const qtyFloor2Of = (a) => assemblyFloor2Qty[String(a.id)] ?? 0;
    const skuFloor1Qty = sumVariantQty(skuVariants, qtyFloor1Of);
    const skuFloor2Qty = sumVariantQty(skuVariants, qtyFloor2Of);
    const dimQtyOf = (a) => (
      paneFloor === 'floor2' ? qtyFloor2Of(a) : paneFloor === 'floor1' ? qtyFloor1Of(a) : qtyFloor1Of(a) + qtyFloor2Of(a)
    );
    const skuDimQtyLines = dimensionQtyLinesForVariants(skuVariants, dimQtyOf);
    const finishedQty = skuFloor1Qty;
    const displayQty = catalogMode === 'incomplete' ? 0 : finishedQty;
    const bom = analyzeAssemblyPacketBom(assembly.packet_count, pktList);
    const bomHint = catalogMode === 'incomplete'
      ? (pktList.length === 0
        ? 'No packets linked'
        : `BOM ${bom.cartonsPerUnit}/${bom.required || assembly.packet_count || '?'} cartons`)
      : '';

    const qtyNum = Math.max(0, Math.floor(Number(displayQty) || 0));
    const unitsPerBox = assemblyUnitsPerCarton(assembly);
    const usePacketStock = assemblyDerivesWarehouseStockFromPackets(assembly, pktList);
    const showBoxAndUnits = catalogMode === 'complete'
      && unitsPerBox > 1
      && !usePacketStock;
    const qtyDisplayText = showBoxAndUnits
      ? formatWarehouseBoxAndUnitStock(qtyNum, unitsPerBox).text
      : formatQty(displayQty);

    const qtyStyle = catalogMode === 'incomplete'
      ? styles.qtyIncomplete
      : styles.qtyValuePositive;
    const parentPhoto = String(listItem?.imageUrl || listItem?.group?.imageUrl || '').trim();
    const imageUri = isProductGroup && parentPhoto
      ? parentPhoto
      : (paneFloor === 'floor2'
        ? floor2WipCatalogImageUri(assembly)
        : floor1CatalogImageUri(assembly));
    const colorList = assemblyColorList(assembly);

    return (
      <Pressable style={styles.gridCard} onPress={() => openInlay(assembly, listItem?.group || listItem)}>
        <View style={styles.cardBody}>
        <View style={[styles.cardPress, paneFloor ? styles.cardPressFiltered : null]}>
          <View style={styles.cardMain}>
          <View style={styles.thumbWrap}>
            <Pressable
              onPress={() => {
                if (imageUri) setPhotoPreview({ uri: imageUri, title: assembly.name });
              }}
              accessibilityLabel={imageUri ? `View photo for ${assembly.name}` : 'No product photo'}
              disabled={!imageUri}
              style={({ pressed }) => [imageUri && pressed && styles.thumbPressablePressed]}
            >
              <ProductThumbnail assembly={assembly} imageUri={imageUri} />
              {imageUri ? (
                <View style={styles.thumbZoomBadge} pointerEvents="none">
                  <MaterialCommunityIcons name="magnify-plus-outline" size={16} color="#e2e8f0" />
                </View>
              ) : null}
            </Pressable>
            {renderCardPhotoActions(assembly, skuVariants, dimQtyOf)}
            {pktList.length > 0 ? (
            <Pressable
              style={styles.expandFab}
              onPress={() => toggleExpanded(expandKey)}
              hitSlop={8}
              accessibilityLabel={isOpen ? 'Hide packets' : 'Show packets'}
            >
              <Text style={[styles.expandIcon, isOpen && styles.expandIconOpen]}>▶</Text>
            </Pressable>
            ) : null}
          </View>
          <CardSpecLines
            title={cardTitle}
            sku={cardSku}
            assembly={assembly}
            dimHost={catalogMode === 'incomplete' ? firstLinkedPacketWithDims(pktList) : assembly}
            dimLines={skuDimQtyLines}
            stockQty={
              catalogMode === 'incomplete'
                ? pktList.reduce(
                  (sum, packet) => sum + Math.max(0, Math.floor(Number(packetWarehouseQty[String(packet.id)]) || 0)),
                  0,
                )
                : (paneFloor === 'floor2' ? skuFloor2Qty : paneFloor === 'floor1' ? skuFloor1Qty : skuFloor1Qty + skuFloor2Qty)
            }
          />
          {showViewVariantsControl(listItem?.group || listItem) ? (
            <Pressable
              onPress={() => openInlay(assembly, listItem?.group || listItem)}
              accessibilityRole="button"
              accessibilityLabel={`View Variants (${listItem?.group?.visibleCount || skuVariants.length})`}
            >
              <Text style={styles.cardMeta} numberOfLines={1}>
                {`View Variants (${listItem?.group?.visibleCount || skuVariants.length})`}
              </Text>
            </Pressable>
          ) : null}
          <View style={[styles.colorSlot, paneFloor ? styles.colorSlotFiltered : null]}>
            <WarehouseCatalogColorChips colors={colorList} compact />
          </View>
          {catalogMode === 'incomplete' && bomHint ? (
            <Text style={styles.cardMeta} numberOfLines={1}>{bomHint}</Text>
          ) : null}
          </View>
          <View style={[styles.qtyFooter, paneFloor ? styles.qtyFooterFiltered : null]}>
            {catalogMode === 'incomplete' ? (
              <Text
                style={[styles.qtyValue, qtyStyle]}
                numberOfLines={4}
              >
                {qtyDisplayText}
              </Text>
            ) : (
              <>
                {renderFloorQtyLines(skuFloor1Qty, skuFloor2Qty, assembly, paneFloor)}
              </>
            )}
          </View>
        </View>
        </View>
        {isOpen ? (
          <View style={styles.packetList}>
            {pktList.length === 0 ? (
              <Text style={styles.packetEmpty}>No packets linked.</Text>
            ) : (
              pktList.map(renderPacket)
            )}
          </View>
        ) : null}
      </Pressable>
    );
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.listChrome}>
      <View style={styles.listHeader}>
        <View style={styles.listHeaderMain}>
          <View style={styles.listHeaderText}>
            <Text style={styles.listHeaderTitle}>
              {catalogMode === 'incomplete' ? 'Incomplete Products' : 'Floors'}
            </Text>
            <Text style={styles.listHeaderMeta}>
              {filtered.length} item{filtered.length === 1 ? '' : 's'}
              {floorFilter === 'floor1'
                ? ' · Floor 1'
                : floorFilter === 'floor2'
                  ? ' · Floor 2'
                  : ' · all floors'}
              {qtyZeroActive ? ' · qty 0' : ''}
            </Text>
          </View>
        </View>
      </View>
      <View style={styles.toolbar}>
        <TextInput
          ref={searchRef}
          style={styles.search}
          placeholder="Name or SKU…"
          placeholderTextColor={theme.textDim}
          value={search}
          onChangeText={wedgeAwareTextChange(setSearch, {
            normalize: (v) => normalizeWarehouseWedgeScanInput(v, 'auto'),
          })}
          autoCapitalize="none"
          autoCorrect={false}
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
        {catalogMode === 'complete' ? (
          <Pressable
            style={[
              styles.qtyZeroBtn,
              qtyZeroActive && styles.filterBtnActive,
            ]}
            onPress={() => {
              setQtyZeroFilter((prev) => !prev);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: qtyZeroActive, disabled: false }}
            accessibilityLabel={qtyZeroActive ? 'Qty 0 filter on' : 'Qty 0 filter'}
          >
            <Text style={[styles.qtyZeroBtnText, qtyZeroActive && styles.qtyZeroBtnTextActive]}>
              Qty 0
            </Text>
          </Pressable>
        ) : null}
      </View>
      {catalogMode === 'complete' ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.locationChipRow}
        >
          {[
            { id: '', label: 'All' },
            { id: 'floor1', label: 'Floor 1' },
            { id: 'floor2', label: 'Floor 2' },
          ].map((chip) => {
            const selected = floorFilter === chip.id;
            return (
              <Pressable
                key={chip.id || 'all'}
                style={[styles.locationChip, selected && styles.locationChipActive]}
                onPress={() => {
                  setFloorFilter(chip.id);
                  if (chip.id) setQtyZeroFilter(false);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={chip.label}
              >
                <Text style={[styles.locationChipText, selected && styles.locationChipTextActive]}>
                  {chip.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
      </View>

      {catalogError ? (
        <Text style={styles.error}>{catalogError}</Text>
      ) : null}
      {!initialLoading && catalog && !catalog.warehouseLocationId ? (
        <Text style={styles.error}>
          Warehouse location could not be resolved (same rules as web warehouse products). Pull to refresh.
        </Text>
      ) : null}
      {initialLoading && !catalog ? (
        <ActivityIndicator color="#38bdf8" style={{ marginTop: 24 }} />
      ) : (
        <View style={styles.listHost}>
          {floorTabIds.map((paneFloor) => {
            const paneData = catalogMode === 'complete' ? (floorTabData[paneFloor] || []) : filtered;
            const vol = floorFootprintByPane[paneFloor];
            const cap = floorCapacityByPane[paneFloor] || { capacityM3: null };
            return (
              <CatalogKeepAlivePane
                key={paneFloor || 'all'}
                mounted={mountedFloorTabs.has(paneFloor)}
                active={floorFilter === paneFloor}
              >
                <FlatList
                  data={paneData}
                  extraData={expanded}
                  keyExtractor={(item) => `${item.listKind}-${item.id}`}
                  renderItem={renderItemForFloor(paneFloor)}
                  numColumns={2}
                  columnWrapperStyle={styles.gridRow}
                  contentContainerStyle={styles.listContent}
                  ListHeaderComponent={
                    catalogMode === 'complete' && vol ? (
                      <FarmWarehouseFootprintPanel
                        title={
                          paneFloor === 'floor2'
                            ? 'Floor 2'
                            : paneFloor === 'floor1'
                              ? 'Floor 1'
                              : 'All floors'
                        }
                        warehouse={
                          paneFloor === 'floor2'
                            ? { ...floor2Location, label: 'Floor 2' }
                            : paneFloor === 'floor1'
                              ? { ...floor1Location, label: 'Floor 1' }
                              : null
                        }
                        hideDimensions={!paneFloor}
                        stockM3={vol.stockM3}
                        capacityM3={cap.capacityM3}
                        linesMissingDims={vol.linesMissingDims}
                      />
                    ) : null
                  }
                  ListEmptyComponent={
                    <Text style={styles.empty}>
                      {catalogMode === 'incomplete'
                        ? 'No incomplete products.'
                        : paneFloor
                          ? 'No products with qty on this floor.'
                          : 'No products yet. Tap + to add a product.'}
                    </Text>
                  }
                  refreshing={refreshing}
                  onRefresh={() => refresh({ force: true, background: true })}
                  automaticallyAdjustKeyboardInsets
                  keyboardShouldPersistTaps="handled"
                  {...CATALOG_LIST_PERF}
                />
              </CatalogKeepAlivePane>
            );
          })}
        </View>
      )}

      <Modal
        visible={categoryFilterOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setCategoryFilterOpen(false)}
      >
        <Pressable style={styles.categoryModalBackdrop} onPress={() => setCategoryFilterOpen(false)}>
          <View style={styles.categoryPickerSheet} onStartShouldSetResponder={() => true}>
            <View style={styles.categoryPickerHeader}>
              <Text style={styles.categoryPickerTitle}>Categories on this list</Text>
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
              Only categories used by products in this view. Leave none selected to show all.
            </Text>
            {warehouseCategoryOptions.length === 0 ? (
              <Text style={styles.categoryPickerEmpty}>No products to filter yet.</Text>
            ) : (
              <ScrollView style={styles.categoryPickerList} keyboardShouldPersistTaps="handled">
                {warehouseCategoryOptions.map((opt) => {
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

      <Modal visible={Boolean(inlayLive)} transparent animationType="fade" onRequestClose={closeInlay}>
        <View style={styles.inlayBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeInlay} accessibilityLabel="Close product" />
          <View style={styles.inlayCard}>
            <Text style={styles.inlayTitle}>{inlayLive?._group?.displayName || inlayLive?.name || 'Product'}</Text>
            <Text style={styles.inlaySub}>
              Qty is per floor. Total is Floor 1 + Floor 2 for this SKU.
            </Text>
            <ScrollView style={styles.inlayScroll} keyboardShouldPersistTaps="handled">
              {inlayLive ? (() => {
                const groupRows = inlayLive._group?.variants?.length
                  ? inlayLive._group.variants
                  : [inlayLive];
                return groupRows.map((row) => {
                const id = String(row.id);
                const f1 = Math.max(0, Math.floor(Number(assemblyWarehouseQty[id]) || 0));
                const f2 = Math.max(0, Math.floor(Number(assemblyFloor2Qty[id]) || 0));
                const pktList = packetsByAssembly.get(id) || [];
                const packetQty = pktList.reduce(
                  (sum, packet) => sum + Math.max(0, Math.floor(Number(packetWarehouseQty[String(packet.id)]) || 0)),
                  0,
                );
                const dimHost = catalogMode === 'incomplete'
                  ? (firstLinkedPacketWithDims(pktList) || row)
                  : row;
                const imageUri = floorFilter === 'floor2'
                  ? floor2WipCatalogImageUri(row)
                  : floor1CatalogImageUri(row);
                const showParentSku = !inlayLive._group?.isProductGroup;
                const showFloor1 = floorFilter !== 'floor2';
                const showFloor2 = floorFilter !== 'floor1';
                return (
                  <View key={id} style={styles.inlayRow}>
                    <View style={styles.inlayRowTop}>
                      {imageUri ? (
                        <Pressable onPress={() => setPhotoPreview({ uri: imageUri, title: readVariantName(row) || row.name })}>
                          <CatalogUniformThumb uri={imageUri} style={styles.inlayThumb} />
                        </Pressable>
                      ) : (
                        <CatalogUniformThumb uri="" style={styles.inlayThumb} />
                      )}
                      <View style={styles.inlayInfo}>
                        {inlayLive._group?.isProductGroup ? (
                          <Text style={styles.inlaySku}>{readVariantName(row) || row.name}</Text>
                        ) : null}
                        {formatCountryOfOriginDisplay(readCountryOfOrigin(row)) ? (
                          <Text style={styles.inlaySku}>{formatCountryOfOriginDisplay(readCountryOfOrigin(row))}</Text>
                        ) : null}
                        {row.family_sku && (showParentSku || inlayLive._group?.isProductGroup) ? (
                          <Text style={styles.inlaySku}>{row.family_sku}</Text>
                        ) : null}
                        <Text style={styles.routeHint}>
                          {formatAssemblyDimensions(dimHost) || 'Dimensions (cm) —'}
                        </Text>
                        <Text style={styles.routeHint}>
                          {formatAssemblyVolumeLine(
                            dimHost,
                            warehouseDimensionVolumeQty(
                              dimHost,
                              catalogMode === 'incomplete'
                                ? packetQty
                                : (floorFilter === 'floor2' ? f2 : f1),
                            ),
                          ) || 'Total volume (m³) —'}
                        </Text>
                      </View>
                    </View>
                    {showFloor1 ? (
                    <View style={styles.roomRow}>
                      <View style={styles.roomHead}>
                        <Text style={styles.roomName}>Floor 1</Text>
                        <Text style={[styles.roomQty, f1 > 0 ? styles.qtyValuePositive : styles.qtyValueZero]} numberOfLines={4}>
                          {formatWarehouseLocationBoxQty('', f1, assemblyUnitsPerCarton(row))}
                        </Text>
                      </View>
                    </View>
                    ) : null}
                    {showFloor2 ? (
                    <View style={styles.roomRow}>
                      <View style={styles.roomHead}>
                        <Text style={styles.roomName}>Floor 2</Text>
                        <Text style={[styles.roomQty, f2 > 0 ? styles.qtyValuePositive : styles.qtyValueZero]} numberOfLines={4}>
                          {formatWarehouseLocationBoxQty('', f2, assemblyUnitsPerCarton(row))}
                        </Text>
                      </View>
                    </View>
                    ) : null}
                    {floorFilter ? null : (
                    <Text style={[styles.roomQty, styles.inlayTotal, (f1 + f2) > 0 ? styles.qtyValuePositive : styles.qtyValueZero]} numberOfLines={4}>
                      {formatWarehouseLocationBoxQty('Total', f1 + f2, assemblyUnitsPerCarton(row))}
                    </Text>
                    )}
                  </View>
                );
                });
              })() : null}
            </ScrollView>
            <Pressable style={styles.inlayClose} onPress={closeInlay}>
              <Text style={styles.inlayCloseText}>Close</Text>
            </Pressable>
          </View>
        </View>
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
  wrap: { flex: 1, backgroundColor: theme.bg },
  listHost: { flex: 1 },
  listChrome: {
    zIndex: 8,
    elevation: 12,
    backgroundColor: theme.bg,
  },
  listHeader: {
    paddingHorizontal: theme.space.md,
    paddingTop: theme.space.sm,
    paddingBottom: theme.space.xs,
  },
  listHeaderMain: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  listHeaderText: { flex: 1, minWidth: 0 },
  listHeaderTitle: { color: theme.text, fontSize: 15, fontWeight: '700' },
  listHeaderMeta: { color: theme.textMuted, fontSize: 12, marginTop: 2 },
  locationChipRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 8,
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
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 8,
  },
  search: {
    flex: 1,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: theme.space.md,
    paddingVertical: 10,
    color: theme.text,
    fontSize: 15,
  },
  filterBtn: {
    width: 44,
    height: 44,
    borderRadius: theme.radiusSm,
    backgroundColor: theme.surfaceElevated,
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
    height: 44,
    paddingHorizontal: 10,
    borderRadius: theme.radiusSm,
    backgroundColor: theme.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyZeroBtnDisabled: {
    opacity: 0.55,
  },
  qtyZeroBtnText: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '700',
  },
  qtyZeroBtnTextActive: {
    color: '#e0f2fe',
  },
  categoryModalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  categoryPickerSheet: {
    backgroundColor: '#1e293b',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    maxHeight: '75%',
    paddingVertical: 12,
  },
  categoryPickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 4,
  },
  categoryPickerTitle: { color: theme.text, fontSize: 16, fontWeight: '700', flex: 1 },
  categoryPickerClear: { color: '#38bdf8', fontSize: 14, fontWeight: '600', paddingVertical: 4, paddingLeft: 12 },
  categoryPickerHint: {
    color: theme.textMuted,
    fontSize: 12,
    lineHeight: 17,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  categoryPickerEmpty: {
    color: theme.textMuted,
    fontSize: 14,
    paddingHorizontal: 16,
    paddingVertical: 16,
    fontStyle: 'italic',
  },
  categoryPickerList: { maxHeight: 360 },
  categoryPickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#334155',
  },
  categoryPickerRowActive: { backgroundColor: 'rgba(12, 74, 110, 0.35)' },
  categoryPickerRowText: { color: theme.text, fontSize: 15, flex: 1 },
  categoryPickerCount: { color: theme.textMuted, fontSize: 13, fontWeight: '600', minWidth: 28, textAlign: 'right' },
  categoryPickerDone: {
    marginTop: 8,
    marginHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#334155',
    alignItems: 'center',
  },
  categoryPickerDoneText: { color: '#f8fafc', fontWeight: '700', fontSize: 15 },
  addSetBtn: {
    height: 44,
    paddingHorizontal: 10,
    borderRadius: theme.radiusSm,
    backgroundColor: theme.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addSetBtnText: { color: theme.primary, fontSize: 13, fontWeight: '800' },
  addBtn: {
    width: 44,
    height: 44,
    borderRadius: theme.radiusSm,
    backgroundColor: theme.surfaceElevated,
    borderWidth: 1,
    borderColor: theme.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addBtnText: { color: '#e2e8f0', fontSize: 26, fontWeight: '300', marginTop: -2 },
  setInlayBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginTop: 6,
    width: '100%',
    flexShrink: 0,
  },
  setInlayToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 0,
    flexGrow: 1,
    flexBasis: '45%',
    paddingVertical: 2,
  },
  setInlayLabel: { color: theme.text, fontSize: 12, fontWeight: '700', flexShrink: 1 },
  setRecipeList: {
    borderTopWidth: 1,
    borderTopColor: theme.border,
    paddingHorizontal: 8,
    paddingBottom: 8,
    paddingTop: 4,
  },
  setProductLine: { paddingVertical: 6, gap: 4 },
  setExpandIcon: { width: 16, fontSize: 11, color: theme.textMuted, marginTop: 2 },
  setProductName: { color: theme.text, fontSize: 13, fontWeight: '600' },
  setProductQty: { color: theme.textMuted, fontSize: 12 },
  setQtyEditRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  setQtyEditLabel: { color: theme.textMuted, fontSize: 12 },
  setQtyInput: {
    minWidth: 44,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    color: theme.text,
    fontSize: 13,
    textAlign: 'center',
    backgroundColor: theme.surfaceElevated,
  },
  setRecipeSaveBtn: {
    marginTop: 8,
    alignSelf: 'flex-start',
    backgroundColor: '#0f172a',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  setRecipeSaveBtnText: { color: '#e2e8f0', fontSize: 12, fontWeight: '700' },
  setPacketInlay: { borderTopWidth: 0, paddingTop: 0 },
  setPacketGroup: { marginTop: 6 },
  setPacketProductHint: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 2,
    paddingHorizontal: 2,
  },
  listContent: { paddingHorizontal: 10, paddingBottom: 24 },
  gridRow: productGridCatalogRowStyle,
  gridCard: {
    ...productGridCatalogCardStyle,
    backgroundColor: theme.surface,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
  },
  cardBody: {
    overflow: 'visible',
  },
  cardPress: {
    padding: 4,
    paddingBottom: 0,
    justifyContent: 'flex-start',
  },
  cardPressFiltered: {
    justifyContent: 'flex-start',
    paddingBottom: 0,
  },
  cardMain: { flexGrow: 1, flexShrink: 1, minHeight: 0 },
  colorSlot: {
    minHeight: 18,
    maxHeight: 22,
    marginTop: 4,
    overflow: 'hidden',
  },
  colorSlotFiltered: {
    minHeight: 0,
    marginTop: 2,
  },
  thumbWrap: { position: 'relative', overflow: 'hidden', borderRadius: 8 },
  thumbPressablePressed: { opacity: 0.88 },
  thumbZoomBadge: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 1,
  },
  thumb: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 8,
    backgroundColor: '#ffffff',
  },
  thumbEmpty: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 8,
    backgroundColor: theme.surface,
  },
  qtyFooter: {
    marginTop: 0,
    paddingTop: 2,
    paddingBottom: 0,
    minHeight: 0,
    flexShrink: 0,
    zIndex: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    alignItems: 'center',
    justifyContent: 'flex-end',
    width: '100%',
    backgroundColor: theme.surface,
  },
  qtyFooterFiltered: {
    marginTop: 0,
    paddingTop: 0,
    minHeight: 0,
  },
  floorQtyLine: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '800',
    textAlign: 'center',
    width: '100%',
    paddingHorizontal: 2,
  },
  qtyValue: { fontSize: 18, fontWeight: '800', textAlign: 'center', width: '100%' },
  qtyValueBoxUnit: { fontSize: 14, lineHeight: 19, fontWeight: '700' },
  qtyValuePositive: { color: '#069506' },
  qtyValueZero: { color: '#B30707' },
  qtyIncomplete: { color: '#B30707' },
  expandFab: {
    position: 'absolute',
    top: 14,
    right: 14,
    width: 32,
    height: 32,
    borderRadius: theme.radiusSm,
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.border,
    zIndex: 2,
  },
  expandIcon: { color: '#94a3b8', fontSize: 10 },
  expandIconOpen: { transform: [{ rotate: '90deg' }] },
  printFab: {
    position: 'absolute',
    top: 14,
    left: 14,
    zIndex: 2,
    gap: 6,
  },
  cardTitle: {
    color: '#f8fafc',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 8,
    minHeight: 36,
    lineHeight: 18,
  },
  cardSku: {
    color: '#cbd5e1',
    fontFamily: 'monospace',
    fontSize: 11,
    marginTop: 4,
    minHeight: 16,
  },
  cardMeta: { color: '#94a3b8', marginTop: 4, fontSize: 11, lineHeight: 15 },
  cardSpec: { color: '#cbd5e1', marginTop: 3, fontSize: 10, lineHeight: 14 },
  cardSpecHint: { color: '#38bdf8', marginTop: 2, fontSize: 10, fontWeight: '700' },
  inlayBackdrop: {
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
  inlayTitle: { fontSize: 20, fontWeight: '700', marginBottom: 6, color: theme.text },
  inlaySub: { fontSize: 13, color: theme.textMuted, marginBottom: 12 },
  inlayScroll: { maxHeight: 520 },
  inlayRow: {
    paddingVertical: 8,
    gap: 10,
  },
  inlayRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
  roomRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    paddingVertical: 10,
  },
  roomHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roomName: { color: theme.text, fontWeight: '700', fontSize: 15 },
  roomQty: { fontSize: 16, fontWeight: '800' },
  inlayTotal: { marginTop: 4, textAlign: 'right' },
  inlayClose: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#334155',
    alignItems: 'center',
  },
  inlayCloseText: { color: '#f8fafc', fontWeight: '700' },
  cardVol: { color: '#cbd5e1', marginTop: 2, fontSize: 10, lineHeight: 14 },
  cardCatNo: {
    color: '#38bdf8',
    marginTop: 3,
    fontSize: 11,
    fontWeight: '700',
    textAlign: 'center',
  },
  packetList: {
    borderTopWidth: 1,
    borderTopColor: '#334155',
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: '#0f172a',
  },
  packetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 5,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#334155',
  },
  packetRowMain: { flex: 1, minWidth: 0 },
  packetSku: { color: '#38bdf8', fontFamily: 'monospace', fontSize: 10 },
  packetName: { color: '#e2e8f0', fontSize: 11, marginTop: 2 },
  packetQty: { color: '#a5f3fc', fontSize: 11, fontWeight: '700', marginTop: 2 },
  packetEmpty: { color: '#64748b', fontStyle: 'italic', paddingVertical: 4, fontSize: 11 },
});