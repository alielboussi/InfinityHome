import { useCallback, useMemo, useRef, useState } from 'react';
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
import { useFocusEffect } from '@react-navigation/native';
import { useSharedMobileAccessGrant, useSharedMobileAccessUserEmail } from '../shared/MobileAccessGrantContext';
import { isCatalogPageLabelPrintAllowed } from '../shared/mobileAccessManifest';
import CatalogLabelPrintModal, { CatalogLabelPrintIconButton } from '../shared/CatalogLabelPrintModal';
import { buildPacketAssemblyAssignments } from '../shared/warehousePacketGrouping';
import { warehouseMobileRequest } from '../shared/warehouseMobileApi';
import { useWarehouseCatalog } from '../shared/WarehouseCatalogContext';
import { catalogStockMaps } from '../shared/warehouseCatalogStockMaps';
import {
  expandWarehouseSkuMatchKeys,
  normalizeWarehousePacketScan,
  normalizeWarehouseWedgeScanInput,
} from '../shared/warehouseScanResolver';
import {
  useKeepSoftKeyboardOnScanSubmit,
  wedgeAwareTextChange,
} from '../shared/useKeepSoftKeyboardOnScanSubmit';
import { theme } from '../shared/theme';
import {
  assemblyDimsDraftFromItem,
  formatAssemblyDimensions,
  formatAssemblyVolumeLine,
} from '../shared/warehouseAssemblySpecs';
import { flattenPacketDimensions } from '../shared/warehousePacketDimensions';
import { sumFarmProductsStockVolumeM3 } from '../shared/farmWarehouseFootprint';
import FarmWarehouseFootprintPanel from '../shared/components/FarmWarehouseFootprintPanel';
import CatalogUniformThumb from '../shared/CatalogUniformThumb';
import { CATALOG_LIST_PERF } from '../shared/catalogListPerf';

function formatQty(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '0';
  return String(Math.max(0, Math.floor(n)));
}

function qtyLineStyle(qty) {
  return Number(qty) > 0 ? styles.qtyPositive : styles.qtyZero;
}

export default function PacketsCatalogScreen({ navigation }) {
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
  const canPrintLabel = isCatalogPageLabelPrintAllowed(grant, 'warehouse_packets', userEmail);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [labelPrintItem, setLabelPrintItem] = useState(null);
  const [inlayPacket, setInlayPacket] = useState(null);
  const [dimsDraftById, setDimsDraftById] = useState({});
  const [dimBusyId, setDimBusyId] = useState('');
  const searchRef = useRef(null);
  const { keepFocusAfterSubmit, stripScanTerminator } = useKeepSoftKeyboardOnScanSubmit(searchRef);

  useFocusEffect(
    useCallback(() => {
      ensureFresh({ fullPackets: true });
    }, [ensureFresh]),
  );

  const warehouseLocationId = catalog?.warehouseLocationId;
  const warehouseLabel = catalog?.warehouseLocationName || 'Floor 1';

  const packetAssignments = useMemo(
    () => buildPacketAssemblyAssignments(
      catalog?.assemblyPackets,
      catalog?.packets,
      catalog?.assemblies,
    ),
    [catalog],
  );

  const packetIsAssigned = useCallback(
    (packetId) => (packetAssignments.get(String(packetId)) || []).length > 0,
    [packetAssignments],
  );

  const assemblyFinishedQty = useMemo(
    () => catalogStockMaps(catalog).assemblyWarehouseQty,
    [catalog],
  );

  const packetOnHand = useCallback((packet) => {
    const id = String(packet?.id || '');
    return Math.max(0, Math.floor(Number(catalog?.packetWarehouseQty?.[id] ?? 0) || 0));
  }, [catalog?.packetWarehouseQty]);

  const packetVolumeTotals = useMemo(() => {
    const list = (catalog?.packets || []).map(flattenPacketDimensions);
    return sumFarmProductsStockVolumeM3(list, {
      resolveLocQty: (item) => packetOnHand(item),
      peers: list,
    });
  }, [catalog?.packets, packetOnHand]);

  const filteredPackets = useMemo(() => {
    const list = catalog?.packets || [];
    const raw = search.trim();
    if (!raw) {
      return list.sort((a, b) => {
        const aAssigned = packetIsAssigned(a.id) ? 0 : 1;
        const bAssigned = packetIsAssigned(b.id) ? 0 : 1;
        if (aAssigned !== bAssigned) return aAssigned - bAssigned;
        return String(a.sku || '').localeCompare(String(b.sku || ''));
      });
    }
    const qLower = raw.toLowerCase();
    const qKeys = expandWarehouseSkuMatchKeys(normalizeWarehousePacketScan(raw));
    return list.filter((p) => {
      if (String(p.name || '').toLowerCase().includes(qLower)) return true;
      if (String(p.sku || '').toLowerCase().includes(qLower)) return true;
      const stored = expandWarehouseSkuMatchKeys(normalizeWarehousePacketScan(p.sku));
      for (const k of qKeys) {
        if (k && stored.has(k)) return true;
      }
      const products = packetAssignments.get(String(p.id)) || [];
      const productHay = products.map((pr) => `${pr.name} ${pr.family_sku}`).join(' ').toLowerCase();
      if (productHay.includes(qLower)) return true;
      return false;
    }).sort((a, b) => {
      const aAssigned = packetIsAssigned(a.id) ? 0 : 1;
      const bAssigned = packetIsAssigned(b.id) ? 0 : 1;
      if (aAssigned !== bAssigned) return aAssigned - bAssigned;
      return String(a.sku || '').localeCompare(String(b.sku || ''));
    });
  }, [catalog?.packets, search, packetIsAssigned, packetAssignments]);

  const inlayLive = useMemo(() => {
    if (!inlayPacket?.id) return null;
    const row = (catalog?.packets || []).find((p) => String(p.id) === String(inlayPacket.id));
    return flattenPacketDimensions(row || inlayPacket);
  }, [catalog?.packets, inlayPacket]);

  const openInlay = (packet) => {
    if (!packet?.id) return;
    const host = flattenPacketDimensions(packet);
    const aid = String(packet.id);
    setDimsDraftById((prev) => (
      prev[aid] ? prev : { ...prev, [aid]: assemblyDimsDraftFromItem(host) }
    ));
    setInlayPacket(host);
  };

  const closeInlay = () => {
    if (dimBusyId) return;
    setInlayPacket(null);
  };

  const saveInlayDimensions = async (packet) => {
    const id = String(packet?.id || '').trim();
    if (!id || dimBusyId || !warehouseLocationId) return;
    const host = flattenPacketDimensions(packet);
    const draft = dimsDraftById[id] || assemblyDimsDraftFromItem(host);
    setDimBusyId(id);
    try {
      const res = await warehouseMobileRequest('packet-update', {
        packet_id: id,
        sku: packet.sku,
        name: packet.name,
        packet_number: packet.packet_number,
        qty_per_unit: packet.qty_per_unit,
        warehouse_location_id: warehouseLocationId,
        dim_length: draft.dim_length === '' ? null : draft.dim_length,
        dim_width: draft.dim_width === '' ? null : draft.dim_width,
        dim_height: draft.dim_height === '' ? null : draft.dim_height,
      });
      const saved = flattenPacketDimensions(res?.packet || {
        ...host,
        dim_length: draft.dim_length,
        dim_width: draft.dim_width,
        dim_height: draft.dim_height,
      });
      patchCatalog({
        packets: (catalog?.packets || []).map((row) => (
          String(row.id) === id ? { ...row, ...saved } : row
        )),
      });
      setInlayPacket(saved);
      setDimsDraftById((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
    } catch (e) {
      Alert.alert('Dimensions not saved', e?.message || 'Could not save packet dimensions.');
    } finally {
      setDimBusyId('');
    }
  };

  const renderItem = ({ item: packet }) => {
    const id = String(packet.id);
    const dimHost = flattenPacketDimensions(packet);
    const onHand = packetOnHand(packet);
    const dimLine = formatAssemblyDimensions(dimHost);
    const volLine = dimLine ? formatAssemblyVolumeLine(dimHost, onHand) : '';
    return (
      <View style={styles.gridCard}>
        <View style={styles.cardPress}>
          <View style={styles.cardBody}>
            <View style={styles.thumbWrap}>
              <Pressable onPress={() => openInlay(packet)}>
                <CatalogUniformThumb uri="" />
              </Pressable>
              {canPrintLabel ? (
                <View style={styles.printFab} pointerEvents="box-none">
                  <CatalogLabelPrintIconButton
                    onPress={() => setLabelPrintItem({
                      name: packet.name,
                      sku: packet.sku,
                      defaultCopies: Math.max(1, onHand),
                      boxLine: Math.max(1, Math.floor(Number(packet.qty_per_unit) || 0)) > 0
                        ? `${Math.max(1, Math.floor(Number(packet.qty_per_unit) || 1))} / product`
                        : '',
                      dimLength: dimHost.dim_length,
                      dimWidth: dimHost.dim_width,
                      dimHeight: dimHost.dim_height,
                    })}
                  />
                </View>
              ) : null}
            </View>
            <Pressable onPress={() => openInlay(packet)}>
            <Text style={styles.cardTitle} numberOfLines={2}>{packet.name}</Text>
            <Text style={styles.cardSku} numberOfLines={1}>{packet.sku || '—'}</Text>
            <Text style={styles.cardDims} numberOfLines={1}>{dimLine || ' '}</Text>
            <Text style={styles.cardVol} numberOfLines={1}>{volLine || ' '}</Text>
            </Pressable>
          </View>
          <Pressable onPress={() => openInlay(packet)}>
          <View style={styles.qtyFooter}>
            <Text style={[styles.qtyLine, qtyLineStyle(onHand)]} numberOfLines={1}>
              Cartons Qty {formatQty(onHand)}
            </Text>
          </View>
          </Pressable>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.topToolbar}>
        <View style={styles.searchRow}>
          <TextInput
            ref={searchRef}
            style={styles.searchInput}
            placeholder="Search packet SKU or name…"
            placeholderTextColor={theme.textMuted}
            value={search}
            onChangeText={wedgeAwareTextChange(setSearch, {
              stripScanTerminator,
              keepFocusAfterSubmit,
              normalize: (v) => normalizeWarehouseWedgeScanInput(v, 'packet'),
            })}
            autoCapitalize="none"
            autoCorrect={false}
            blurOnSubmit={false}
            returnKeyType="search"
          />
        </View>
      </View>
      {error || catalogError ? (
        <Text style={styles.error}>{error || catalogError}</Text>
      ) : null}
      {initialLoading && !catalog ? (
        <ActivityIndicator color="#38bdf8" style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={filteredPackets}
          extraData={catalog?.packetWarehouseQty}
          keyExtractor={(item) => String(item.id)}
          renderItem={renderItem}
          numColumns={2}
          columnWrapperStyle={styles.gridRow}
          contentContainerStyle={filteredPackets.length === 0 ? styles.listEmpty : styles.listContent}
          ListHeaderComponent={(
            <FarmWarehouseFootprintPanel
              title="Packets"
              hideDimensions
              stockM3={packetVolumeTotals.stockM3}
              capacityM3={null}
              linesMissingDims={packetVolumeTotals.linesMissingDims}
            />
          )}
          keyboardShouldPersistTaps="always"
          automaticallyAdjustKeyboardInsets
          refreshing={refreshing}
          onRefresh={() => refresh({ force: true, background: true, fullPackets: true })}
          {...CATALOG_LIST_PERF}
          ListEmptyComponent={
            <Text style={styles.empty}>
              {search.trim()
                ? 'No packets match this search.'
                : 'No packets yet.'}
            </Text>
          }
        />
      )}

      <Modal visible={Boolean(inlayLive)} transparent animationType="fade" onRequestClose={closeInlay}>
        <View style={styles.inlayBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeInlay} accessibilityLabel="Close packet" />
          <View style={styles.inlayCard}>
            <Text style={styles.inlayTitle}>{inlayLive?.name || 'Packet'}</Text>
            <Text style={styles.inlaySub}>
              Carton dimensions (cm) for this packet. Total packets volume is every carton on {warehouseLabel}.
            </Text>
            {inlayLive ? (() => {
              const id = String(inlayLive.id);
              const dimDraft = dimsDraftById[id] || assemblyDimsDraftFromItem(inlayLive);
              const isDimBusy = dimBusyId === id;
              const onHand = packetOnHand(inlayLive);
              const products = packetAssignments.get(id) || [];
              const thisVol = formatAssemblyVolumeLine(inlayLive, onHand);
              return (
                <ScrollView style={styles.inlayScroll} keyboardShouldPersistTaps="handled">
                  {inlayLive.sku ? <Text style={styles.inlaySku}>{inlayLive.sku}</Text> : null}
                  <Text style={styles.routeHint}>Dimensions (cm)</Text>
                  <View style={styles.dimEditRow}>
                    <Text style={styles.dimLabel}>L</Text>
                    <TextInput
                      style={styles.dimInput}
                      keyboardType="decimal-pad"
                      value={dimDraft.dim_length}
                      editable={!isDimBusy}
                      placeholder="—"
                      placeholderTextColor={theme.textMuted}
                      onChangeText={(txt) =>
                        setDimsDraftById((prev) => ({
                          ...prev,
                          [id]: { ...dimDraft, dim_length: txt.replace(/[^0-9.]/g, '') },
                        }))
                      }
                    />
                    <Text style={styles.dimSep}>×</Text>
                    <Text style={styles.dimLabel}>W</Text>
                    <TextInput
                      style={styles.dimInput}
                      keyboardType="decimal-pad"
                      value={dimDraft.dim_width}
                      editable={!isDimBusy}
                      placeholder="—"
                      placeholderTextColor={theme.textMuted}
                      onChangeText={(txt) =>
                        setDimsDraftById((prev) => ({
                          ...prev,
                          [id]: { ...dimDraft, dim_width: txt.replace(/[^0-9.]/g, '') },
                        }))
                      }
                    />
                    <Text style={styles.dimSep}>×</Text>
                    <Text style={styles.dimLabel}>H</Text>
                    <TextInput
                      style={styles.dimInput}
                      keyboardType="decimal-pad"
                      value={dimDraft.dim_height}
                      editable={!isDimBusy}
                      placeholder="—"
                      placeholderTextColor={theme.textMuted}
                      onChangeText={(txt) =>
                        setDimsDraftById((prev) => ({
                          ...prev,
                          [id]: { ...dimDraft, dim_height: txt.replace(/[^0-9.]/g, '') },
                        }))
                      }
                    />
                    <Text style={styles.dimUnit}>cm</Text>
                    <Pressable
                      style={styles.catalogSave}
                      disabled={Boolean(dimBusyId)}
                      onPress={() => saveInlayDimensions(inlayLive)}
                    >
                      <Text style={styles.catalogSaveText}>{isDimBusy ? '…' : 'Save'}</Text>
                    </Pressable>
                  </View>
                  <Text style={styles.routeHint}>
                    {thisVol || 'This packet volume (m³) —'}
                  </Text>
                  <Text style={styles.routeHint}>
                    All packets {packetVolumeTotals.stockM3.toLocaleString('en-US', { maximumFractionDigits: 2 })} m³
                    {packetVolumeTotals.linesMissingDims
                      ? ` · ${packetVolumeTotals.linesMissingDims} without dims`
                      : ''}
                  </Text>
                  <View style={styles.roomRow}>
                    <View style={styles.roomHead}>
                      <Text style={styles.roomName}>Cartons on hand</Text>
                      <Text style={[styles.roomQty, qtyLineStyle(onHand)]}>{formatQty(onHand)}</Text>
                    </View>
                  </View>
                  {products.length ? (
                    <View style={styles.roomRow}>
                      <Text style={styles.routeHint}>Linked products ({warehouseLabel})</Text>
                      {products.map((a) => (
                        <Text key={a.id} style={styles.productLine} numberOfLines={2}>
                          {a.name}
                          <Text style={styles.productUnits}>
                            {' '}· {formatQty(assemblyFinishedQty[String(a.id)])} units
                          </Text>
                        </Text>
                      ))}
                    </View>
                  ) : (
                    <Text style={styles.unassigned}>Unassigned — qty is carton on-hand only</Text>
                  )}
                  <Pressable
                    style={styles.editPacketBtn}
                    onPress={() => {
                      closeInlay();
                      navigation.navigate('PacketForm', {
                        prefill: {
                          id: inlayLive.id,
                          sku: inlayLive.sku,
                          name: inlayLive.name,
                          packet_number: inlayLive.packet_number,
                          qty_per_unit: inlayLive.qty_per_unit,
                          dim_length: dimDraft.dim_length,
                          dim_width: dimDraft.dim_width,
                          dim_height: dimDraft.dim_height,
                        },
                        warehouseLocationId,
                      });
                    }}
                  >
                    <Text style={styles.editPacketBtnText}>Edit packet</Text>
                  </Pressable>
                </ScrollView>
              );
            })() : null}
            <Pressable style={styles.inlayClose} onPress={closeInlay} disabled={Boolean(dimBusyId)}>
              <Text style={styles.inlayCloseText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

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
  topToolbar: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 4,
    backgroundColor: theme.bg,
  },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: theme.radiusSm,
    paddingHorizontal: theme.space.md,
    paddingVertical: 10,
    color: theme.text,
    fontSize: 15,
    backgroundColor: theme.surface,
  },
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
  listContent: { paddingHorizontal: 10, paddingBottom: 24 },
  listEmpty: { flexGrow: 1, paddingHorizontal: 10, paddingBottom: 24 },
  gridRow: { gap: 8, marginBottom: 8, alignItems: 'stretch' },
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
  cardPress: { flex: 1, padding: 8, paddingBottom: 6, justifyContent: 'space-between' },
  cardBody: { flexGrow: 1, flexShrink: 1, minHeight: 0 },
  thumbWrap: { position: 'relative', overflow: 'hidden', borderRadius: 8 },
  printFab: { position: 'absolute', top: 8, left: 8, zIndex: 2 },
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
  cardDims: { color: theme.textMuted, fontSize: 11, marginTop: 2, minHeight: 15 },
  cardVol: { color: theme.textMuted, fontSize: 11, marginTop: 2, minHeight: 15 },
  qtyFooter: {
    marginTop: 4,
    paddingTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  qtyLine: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '800',
    textAlign: 'center',
    width: '100%',
  },
  qtyPositive: { color: '#069506' },
  qtyZero: { color: '#B30707' },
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
  inlaySku: { fontSize: 12, color: theme.textMuted, marginTop: 2 },
  routeHint: { color: theme.textMuted, fontSize: 12, fontWeight: '700', marginTop: 8 },
  dimEditRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
  },
  dimLabel: { fontSize: 12, fontWeight: '700', color: theme.textMuted },
  dimSep: { fontSize: 14, color: theme.textMuted },
  dimUnit: { fontSize: 12, color: theme.textMuted, marginRight: 4 },
  dimInput: {
    width: 52,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 6,
    color: theme.text,
    fontSize: 14,
    textAlign: 'center',
    paddingVertical: 6,
    paddingHorizontal: 4,
  },
  catalogSave: {
    backgroundColor: theme.primary,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  catalogSaveText: { color: '#0f172a', fontWeight: '800', fontSize: 12 },
  roomRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: theme.border,
    paddingVertical: 10,
  },
  roomHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roomName: { color: theme.text, fontWeight: '700', fontSize: 15 },
  roomQty: { fontSize: 16, fontWeight: '800' },
  productLine: { color: '#cbd5e1', fontSize: 13, marginTop: 4 },
  productUnits: { color: '#7dd3fc', fontWeight: '700' },
  unassigned: { color: theme.textDim, fontSize: 12, marginTop: 10, fontStyle: 'italic' },
  editPacketBtn: {
    marginTop: 12,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.primary,
    alignItems: 'center',
  },
  editPacketBtnText: { color: '#93c5fd', fontWeight: '700' },
  inlayClose: {
    marginTop: 12,
    paddingVertical: 12,
    borderRadius: 8,
    backgroundColor: '#334155',
    alignItems: 'center',
  },
  inlayCloseText: { color: '#f8fafc', fontWeight: '700' },
  error: { color: theme.danger, paddingHorizontal: 12, marginBottom: 8 },
  empty: { color: theme.textDim, textAlign: 'center', marginTop: 32 },
});
