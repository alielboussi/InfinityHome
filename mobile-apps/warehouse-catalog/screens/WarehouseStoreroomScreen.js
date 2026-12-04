import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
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
import * as ImagePicker from 'expo-image-picker';
import { useSharedMobileAccessGrant, useSharedMobileAccessUserEmail } from '../shared/MobileAccessGrantContext';
import {
  isCatalogLocationPhotoUploadAllowed,
  isCatalogLocationStockIncreaseAllowed,
} from '../shared/mobileAccessManifest';
import { prepareCatalogPhotoForUpload } from '../shared/prepareCatalogPhotoUpload';
import { warehouseMobileRequest } from '../shared/warehouseMobileApi';
import { resolveProductImageUrl } from '../shared/lusakaStock/formatPrice';
import CatalogUniformThumb from '../shared/CatalogUniformThumb';
import CatalogProductPhotoZoomModal from '../shared/CatalogProductPhotoZoomModal';
import { theme } from '../shared/theme';
import FarmWarehouseFootprintPanel from '../shared/components/FarmWarehouseFootprintPanel';
import {
  readWarehouseFootprintCapacityM3,
  sumFarmProductsStockVolumeM3,
  warehouseUtilizationPercent,
} from '../shared/farmWarehouseFootprint';
import {
  formatAssemblyDimensions,
  formatAssemblyVolumeLine,
} from '../shared/warehouseAssemblySpecs';

function formatQty(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return String(Math.max(0, Math.floor(n)));
}

function qtyLineStyle(qty) {
  return Number(qty) > 0 ? styles.qtyPositive : styles.qtyZero;
}

export default function WarehouseStoreroomScreen() {
  const grant = useSharedMobileAccessGrant();
  const userEmail = useSharedMobileAccessUserEmail();
  const canIncreaseStock = isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_storerooms', userEmail)
    || isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_storeroom_1', userEmail)
    || isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_storeroom_2', userEmail)
    || isCatalogLocationStockIncreaseAllowed(grant, 'warehouse_storeroom_3', userEmail);
  const canUploadPhoto = isCatalogLocationPhotoUploadAllowed(grant, 'warehouse_storerooms', userEmail)
    || isCatalogLocationPhotoUploadAllowed(grant, 'warehouse_storeroom_1', userEmail)
    || isCatalogLocationPhotoUploadAllowed(grant, 'warehouse_storeroom_2', userEmail)
    || isCatalogLocationPhotoUploadAllowed(grant, 'warehouse_storeroom_3', userEmail);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [storerooms, setStorerooms] = useState([]);
  const [materials, setMaterials] = useState([]);
  const materialsRef = useRef([]);
  materialsRef.current = materials;
  const [search, setSearch] = useState('');
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const [photoBusyId, setPhotoBusyId] = useState('');
  const [selectedId, setSelectedId] = useState('');
  const [qtyDraftByKey, setQtyDraftByKey] = useState({});
  const [photoPreview, setPhotoPreview] = useState(null);
  const [locationFilterId, setLocationFilterId] = useState('');
  const allStoreroomsTab = !locationFilterId;

  const loadMaterials = useCallback(async ({ fromPull = false } = {}) => {
    const hasCached = materialsRef.current.length > 0;
    if (!hasCached) setLoading(true);
    else if (fromPull) setRefreshing(true);
    setError('');
    try {
      const res = await warehouseMobileRequest('catalog-storerooms-list', {});
      setStorerooms(Array.isArray(res?.storerooms) ? res.storerooms : []);
      setMaterials(Array.isArray(res?.materials) ? res.materials : []);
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

  const filtered = useMemo(() => {
    const q = String(search || '').trim().toLowerCase();
    return materials.filter((item) => {
      const matchesSearch = !q
        || String(item.name || '').toLowerCase().includes(q)
        || String(item.family_sku || '').toLowerCase().includes(q)
        || String(item.uom || '').toLowerCase().includes(q);
      if (!matchesSearch) return false;
      if (!locationFilterId) return true;
      const qty = Math.max(0, Math.floor(Number(item?.qty_by_location?.[locationFilterId]) || 0));
      if (qty > 0) return true;
      return Boolean(q);
    });
  }, [materials, search, locationFilterId]);

  const selectedMaterial = useMemo(
    () => materials.find((m) => String(m.assembly_id || m.id) === selectedId) || null,
    [materials, selectedId],
  );

  const roomQty = useCallback((item, room) => (
    Math.max(0, Math.floor(Number(item?.qty_by_location?.[room.id]) || 0))
  ), []);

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

  const openModal = (item) => {
    if (busyKey || photoBusyId || !item) return;
    setSelectedId(String(item.assembly_id || item.id));
  };

  const closeModal = () => {
    if (busyKey || photoBusyId) return;
    setSelectedId('');
  };

  const handleAdjustQty = async (item, room, direction) => {
    if (!canIncreaseStock || busyKey || !item || !room) return;
    const aid = String(item.assembly_id || item.id || '').trim();
    const draftKey = `${aid}:${room.id}`;
    if (!aid) return;
    const rawDraft = String(qtyDraftByKey[draftKey] ?? '').trim();
    const amount = rawDraft === '' ? 1 : Number(rawDraft);
    if (!Number.isFinite(amount) || amount <= 0) {
      Alert.alert('Invalid quantity', 'Enter a positive quantity or leave empty to adjust by 1.');
      return;
    }
    const sign = direction < 0 ? -1 : 1;
    const delta = sign * amount;
    setBusyKey(draftKey);
    setError('');
    try {
      const res = await warehouseMobileRequest('catalog-storeroom-stock-increase', {
        storeroom_index: room.storeroom_index,
        assembly_id: aid,
        delta,
      });
      const nextQty = Number(res?.quantity);
      if (Number.isFinite(nextQty)) {
        setMaterials((prev) =>
          prev.map((row) => {
            const rid = String(row.assembly_id || row.id || '');
            if (rid !== aid) return row;
            const qty_by_location = { ...(row.qty_by_location || {}), [room.id]: nextQty };
            const grand_qty = Object.values(qty_by_location).reduce((sum, n) => sum + Math.max(0, Number(n) || 0), 0);
            return { ...row, qty_by_location, grand_qty };
          }),
        );
      }
      setQtyDraftByKey((prev) => {
        const next = { ...prev };
        delete next[draftKey];
        return next;
      });
      await loadMaterials();
    } catch (e) {
      Alert.alert('Stock update failed', e?.message || 'Could not update storeroom stock.');
    } finally {
      setBusyKey('');
    }
  };

  const pickAndUploadPhoto = async (assemblyId) => {
    if (!canUploadPhoto || busyKey || photoBusyId) return;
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

  const renderCard = ({ item }) => {
    const cardImage = resolveProductImageUrl(item?.image_url);
    const rooms = locationFilterId
      ? storerooms.filter((r) => String(r.id) === String(locationFilterId))
      : storerooms;
    const grand = rooms.reduce((sum, room) => sum + roomQty(item, room), 0)
      || Math.max(0, Math.floor(Number(item.grand_qty) || 0));
    const volumeQty = locationFilterId
      ? (rooms[0] ? roomQty(item, rooms[0]) : 0)
      : grand;
    const uom = String(item.uom || '').trim();
    return (
      <Pressable
        style={({ pressed }) => [styles.gridCard, pressed && styles.cardPressed]}
        onPress={() => openModal(item)}
      >
        <View style={styles.cardPress}>
          <View style={styles.cardBody}>
            <View style={styles.thumbWrap}>
              {cardImage && !canIncreaseStock ? (
                <Pressable
                  onPress={() => setPhotoPreview({ uri: cardImage, title: item.name })}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`Enlarge photo for ${item.name}`}
                >
                  <CatalogUniformThumb uri={cardImage} />
                </Pressable>
              ) : (
                <CatalogUniformThumb uri={cardImage} />
              )}
            </View>
            <Text style={styles.cardTitle} numberOfLines={2}>{item.name}</Text>
            <Text style={styles.cardSku} numberOfLines={1}>{item.family_sku || '—'}</Text>
            <Text style={styles.cardDims} numberOfLines={1}>
              {formatAssemblyDimensions(item) || ' '}
            </Text>
            <Text style={styles.cardVol} numberOfLines={1}>
              {formatAssemblyVolumeLine(item, volumeQty) || ' '}
            </Text>
            <Text style={styles.cardUom} numberOfLines={1}>
              {uom ? `UOM ${uom}` : ' '}
            </Text>
          </View>
          <View style={styles.qtyFooter}>
            {rooms.map((room) => {
              const qty = roomQty(item, room);
              if (locationFilterId && qty <= 0) {
                return (
                  <Text key={room.id} style={[styles.qtyLine, qtyLineStyle(0)]} numberOfLines={1}>
                    {room.label} Qty {formatQty(qty)}
                  </Text>
                );
              }
              if (!locationFilterId && qty <= 0) return null;
              return (
                <Text key={room.id} style={[styles.qtyLine, qtyLineStyle(qty)]} numberOfLines={1}>
                  {room.label} Qty {formatQty(qty)}
                </Text>
              );
            })}
            {!locationFilterId ? (
              <Text style={[styles.qtyLine, styles.qtyTotal, qtyLineStyle(grand)]} numberOfLines={1}>
                Total {formatQty(grand)}
              </Text>
            ) : null}
          </View>
        </View>
      </Pressable>
    );
  };

  return (
    <View style={styles.root}>
      <View style={styles.listHeader}>
        <Text style={styles.listHeaderTitle}>Storerooms</Text>
        <Text style={styles.listHeaderMeta}>
          {filtered.length} item{filtered.length === 1 ? '' : 's'}
          {storerooms.length ? ` · ${storerooms.map((r) => r.label).join(', ')}` : ''}
        </Text>
      </View>
      <TextInput
        style={styles.searchInput}
        placeholder="Search storeroom product or SKU…"
        placeholderTextColor={theme.textMuted}
        value={search}
        onChangeText={setSearch}
        autoCorrect={false}
        autoCapitalize="none"
      />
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
              onPress={() => setLocationFilterId(selected ? '' : String(room.id))}
              accessibilityRole="button"
              accessibilityState={{ selected }}
            >
              <Text style={[styles.locationChipText, selected && styles.locationChipTextActive]}>
                {room.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
      {loading && materials.length === 0 ? (
        <ActivityIndicator color={theme.primary} style={{ marginVertical: 16 }} />
      ) : null}
      {error ? <Text style={styles.errorText}>{error}</Text> : null}
      <FlatList
        style={styles.list}
        data={filtered}
        keyExtractor={(item) => String(item.assembly_id || item.id)}
        ListHeaderComponent={listHeader}
        numColumns={2}
        columnWrapperStyle={styles.gridRow}
        refreshing={refreshing}
        onRefresh={() => loadMaterials({ fromPull: true })}
        contentContainerStyle={filtered.length === 0 ? styles.listEmpty : styles.listContent}
        renderItem={renderCard}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          !loading && !error ? (
            <Text style={styles.emptyText}>
              {search.trim() ? 'No matching storeroom products.' : 'No storeroom products yet.'}
            </Text>
          ) : null
        }
      />

      <Modal visible={Boolean(selectedMaterial)} transparent animationType="fade" onRequestClose={closeModal}>
        <Pressable style={styles.modalBackdrop} onPress={closeModal}>
          <Pressable style={styles.inlayCard} onPress={(e) => e.stopPropagation()}>
            <Text style={styles.modalTitle}>{selectedMaterial?.name || 'Storeroom product'}</Text>
            <Text style={styles.modalSub}>
              Qty is per storeroom. Total is the sum across every storeroom for this SKU.
            </Text>
            {selectedMaterial ? (
              <ScrollView style={styles.inlayScroll} keyboardShouldPersistTaps="handled">
                {canUploadPhoto ? (
                  <Pressable
                    style={styles.photoBtn}
                    onPress={() => pickAndUploadPhoto(selectedMaterial.assembly_id || selectedMaterial.id)}
                    disabled={Boolean(photoBusyId)}
                  >
                    <Text style={styles.photoBtnText}>
                      {photoBusyId ? 'Uploading photo…' : 'Change photo'}
                    </Text>
                  </Pressable>
                ) : null}
                {storerooms.map((room) => {
                  const aid = String(selectedMaterial.assembly_id || selectedMaterial.id);
                  const draftKey = `${aid}:${room.id}`;
                  const qty = roomQty(selectedMaterial, room);
                  const isStockBusy = busyKey === draftKey;
                  const draftVal = qtyDraftByKey[draftKey] !== undefined ? String(qtyDraftByKey[draftKey]) : '';
                  return (
                    <View key={room.id} style={styles.roomRow}>
                      <View style={styles.roomHead}>
                        <Text style={styles.roomName}>{room.label}</Text>
                        <Text style={[styles.roomQty, qtyLineStyle(qty)]}>{formatQty(qty)}</Text>
                      </View>
                      {canIncreaseStock ? (
                        <View style={styles.stockActionRow}>
                          <Pressable
                            style={[styles.stepBtn, styles.stepBtnMinus, (isStockBusy || qty <= 0) && styles.btnDisabled]}
                            disabled={Boolean(busyKey || photoBusyId || qty <= 0)}
                            onPress={() => handleAdjustQty(selectedMaterial, room, -1)}
                          >
                            <Text style={styles.stepBtnMinusText}>−</Text>
                          </Pressable>
                          <TextInput
                            style={styles.qtyInput}
                            keyboardType="decimal-pad"
                            value={draftVal}
                            editable={!isStockBusy}
                            onChangeText={(txt) =>
                              setQtyDraftByKey((prev) => ({ ...prev, [draftKey]: txt.replace(/[^0-9.]/g, '') }))
                            }
                            placeholder="1"
                            placeholderTextColor={theme.textMuted}
                          />
                          <Pressable
                            style={[styles.stepBtn, styles.stepBtnPlus, isStockBusy && styles.btnDisabled]}
                            disabled={Boolean(busyKey || photoBusyId)}
                            onPress={() => handleAdjustQty(selectedMaterial, room, 1)}
                          >
                            <Text style={styles.stepBtnPlusText}>+</Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
                <Text style={[styles.qtyLine, styles.qtyTotal, qtyLineStyle(selectedMaterial.grand_qty)]}>
                  Total {formatQty(selectedMaterial.grand_qty)}
                </Text>
              </ScrollView>
            ) : null}
            <Pressable style={styles.closeBtn} onPress={closeModal} disabled={Boolean(busyKey || photoBusyId)}>
              <Text style={styles.closeBtnText}>Close</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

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
  root: { flex: 1, backgroundColor: theme.bg },
  listHeader: { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4 },
  listHeaderTitle: { color: theme.text, fontSize: 15, fontWeight: '700' },
  listHeaderMeta: { color: theme.textMuted, fontSize: 12, marginTop: 2 },
  searchInput: {
    marginHorizontal: 12,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: theme.radiusSm,
    color: theme.text,
    fontSize: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 8,
  },
  errorText: { color: theme.danger, marginHorizontal: 12, marginBottom: 10, fontWeight: '600' },
  list: { flex: 1 },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  listContent: { paddingHorizontal: 10, paddingBottom: 24 },
  gridRow: { gap: 8, marginBottom: 8, alignItems: 'stretch' },
  locationChipRow: { paddingHorizontal: 12, paddingBottom: 8, gap: 8 },
  locationChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
  },
  locationChipActive: { borderColor: '#38bdf8', backgroundColor: 'rgba(56, 189, 248, 0.15)' },
  locationChipText: { color: theme.textMuted, fontWeight: '700', fontSize: 13 },
  locationChipTextActive: { color: '#38bdf8' },
  gridCard: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    maxWidth: '48%',
    minWidth: 0,
    height: 348,
    overflow: 'hidden',
    backgroundColor: theme.surface,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
  },
  cardPressed: { opacity: 0.92 },
  cardPress: { flex: 1, padding: 6, paddingBottom: 4, justifyContent: 'space-between' },
  cardBody: { flexShrink: 1 },
  cardDims: { color: theme.textMuted, fontSize: 11, marginTop: 2, minHeight: 15 },
  cardVol: { color: theme.textMuted, fontSize: 11, marginTop: 2, minHeight: 15 },
  cardUom: { color: '#38bdf8', fontSize: 11, fontWeight: '700', marginTop: 2, minHeight: 15 },
  thumbWrap: { position: 'relative' },
  thumb: { width: '100%', aspectRatio: 1, borderRadius: 8, backgroundColor: '#ffffff' },
  thumbEmpty: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 8,
    backgroundColor: theme.surface,
  },
  cardTitle: { color: theme.text, fontSize: 13, fontWeight: '700', marginTop: 6 },
  cardSku: { color: theme.textMuted, fontSize: 11, marginTop: 1, minHeight: 15 },
  qtyFooter: {
    marginTop: 4,
    paddingTop: 4,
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
  qtyTotal: { marginTop: 6 },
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
  stockActionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 },
  stepBtn: { width: 40, height: 36, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  stepBtnMinus: { backgroundColor: '#334155' },
  stepBtnPlus: { backgroundColor: theme.primary },
  stepBtnMinusText: { color: '#f8fafc', fontSize: 22, fontWeight: '800' },
  stepBtnPlusText: { color: '#0f172a', fontSize: 22, fontWeight: '800' },
  qtyInput: {
    flex: 1,
    maxWidth: 88,
    backgroundColor: theme.bg,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 8,
    color: theme.text,
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
    paddingVertical: 6,
  },
  btnDisabled: { opacity: 0.45 },
  closeBtn: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#334155',
    alignItems: 'center',
  },
  closeBtnText: { color: '#f8fafc', fontWeight: '700' },
});
