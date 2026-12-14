import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { theme } from '../theme';
import { repairInboxCustomerLabel } from '../lib/productionInboxKinds';
import { WorkshopRepairKindBadge } from './WorkshopInboxKindBadges';
import { isCompletedAwaitingDelivery } from '../lib/deliveryAdminDisplayStatus';

function returnCardTitle(row) {
  const meta = row?.metadata || {};
  const total = Number(meta.batch_line_count) || 0;
  const index = Number(meta.batch_line_index) || 0;
  if (total > 1 && index > 0) {
    return `${row.return_number} · unit ${index}/${total}`;
  }
  return row.return_number;
}

export default function WorkshopRepairInboxCard({
  row,
  locale,
  textAlign,
  busy,
  onPlay,
  onStop,
  onMaterials,
  tUi,
  textForDisplay,
}) {
  const display = typeof textForDisplay === 'function' ? textForDisplay : (v) => String(v ?? '');
  const status = row.status;
  const timerStatus = String(row.timer_status || 'ready').toLowerCase();
  const isSubmitted = status === 'submitted';
  const isPaused = timerStatus === 'paused';
  const canPlay = isSubmitted || isPaused;
  const inRepair = status === 'in_progress';
  const canMaterials = isSubmitted || inRepair;
  const awaitingDelivery = isCompletedAwaitingDelivery(row);
  const customerLabel = repairInboxCustomerLabel(row, tUi, locale);

  return (
    <View style={styles.card}>
      <WorkshopRepairKindBadge locale={locale} textAlign={textAlign} tUi={tUi} />
      <Text style={[styles.title, { textAlign }]}>{returnCardTitle(row)}</Text>
      {awaitingDelivery ? (
        <Text style={[styles.awaitingChip, { textAlign }]}>
          {tUi('deliveryStatus_completedAwaiting', locale)}
        </Text>
      ) : null}
      {isSubmitted ? (
        <Text style={[styles.workflowStatus, { textAlign }]}>
          {tUi('returnRepairAwaitingStart', locale)}
        </Text>
      ) : null}
      {inRepair ? (
        <Text style={[styles.workflowStatus, { textAlign }]}>
          {tUi('returnRepairInProgress', locale)}
        </Text>
      ) : null}
      <Text style={[styles.customerName, { textAlign }]}>{customerLabel}</Text>
      <Text style={[styles.product, { textAlign }]}>
        {display(row.assembly_name, '—')} × {row.quantity}
      </Text>
      <Text style={[styles.meta, { textAlign }]}>
        {tUi('returnReason', locale)}: {row.reason}
      </Text>
      {row.customer_phone ? (
        <Text style={[styles.meta, { textAlign }]}>{row.customer_phone}</Text>
      ) : null}
      <View style={styles.iconRow}>
        {canPlay ? (
          <Pressable
            style={styles.iconBtn}
            disabled={busy}
            onPress={() => onPlay(row)}
            accessibilityLabel={tUi('returnAccept', locale)}
          >
            <MaterialCommunityIcons name="play-circle" size={52} color={theme.primary} />
          </Pressable>
        ) : null}
        {canMaterials ? (
          <Pressable
            style={styles.iconBtn}
            disabled={busy}
            onPress={() => onMaterials?.(row)}
            accessibilityLabel={tUi('quoteOrderMaterials', locale)}
          >
            <MaterialCommunityIcons name="wrench" size={48} color={theme.primary} />
          </Pressable>
        ) : null}
        {inRepair ? (
          <Pressable
            style={styles.iconBtn}
            disabled={busy}
            onPress={() => onStop(row)}
            accessibilityLabel={tUi('returnComplete', locale)}
          >
            <MaterialCommunityIcons name="stop-circle" size={52} color={theme.danger} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginBottom: 12,
    padding: 14,
    borderRadius: 12,
    backgroundColor: theme.surface,
    borderWidth: 1,
    borderColor: theme.border,
  },
  title: { fontSize: 16, fontWeight: '800', color: theme.primary, marginBottom: 4 },
  customerName: { fontSize: 17, fontWeight: '700', color: theme.text, marginBottom: 4 },
  product: { fontSize: 15, fontWeight: '600', color: theme.text, marginBottom: 4 },
  meta: { fontSize: 13, color: theme.muted, marginBottom: 4 },
  awaitingChip: {
    fontSize: 13,
    fontWeight: '700',
    color: '#92400e',
    marginBottom: 6,
  },
  workflowStatus: {
    fontSize: 13,
    fontWeight: '700',
    color: theme.primary,
    marginBottom: 8,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    marginTop: 4,
  },
  iconBtn: { padding: 4 },
});