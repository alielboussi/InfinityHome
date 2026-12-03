import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  isWarehouseCatalogLabelPrintAllowed,
  isWarehouseCatalogPhotoImportAllowed,
  isWarehouseProductStockQtyEditAllowed,
} from '../shared/mobileAccessManifest';
import { warehouseMobileRequest, formatWarehouseMobileApiError } from '../shared/warehouseMobileApi';
import { qtyPatchFromMobileQuantityResponse } from '../shared/warehouseCatalogStore';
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
import { buildWarehouseAssemblyLeftoverQtyMap } from '../shared/repoSrc/utils/warehouseSetMath.js';
import {
  expandWarehouseSkuMatchKeys,
  normalizeWarehousePacketScan,
  normalizeWarehouseCatalogSearchQuery,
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
  formatAssemblyVolumeLine,
  warehouseDimensionVolumeQty,
} from '../shared/warehouseAssemblySpecs';
import { readFarmCatalogNumber } from '../shared/farmBoardCatalogNumber';
import {
  buildWarehouseCatalogSetEntries,
  collectSetComponentAssemblyIds,
  expandKeyProduct,
  expandKeySet,
  expandKeySetPackets,
} from '../shared/warehouseCatalogSetList';
import { isWarehouseFloorProductListed } from '../shared/warehouseFloorListFilter';

const LIST_PERF = {
  initialNumToRender: 12,
  maxToRenderPerBatch: 8,
  windowSize: 7,
  removeClippedSubviews: true,
};

const UNCATEGORIZED_CATEGORY_KEY = '__none__';
const CARD_BODY_HEIGHT = 348;

function mergeQtyMaps(a, b) {
  const out = { ...(a || {}) };
  Object.keys(b || {}).forEach((id) => {
    out[id] = Math.max(0, Math.floor(Number(out[id]) || 0))
      + Math.max(0, Math.floor(Number(b[id]) || 0));
  });
  return out;
}

function leftoverMapForQty(qtyMap, setItems, assemblies) {
  const locIds = [...new Set((setItems || []).map((row) => String(row.location_id || '').trim()).filter(Boolean))];
  if (!locIds.length) {
    return buildWarehouseAssemblyLeftoverQtyMap(qtyMap, setItems, assemblies);
  }
  const merged = {};
  locIds.forEach((locationId) => {
    const part = buildWarehouseAssemblyLeftoverQtyMap(qtyMap, setItems, assemblies, { locationId });
    Object.entries(part).forEach(([id, qty]) => {
      const n = Math.max(0, Math.floor(Number(qty) || 0));
      merged[id] = merged[id] == null ? n : Math.min(merged[id], n);
    });
  });
  return merged;
}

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

function CardSpecLines({ assembly, stockQty }) {
  const dims = assemblyHasDimensions(assembly) ? formatAssemblyDimensions(assembly) : '';
  const vol = dims
    ? formatAssemblyVolumeLine(assembly, warehouseDimensionVolumeQty(assembly, stockQty))
    : '';
  const catNo = String(readFarmCatalogNumber(assembly) || '').trim();
  return (
    <>
      {dims ? <Text style={styles.cardSpec} numberOfLines={1}>{dims}</Text> : null}
      {vol ? <Text style={styles.cardVol} numberOfLines={1}>{vol}</Text> : null}
      {catNo ? <Text style={styles.cardCatNo} numberOfLines={1}>{`Cat. # ${catNo}`}</Text> : null}
    </>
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
    patchCatalog,
  } = useWarehouseCatalog();
  const grant = useSharedMobileAccessGrant();
  const userEmail = useSharedMobileAccessUserEmail();
  const canEditSetStock = isWarehouseProductStockQtyEditAllowed(grant)
    && catalogMode === 'complete';
  const canPrintLabel = isWarehouseCatalogLabelPrintAllowed(grant, userEmail);
  const canImportPhoto = isWarehouseCatalogPhotoImportAllowed(grant, userEmail);
  const [search, setSearch] = useState('');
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
  const qtyZeroActive = qtyZeroFilter && allFloorsTab;
  const [categoryFilterOpen, setCategoryFilterOpen] = useState(false);
  const [selectedCategoryIds, setSelectedCategoryIds] = useState(() => new Set());
  const [photoPreview, setPhotoPreview] = useState(null);
  const [labelPrintItem, setLabelPrintItem] = useState(null);
  const [photoBusyAssemblyId, setPhotoBusyAssemblyId] = useState('');
  const [expanded, setExpanded] = useState(() => new Set());
  const [setQtyDraftById, setSetQtyDraftById] = useState({});
  const [setStockBusyId, setSetStockBusyId] = useState('');

  useFocusEffect(
    useCallback(() => {
      ensureFresh({ fullPackets: false });
    }, [ensureFresh]),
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
    () => collectSetComponentAssemblyIds(catalog?.setItems),
    [catalog?.setItems],
  );

  const leftoverByScope = useMemo(() => {
    const assemblies = catalog?.assemblies || [];
    const setItems = catalog?.setItems || [];
    return {
      floor1: leftoverMapForQty(assemblyWarehouseQty, setItems, assemblies),
      floor2: leftoverMapForQty(assemblyFloor2Qty, setItems, assemblies),
      all: leftoverMapForQty(
        mergeQtyMaps(assemblyWarehouseQty, assemblyFloor2Qty),
        setItems,
        assemblies,
      ),
    };
  }, [
    catalog?.assemblies,
    catalog?.setItems,
    assemblyWarehouseQty,
    assemblyFloor2Qty,
  ]);

  const leftoverQtyForList = useCallback((assemblyId) => {
    const id = String(assemblyId);
    if (floorFilter === 'floor2') return Math.max(0, Math.floor(Number(leftoverByScope.floor2[id]) || 0));
    if (floorFilter === 'floor1') return Math.max(0, Math.floor(Number(leftoverByScope.floor1[id]) || 0));
    return Math.max(0, Math.floor(Number(leftoverByScope.all[id]) || 0));
  }, [floorFilter, leftoverByScope]);

  const catalogSetEntries = useMemo(() => {
    if (catalogMode !== 'complete') return [];
    return buildWarehouseCatalogSetEntries(catalog?.setItems, catalog?.assemblies);
  }, [catalog?.assemblies, catalog?.setItems, catalogMode]);

  const productAssemblies = useMemo(
    () => (catalog?.assemblies || []).filter((a) => {
      if (isSetAssembly(a)) return false;
      if (catalogMode === 'complete' && setComponentIds.has(String(a.id))) {
        if (leftoverQtyForList(a.id) <= 0) return false;
      }
      const pktList = packetsByAssembly.get(String(a.id)) || [];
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
      leftoverQtyForList,
    ],
  );

  const assembliesForCategoryCounts = useMemo(() => {
    const sets = catalogSetEntries.map((e) => e.setAssembly);
    return [...productAssemblies, ...sets];
  }, [productAssemblies, catalogSetEntries]);

  const warehouseCategoryOptions = useMemo(() => {
    const counts = new Map();
    assembliesForCategoryCounts.forEach((a) => {
      const id = String(a.id);
      const isSetComponent = setComponentIds.has(id);
      const leftover = leftoverQtyForList(id);
      const floor1 = Number(
        (isSetComponent ? leftover : assemblyWarehouseQty[id]) ?? 0,
      );
      const floor2 = isSetComponent ? 0 : Number(assemblyFloor2Qty[id] ?? 0);
      if (!isWarehouseFloorProductListed(floor1, floor2, floorFilter, { qtyZero: qtyZeroActive })) return;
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
    leftoverQtyForList,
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

  const filtered = useMemo(() => {
    const rows = [];
    const applyCategory = (a) => {
      if (selectedCategoryIds.size === 0) return true;
      return selectedCategoryIds.has(assemblyCategoryKey(a, categoryIndex));
    };

    catalogSetEntries.forEach((entry) => {
      if (!applyCategory(entry.setAssembly)) return;
      rows.push({ listKind: 'set', id: String(entry.setAssembly.id), entry });
    });

    productAssemblies.forEach((a) => {
      if (!applyCategory(a)) return;
      rows.push({ listKind: 'product', id: String(a.id), assembly: a });
    });

    const raw = search.trim();
    let base = rows;
    if (catalogMode === 'complete') {
      base = rows.filter((row) => {
        const id = row.listKind === 'set'
          ? String(row.entry.setAssembly.id)
          : String(row.assembly.id);
        const isSetComponent = row.listKind !== 'set' && setComponentIds.has(id);
        const leftover = leftoverQtyForList(id);
        const floor1 = Number(
          (isSetComponent ? leftover : assemblyWarehouseQty[id]) ?? 0,
        );
        const floor2 = isSetComponent ? 0 : Number(assemblyFloor2Qty[id] ?? 0);
        return isWarehouseFloorProductListed(floor1, floor2, floorFilter, { qtyZero: qtyZeroActive });
      });
    }
    if (raw) {
      const qLower = raw.toLowerCase();
      const qProductKeys = expandWarehouseSkuMatchKeys(normalizeWarehouseProductSku(raw));
      const qPacketKeys = expandWarehouseSkuMatchKeys(normalizeWarehousePacketScan(raw));
      base = base.filter((row) => {
        if (row.listKind === 'set') {
          return matchesSetEntrySearch(row.entry, qLower, qProductKeys, qPacketKeys);
        }
        return matchesProductSearch(row.assembly, qLower, qProductKeys, qPacketKeys);
      });
    }

    base.sort((a, b) => {
      const nameA = a.listKind === 'set' ? a.entry.setAssembly.name : a.assembly.name;
      const nameB = b.listKind === 'set' ? b.entry.setAssembly.name : b.assembly.name;
      return String(nameA || '').localeCompare(String(nameB || ''), undefined, { sensitivity: 'base' });
    });
    return base;
  }, [
    catalogSetEntries,
    productAssemblies,
    search,
    categoryIndex,
    selectedCategoryIds,
    matchesProductSearch,
    matchesSetEntrySearch,
    assemblyWarehouseQty,
    assemblyFloor2Qty,
    setComponentIds,
    leftoverQtyForList,
    floorFilter,
    qtyZeroActive,
    catalogMode,
  ]);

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

  const renderFloorQtyLines = (floor1Qty, floor2Qty) => {
    const f1 = Math.max(0, Math.floor(Number(floor1Qty) || 0));
    const f2 = Math.max(0, Math.floor(Number(floor2Qty) || 0));
    const total = f1 + f2;
    return (
      <>
        {f1 > 0 ? (
          <Text style={[styles.floorQtyLine, styles.qtyValuePositive]}>Floor 1 Qty {formatQty(f1)}</Text>
        ) : null}
        {f2 > 0 ? (
          <Text style={[styles.floorQtyLine, styles.qtyValuePositive]}>Floor 2 Qty {formatQty(f2)}</Text>
        ) : null}
        <Text style={[styles.floorQtyLine, total > 0 ? styles.qtyValuePositive : styles.qtyValueZero]}>
          Total {formatQty(total)}
        </Text>
      </>
    );
  };

  const handleSetStockIncrease = useCallback(async (setId) => {
    if (!canEditSetStock || setStockBusyId) return;
    const aid = String(setId || '').trim();
    const locId = catalog?.warehouseLocationId;
    if (!aid) return;
    if (!locId) {
      Alert.alert('Stock', 'Warehouse location is not loaded yet. Pull to refresh and try again.');
      return;
    }
    const current = Math.max(0, Math.floor(Number(assemblyWarehouseQty[aid] ?? 0)));
    const rawDraft = String(setQtyDraftById[aid] ?? '').trim();
    const amount = rawDraft === '' ? 1 : Math.floor(Number(rawDraft) || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      Alert.alert('Enter quantity', 'Enter a positive quantity or leave empty to add 1 set.');
      return;
    }
    const target = current + amount;
    setSetStockBusyId(aid);
    try {
      const result = await warehouseMobileRequest('assembly-product-quantity-set', {
        assembly_id: aid,
        warehouse_location_id: locId,
        quantity: target,
      });
      patchCatalog(qtyPatchFromMobileQuantityResponse(result, aid, target));
      setSetQtyDraftById((prev) => {
        const next = { ...prev };
        delete next[aid];
        return next;
      });
      await refresh({ force: true, background: true }).catch(() => null);
    } catch (err) {
      Alert.alert(
        'Stock update failed',
        formatWarehouseMobileApiError(err?.message, 'Could not update set quantity.'),
      );
    } finally {
      setSetStockBusyId('');
    }
  }, [
    canEditSetStock,
    setStockBusyId,
    catalog?.warehouseLocationId,
    assemblyWarehouseQty,
    setQtyDraftById,
    patchCatalog,
    refresh,
  ]);

  const openLabelPrint = (name, sku, assemblyForColor = null) => {
    const labelName = String(name || '').trim();
    const labelSku = String(sku || '').trim();
    if (!labelName || !labelSku) return;
    const color = warehouseCatalogLabelColorForPrint(catalog, {
      assembly: assemblyForColor,
      sku: labelSku,
    });
    setLabelPrintItem({ name: labelName, sku: labelSku, defaultCopies: 1, color });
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

  const renderCardPhotoActions = (assembly) => {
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
            onPress={() => openLabelPrint(assembly.name, assembly.family_sku, assembly)}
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

  const renderItem = ({ item }) => {
    if (item.listKind === 'set') {
      return renderSetCard(item.entry);
    }
    return renderProductCard(item.assembly);
  };

  const renderSetCard = (entry) => {
    const setAssembly = entry.setAssembly;
    const setId = String(setAssembly.id);
    const productsOpenKey = expandKeySet(setId);
    const packetsOpenKey = expandKeySetPackets(setId);
    const productsOpen = expanded.has(productsOpenKey);
    const packetsOpen = expanded.has(packetsOpenKey);
    const cat = categoryName(setAssembly.category_id, setAssembly);
    const componentLines = (entry.components || []).filter((line) => line?.component);
    const setComponentAssemblies = componentLines.map((line) => line.component).filter(Boolean);
    const imageUri = floorFilter === 'floor2'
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
    const isStockBusy = setStockBusyId === setId;
    const setQtyDraftVal = setQtyDraftById[setId] !== undefined ? String(setQtyDraftById[setId]) : '';

    return (
      <View style={styles.gridCard}>
        <View style={styles.cardBody}>
        <View style={styles.cardPress}>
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
            <Text style={styles.cardTitle} numberOfLines={2}>{setAssembly.name}</Text>
            <Text style={styles.cardSku} numberOfLines={1}>{setAssembly.family_sku}</Text>
            <CardSpecLines assembly={setAssembly} stockQty={buildableQty} />
            <View style={styles.colorSlot}>
              <WarehouseCatalogColorChips colors={assemblyColorList(setAssembly)} compact />
            </View>
            <Text style={styles.cardMeta} numberOfLines={1}>
              Set · {cat || '—'}
            </Text>
          </View>
          <View style={styles.qtyFooter}>
            {renderFloorQtyLines(buildableQty, assemblyFloor2Qty[setId] ?? 0)}
            {canEditSetStock ? (
              <View style={styles.setStockActionRow}>
                <TextInput
                  style={styles.setQtyInput}
                  keyboardType="number-pad"
                  value={setQtyDraftVal}
                  editable={!isStockBusy}
                  onChangeText={(txt) => {
                    const cleaned = txt.replace(/[^0-9]/g, '');
                    setSetQtyDraftById((prev) => ({ ...prev, [setId]: cleaned }));
                  }}
                  placeholder="Qty"
                  placeholderTextColor={theme.textDim}
                />
                <Pressable
                  style={[styles.setStepBtnPlus, (isStockBusy || photoBusyAssemblyId) && styles.btnDisabled]}
                  disabled={Boolean(isStockBusy || photoBusyAssemblyId)}
                  onPress={() => handleSetStockIncrease(setId)}
                  accessibilityLabel={`Increase stock for set ${setAssembly.name}`}
                >
                  {isStockBusy ? (
                    <ActivityIndicator size="small" color="#0f172a" />
                  ) : (
                    <Text style={styles.setStepBtnPlusText}>+</Text>
                  )}
                </Pressable>
              </View>
            ) : null}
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
                  Products ({componentLines.length})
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
                const perSet = Math.max(1, Number(line.quantity) || 1);
                return (
                  <View key={String(product.id)} style={styles.setProductLine}>
                    <Text style={styles.setProductName} numberOfLines={2}>
                      {product.name} ×{perSet}
                    </Text>
                  </View>
                );
              })
            )}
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
      </View>
    );
  };

  const renderProductCard = (assembly) => {
    const id = String(assembly.id);
    const expandKey = expandKeyProduct(id);
    const isOpen = expanded.has(expandKey);
    const pktList = packetsByAssembly.get(id) || [];
    const finishedQty = assemblyWarehouseQty[id] ?? 0;
    const isSetComponent = setComponentIds.has(id);
    const leftoverQty = leftoverQtyForList(id);
    const displayQty = catalogMode === 'incomplete'
      ? 0
      : (isSetComponent ? leftoverQty : finishedQty);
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
    const imageUri = floorFilter === 'floor2'
      ? floor2WipCatalogImageUri(assembly)
      : floor1CatalogImageUri(assembly);
    const colorList = assemblyColorList(assembly);

    return (
      <View style={styles.gridCard}>
        <View style={styles.cardBody}>
        <View style={styles.cardPress}>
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
            {renderCardPhotoActions(assembly)}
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
          <Text style={styles.cardTitle} numberOfLines={2}>{assembly.name}</Text>
          <Text style={styles.cardSku} numberOfLines={1}>{assembly.family_sku}</Text>
          <CardSpecLines assembly={assembly} stockQty={finishedQty} />
          <View style={styles.colorSlot}>
            <WarehouseCatalogColorChips colors={colorList} compact />
          </View>
          {catalogMode === 'incomplete' && bomHint ? (
            <Text style={styles.cardMeta} numberOfLines={1}>{bomHint}</Text>
          ) : null}
          </View>
          <View style={styles.qtyFooter}>
            {catalogMode === 'incomplete' ? (
              <Text
                style={[styles.qtyValue, qtyStyle]}
                numberOfLines={1}
              >
                {qtyDisplayText}
              </Text>
            ) : isSetComponent ? (
              <Text style={[styles.floorQtyLine, displayQty > 0 ? styles.qtyValuePositive : styles.qtyValueZero]}>
                Extra {formatQty(displayQty)}
              </Text>
            ) : (
              <>
                {renderFloorQtyLines(displayQty, assemblyFloor2Qty[id] ?? 0)}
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
      </View>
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
          autoCapitalize="characters"
          autoCorrect={false}
          onBlur={() => {
            const v = search.trim();
            if (!v || /\s/.test(v)) return;
            const normalized = normalizeWarehouseCatalogSearchQuery(v);
            if (normalized && normalized !== v) setSearch(normalized);
          }}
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
              !allFloorsTab && styles.qtyZeroBtnDisabled,
            ]}
            onPress={() => {
              if (!allFloorsTab) {
                setFloorFilter('');
                setQtyZeroFilter(true);
                return;
              }
              setQtyZeroFilter((prev) => !prev);
            }}
            accessibilityRole="button"
            accessibilityState={{ selected: qtyZeroActive, disabled: false }}
            accessibilityLabel="Qty 0. Works on All floors only."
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
        <FlatList
          key="warehouse-products-grid-2"
          data={filtered}
          keyExtractor={(item) => `${item.listKind}-${item.id}`}
          renderItem={renderItem}
          numColumns={2}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {catalogMode === 'incomplete'
                ? 'No incomplete products.'
                : floorFilter
                  ? 'No products with qty on this floor.'
                  : 'No products yet. Tap + to add a product.'}
            </Text>
          }
          refreshing={refreshing}
          onRefresh={() => refresh({ force: true, background: true })}
          automaticallyAdjustKeyboardInsets
          keyboardShouldPersistTaps="handled"
          {...LIST_PERF}
        />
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
  setProductLine: { paddingVertical: 4 },
  setExpandIcon: { width: 16, fontSize: 11, color: theme.textMuted, marginTop: 2 },
  setProductName: { flex: 1, color: theme.text, fontSize: 13, fontWeight: '600' },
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
  gridRow: { gap: 8, marginBottom: 8, alignItems: 'stretch' },
  gridCard: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    maxWidth: '48%',
    minWidth: 0,
    backgroundColor: theme.surface,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'visible',
  },
  cardBody: {
    height: CARD_BODY_HEIGHT,
    overflow: 'hidden',
  },
  cardPress: {
    flex: 1,
    height: CARD_BODY_HEIGHT,
    padding: 8,
    paddingBottom: 6,
    justifyContent: 'space-between',
  },
  cardMain: { flexGrow: 1, flexShrink: 1, minHeight: 0 },
  colorSlot: {
    minHeight: 22,
    maxHeight: 22,
    marginTop: 4,
    overflow: 'hidden',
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
    marginTop: 4,
    paddingTop: 4,
    paddingBottom: 2,
    flexShrink: 0,
    zIndex: 2,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    alignItems: 'center',
    justifyContent: 'flex-end',
    width: '100%',
    backgroundColor: theme.surface,
  },
  setStockActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 6,
    width: '100%',
  },
  setQtyInput: {
    flex: 1,
    maxWidth: 72,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 8,
    color: theme.text,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  setStepBtnPlus: {
    width: 40,
    height: 36,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.primary,
  },
  setStepBtnPlusText: {
    color: '#0f172a',
    fontSize: 22,
    fontWeight: '800',
    lineHeight: 24,
  },
  btnDisabled: { opacity: 0.45 },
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
  cardVol: { color: '#cbd5e1', marginTop: 2, fontSize: 10, lineHeight: 14 },
  cardCatNo: {
    color: '#38bdf8',
    marginTop: 2,
    fontSize: 11,
    fontWeight: '700',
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