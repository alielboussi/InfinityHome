import { memo, useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import { kiosk } from '../components/kioskStyles';
import { kioskScreenEdgesSafe } from '../lib/kioskLayout';
import { tUi, textForDisplay } from '../lib/productionKioskI18n';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { warehouseMobileRequest } from '../shared/warehouseMobileApi';
import { printGroupsFromQuoteLines } from '../lib/warehouseOrderPrintGroups.js';
import { DeliveryDestinationBadges } from '../shared/quoteProductionOrderUi';
import JobHandoffTrailInlay from '../shared/components/JobHandoffTrailInlay';

async function openStagedDelivery(navigation, row) {
  const session = await warehouseMobileRequest('delivery-session-open', {});
  const qty = Math.max(1, Number(row.quantity) || 1);
  const now = new Date().toISOString();
  const quoteLines = Array.isArray(row.lines) ? row.lines.filter((line) => String(line?.name || '').trim()) : [];
  const groups = [{
    assembly_id: row.assembly_id,
    units: qty,
    assembly_name: row.assembly_name || row.assembly_id,
    quote_id: row.quote_id || null,
    quote_number: row.quote_number || null,
    production_job_id: row.production_job_id || null,
    finished_driver_checked: true,
    finished_driver_checked_at: now,
  }];
  const quoteLabel = String(row.quote_number || '').trim();
  const looksLikeUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(quoteLabel);
  const printNoteNumber = (!quoteLabel || looksLikeUuid)
    ? String(session.delivery_number || '').trim()
    : quoteLabel;
  const printGroups = printGroupsFromQuoteLines(quoteLines.length
    ? quoteLines
    : (String(row.assembly_name || '').trim() && String(row.assembly_name) !== String(row.assembly_id)
      ? [{ name: row.assembly_name, quantity: qty }]
      : []));
  navigation.navigate('KitweSendSignature', {
    sessionId: session.session_id,
    deliveryNumber: session.delivery_number,
    printNoteNumber: printNoteNumber || session.delivery_number,
    groups,
    printGroups,
    queueKind: 'order',
    documentKind: 'order_delivery',
    customerName: row.customer_name || '',
    customerPhone: row.customer_phone || '',
  });
}

const DeliveryOrderQueueRow = memo(function DeliveryOrderQueueRow({
  item,
  locale,
  textAlign,
  busyId,
  onDeliver,
  tUi,
}) {
  const busyKey = item.production_job_id || item.quote_id || item.assembly_id;
  return (
    <View style={kiosk.card}>
      <DeliveryDestinationBadges row={item} textAlign={textAlign} tUi={tUi} locale={locale} />
      <Text style={[styles.awaitingChip, { textAlign }]}>{tUi('deliveryStatus_completedAwaiting', locale)}</Text>
      {Array.isArray(item.lines) && item.lines.length ? (
        item.lines.map((line, idx) => (
          <Text key={`${line.name}-${idx}`} style={[kiosk.metaLine, { textAlign }]}>
            {textForDisplay(line.name, '—')} × {Math.max(1, Number(line.quantity) || 1)}
          </Text>
        ))
      ) : (
        <Text style={[kiosk.metaLine, { textAlign }]}>
          {textForDisplay(item.assembly_name, '—')} × {item.quantity}
        </Text>
      )}
      {item.customer_name ? (
        <Text style={[kiosk.hint, { textAlign }]}>{textForDisplay(item.customer_name, '')}</Text>
      ) : null}
      {item.department ? (
        <Text style={[kiosk.hint, { textAlign }]}>{String(item.department).toUpperCase()}</Text>
      ) : null}
      {item.quote_number ? (
        <Text style={[kiosk.hint, { textAlign }]}>{textForDisplay(item.quote_number, '')}</Text>
      ) : null}
      <Text style={[kiosk.hint, { textAlign }]}>
        {tUi('cardSentBy', locale)}: {textForDisplay(item.queued_by_alias, '—')}
      </Text>
      <JobHandoffTrailInlay row={item} locale={locale} tUi={tUi} textAlign={textAlign} />
      <Pressable
        style={kiosk.btnPrimaryBlock}
        disabled={busyId === busyKey}
        onPress={() => onDeliver(item)}
      >
        <Text style={kiosk.btnPrimaryBlockText}>{tUi('deliveryOrderDeliverBtn', locale)}</Text>
      </Pressable>
    </View>
  );
});

export default function DeliveryOrderQueueScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await warehouseMobileRequest('delivery-production-queue-list', {});
      setRows(res?.orders || []);
    } catch (err) {
      setError(err?.message || 'Load failed');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const onDeliver = useCallback(async (row) => {
    const busyKey = row.production_job_id || row.quote_id || row.assembly_id;
    setBusyId(busyKey);
    try {
      await openStagedDelivery(navigation, row);
    } catch (err) {
      setError(err?.message || tUi('deliverySubmitFailed', locale));
    } finally {
      setBusyId('');
    }
  }, [navigation, locale]);

  const rowKey = useCallback(
    (item) => `${item.assembly_id}-${item.production_job_id || ''}-${item.quote_id || ''}`,
    [],
  );

  const renderRow = useCallback(
    ({ item }) => (
      <DeliveryOrderQueueRow
        item={item}
        locale={locale}
        textAlign={textAlign}
        busyId={busyId}
        onDeliver={onDeliver}
        tUi={tUi}
      />
    ),
    [locale, textAlign, busyId, onDeliver],
  );

  return (
    <View style={[kiosk.screen, kioskScreenEdgesSafe(insets, 8), styles.root]}>
      <ProductionKioskTopBar
        title={tUi('dashDeliveryOrders', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      <Pressable style={kiosk.backBtn} onPress={() => navigation.goBack()}>
        <Text style={kiosk.backText}>{tUi('back', locale)}</Text>
      </Pressable>
      {error ? <Text style={[kiosk.noticeErr, { textAlign }]}>{error}</Text> : null}
      {loading ? (
        <ActivityIndicator style={{ marginTop: 24 }} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={rowKey}
          renderItem={renderRow}
          contentContainerStyle={styles.list}
          initialNumToRender={8}
          maxToRenderPerBatch={8}
          windowSize={9}
          removeClippedSubviews
          ListEmptyComponent={<Text style={[kiosk.hint, { textAlign }]}>{tUi('deliveryOrderQueueEmpty', locale)}</Text>}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  list: { padding: 12, paddingBottom: 32, gap: 12 },
  awaitingChip: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400e',
    marginBottom: 6,
  },
});