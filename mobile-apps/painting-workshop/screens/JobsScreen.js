import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  InteractionManager,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import { kiosk, KIOSK_ICON_BLUE_ON_DARK } from '../components/kioskStyles';
import { kioskScreenEdgesSafe } from '../lib/kioskLayout';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { isJobAwaitingDelivery } from '../shared/lib/deliveryAdminDisplayStatus';
import { tUi, textForDisplay } from '../lib/productionKioskI18n';
import ProductionPressableHint from '../lib/ProductionPressableHint';
import {
  fetchPaintingProductionJobs,
  fetchPaintingReturnOrders,
  finishPaintingProductionJob,
  resumePaintingProductionJob,
  setPaintingProductionJobPhase,
  setPaintingProductionJobUnitsCompleted,
} from '../services/paintingApi';
import { warehouseMobileRequest } from '../shared/warehouseMobileApi';
import ProductionJobMaterialsModal from '../components/ProductionJobMaterialsModal';
import { theme } from '../shared/theme';
import { resolveProductImageUrl } from '../shared/lusakaStock/formatPrice';
import JobMaterialsInlineList from '../shared/components/JobMaterialsInlineList';
import { subscribeProductionRefresh } from '../lib/productionRefreshBus';
import { RepairCard } from './WarehouseRepairsScreen';
import {
  mergeReturnOrderRow,
  optimisticReturnTimerRow,
} from '../shared/lib/repairReturnQueueUi';
import {
  mergeJobInList,
  optimisticResumeJobPatch,
  optimisticSetUnitsCompletedPatch,
  serverJobPatchFromResponse,
} from '../shared/lib/productionJobTimerOptimistic';
import JobCompletedUnitsRow from '../shared/components/JobCompletedUnitsRow';
import { alertProductionFinishDisposition } from '../shared/lib/productionFinishDispositionAlert';
import ConfirmTypeOkModal from '../shared/components/ConfirmTypeOkModal';
import { QuoteProductionLineExtras, QuoteProductionOrderBadges } from '../shared/quoteProductionOrderUi';
import { formatQuoteLineQtyLabel } from '../shared/quoteArabicTranslate';
import { WorkshopJobInboxBadges } from '../shared/components/WorkshopInboxKindBadges';
import ProductionProductImagePreviewModal from '../shared/components/ProductionProductImagePreviewModal';

function resolvePaintingJobImage(job) {
  const fromQuote = Boolean(String(job?.carpentry_quote_id || job?.quote_id || '').trim());
  const quoteImg = String(job?.quote_line_image_url || job?.metadata?.quote_line_image_url || '').trim();
  if (fromQuote && quoteImg) return resolveProductImageUrl(quoteImg);
  if (fromQuote && !quoteImg) return '';
  const invSource = String(job?.inventory_source || '').trim().toLowerCase();
  const raw = invSource === 'floor1'
    ? String(job?.image_url || '').trim()
    : String(job?.floor2_image_url || job?.image_url || '').trim();
  return raw ? resolveProductImageUrl(raw) : '';
}

function JobCard({
  job,
  locale,
  textAlign,
  busy,
  timerLocked,
  unitBusy,
  onPlay,
  onFinish,
  onMaterials,
  onSetUnitsCompleted,
  onSetPhase,
}) {
  const canPlay = job.status === 'ready' || job.status === 'paused';
  const isCompleted = job.status === 'completed';
  const startedOnce = job.status === 'running' || job.status === 'paused'
    || Boolean(job.painting_accepted_by_alias)
    || Boolean(job.metadata?.painting_accepted_by_alias);
  const paintPhase = startedOnce && job.painting_phase === 'finishing' ? 'finishing' : 'foundation';
  const qty = Math.max(1, Math.floor(Number(job.product_qty) || 1));
  const orderedQty = Math.max(0, Math.floor(Number(job.ordered_qty) || 0));
  const qtyLead = locale === 'ar'
    ? (formatQuoteLineQtyLabel(qty, '', locale) || String(qty))
    : String(qty);
  const savedCount = useMemo(() => {
    const raw = job.checked_unit_indexes || [];
    const arr = (Array.isArray(raw) ? raw : []).map((n) => Math.floor(Number(n))).filter((n) => n >= 1);
    return arr.length;
  }, [job.checked_unit_indexes]);
  const jobId = String(job.job_id || job.id);
  const fromQuote = Boolean(String(
    job.carpentry_quote_id
    || job.quote_id
    || job.metadata?.carpentry_quote_id
    || job.metadata?.quote_id
    || '',
  ).trim());
  const invSource = String(job.inventory_source || '').trim().toLowerCase();
  let sourceKey = 'paintingQueueBadgeFloor2';
  if (fromQuote) {
    sourceKey = invSource === 'floor1' ? 'paintingQueueBadgeCarpentryOrderFinished' : 'paintingQueueBadgeCarpentryOrder';
  }
  const thumb = resolvePaintingJobImage(job);
  const showJobPhoto = Boolean(thumb);
  const [previewOpen, setPreviewOpen] = useState(false);
  const sentBy = String(job.sent_by_alias || job.metadata?.sent_by_name || '').trim();
  const showroom = job.showroom_order === true;
  const customerName = String(job.customer_name || job.metadata?.customer_name || '').trim();
  const customerPhone = String(job.customer_phone || job.metadata?.customer_phone || '').trim();

  return (
    <ProductionPressableHint
      hintKey="hintJobCard"
      locale={locale}
      textAlign={textAlign}
      style={[kiosk.card, styles.jobCard]}
    >
      {fromQuote && String(job.quote_number || '').trim() ? (
        <Text style={styles.quoteBadgeRight}>{String(job.quote_number).trim()}</Text>
      ) : null}
      <QuoteProductionOrderBadges
        quote={job}
        textAlign={textAlign}
        tUi={tUi}
        locale={locale}
      />
      <WorkshopJobInboxBadges job={job} locale={locale} textAlign={textAlign} tUi={tUi} />
      <Text style={[styles.kindChip, { alignSelf: 'center', textAlign: 'center' }]}>
        {tUi(sourceKey, locale)}
      </Text>
      {showroom ? (
        <Text style={styles.jobTitleCenter}>{tUi('showroomOrderDetailLabel', locale)}</Text>
      ) : customerName ? (
        <>
          <Text style={styles.jobTitleCenter}>{textForDisplay(customerName, '—')}</Text>
          {customerPhone ? <Text style={styles.jobMetaCenter}>{customerPhone}</Text> : null}
        </>
      ) : null}
      <View style={styles.productRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.jobTitle, { textAlign }]}>
            {`${qtyLead} × ${textForDisplay(job.product_name, '—')}`}
          </Text>
          {job.product_sku ? (
            <Text style={[styles.jobMeta, { textAlign }]}>{textForDisplay(job.product_sku, '')}</Text>
          ) : null}
          {fromQuote && orderedQty > 0 && orderedQty !== qty ? (
            <Text style={[styles.jobMeta, { textAlign }]}>
              {`${tUi('paintingOrderQty', locale)}: ${orderedQty}`}
            </Text>
          ) : null}
          {fromQuote ? (
            <QuoteProductionLineExtras
              line={job.quote_line || job}
              route="carpentry"
              textAlign={textAlign}
              tUi={tUi}
              locale={locale}
            />
          ) : null}
        </View>
        {showJobPhoto ? (
          <Pressable onPress={() => setPreviewOpen(true)} accessibilityRole="imagebutton" accessibilityLabel="Enlarge photo">
            <Image source={{ uri: thumb }} style={styles.thumbInline} resizeMode="cover" />
          </Pressable>
        ) : null}
      </View>
      <ProductionProductImagePreviewModal
        visible={previewOpen}
        imageUrl={thumb}
        title={job.product_name || ''}
        onClose={() => setPreviewOpen(false)}
      />
      {sentBy ? (
        <Text style={[styles.jobMeta, { textAlign }]}>
          {tUi('paintingJobSentBy', locale)}: {textForDisplay(sentBy, '—')}
        </Text>
      ) : null}
      <Text style={[styles.statusChip, { marginBottom: 12 }]}>
        {isJobAwaitingDelivery(job)
          ? tUi('upholsteryJobStatus_completedAwaitingDelivery', locale)
          : tUi(`upholsteryJobStatus_${job.status}`, locale)}
      </Text>
      {!isCompleted ? (
        <View style={styles.phaseRow}>
          <Pressable
            disabled={busy || paintPhase === 'foundation'}
            onPress={() => onSetPhase?.(job, 'foundation')}
            style={[
              styles.phaseChip,
              paintPhase === 'foundation' ? styles.phaseChipOn : null,
            ]}
          >
            <Text style={styles.phaseChipText}>{tUi('paintingPhaseFoundation', locale)}</Text>
          </Pressable>
          <Pressable
            disabled={busy || !startedOnce || paintPhase === 'finishing'}
            onPress={() => onSetPhase?.(job, 'finishing')}
            style={[
              styles.phaseChip,
              paintPhase === 'finishing' ? styles.phaseChipOn : null,
            ]}
          >
            <Text style={styles.phaseChipText}>{tUi('paintingPhaseFinishing', locale)}</Text>
          </Pressable>
        </View>
      ) : null}

      {!isCompleted ? (
        <JobCompletedUnitsRow
          rowKey={jobId}
          productQty={qty}
          savedCount={savedCount}
          locale={locale}
          textAlign={textAlign}
          disabled={Boolean(unitBusy || busy)}
          tUi={tUi}
          onApply={onSetUnitsCompleted}
        />
      ) : null}

      <View style={styles.iconRow}>
        {canPlay ? (
          <ProductionPressableHint
            hintKey="hintJobPlay"
            locale={locale}
            textAlign={textAlign}
            disabled={busy || Boolean(timerLocked)}
            onPress={() => onPlay(job.job_id || job.id)}
            style={styles.iconBtn}
          >
            <MaterialCommunityIcons name="play-circle" size={52} color="#22c55e" />
            <Text style={styles.iconCaption}>{tUi('quoteOrderAcceptStart', locale)}</Text>
          </ProductionPressableHint>
        ) : null}
        {!isCompleted ? (
          <ProductionPressableHint
            hintKey="hintJobMaterials"
            locale={locale}
            textAlign={textAlign}
            disabled={busy}
            onPress={() => onMaterials?.(job)}
            style={styles.iconBtn}
          >
            <MaterialCommunityIcons name="wrench" size={48} color={KIOSK_ICON_BLUE_ON_DARK} />
          </ProductionPressableHint>
        ) : null}
        {startedOnce && !isCompleted ? (
        <ProductionPressableHint
          hintKey="hintJobFinish"
          locale={locale}
          textAlign={textAlign}
          disabled={busy}
          onPress={() => onFinish(job)}
          style={styles.iconBtn}
        >
            <MaterialCommunityIcons name="stop-circle" size={52} color={theme.danger} />
            <Text style={styles.iconCaption}>{tUi('quoteOrderEnd', locale)}</Text>
        </ProductionPressableHint>
        ) : null}
      </View>
      <Text style={[kiosk.hint, { textAlign }]}>{tUi('paintingJobControlsHint', locale)}</Text>
      <JobMaterialsInlineList
        lines={job.manual_material_lines}
        locale={locale}
        tUi={tUi}
        textAlign={textAlign}
        canEdit={!isCompleted}
        onEditMaterials={() => onMaterials?.(job)}
      />
    </ProductionPressableHint>
  );
}

function paintingInboxKey(job) {
  const q = String(job?.quote_number || job?.carpentry_quote_id || job?.quote_id || '').trim().toLowerCase();
  const name = String(job?.product_name || '').trim().toLowerCase();
  if (q && name) return `${q}::${name}`;
  return `id:${job?.job_id || job?.id || ''}`;
}

function paintingInboxRank(job) {
  const st = String(job?.status || '').trim().toLowerCase();
  const statusRank = st === 'running' ? 3 : st === 'paused' ? 2 : st === 'ready' ? 1 : 0;
  const t = Date.parse(job?.started_at || job?.created_at || 0) || 0;
  return statusRank * 1e15 + t;
}

function dedupePaintingJobs(jobs) {
  const map = new Map();
  for (const job of jobs || []) {
    const key = paintingInboxKey(job);
    const prev = map.get(key);
    if (!prev || paintingInboxRank(job) >= paintingInboxRank(prev)) map.set(key, job);
  }
  return [...map.values()];
}

function mergeQueueRows(jobs, returns) {
  const jobRows = dedupePaintingJobs(jobs).map((job) => ({
    kind: 'job',
    sortKey: `j:${job.job_id || job.id}`,
    job,
  }));
  const returnRows = (returns || []).map((row) => ({
    kind: 'return',
    sortKey: `r:${row.id}`,
    row,
  }));
  return [...returnRows, ...jobRows];
}

export default function JobsScreen({ navigation, route, allowed, accessHint, onRefreshAccess }) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const [loading, setLoading] = useState(true);
  const [jobs, setJobs] = useState([]);
  const [returns, setReturns] = useState([]);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState('');
  const [timerBusyId, setTimerBusyId] = useState('');
  const [unitBusyId, setUnitBusyId] = useState('');
  const timerOpsRef = useRef(new Set());
  const jobsSnapshotRef = useRef([]);
  const [materialsJob, setMaterialsJob] = useState(null);
  const [repairMaterials, setRepairMaterials] = useState(null);
  const [finishConfirmJob, setFinishConfirmJob] = useState(null);

  const listData = useMemo(() => mergeQueueRows(jobs, returns), [jobs, returns]);

  const loadQueue = useCallback(async ({ showLoading = true } = {}) => {
    if (!allowed) {
      setJobs([]);
      setReturns([]);
      setLoading(false);
      return;
    }
    if (showLoading) setLoading(true);
    setError('');
    try {
      const [jobList, returnList] = await Promise.all([
        fetchPaintingProductionJobs({ activeOnly: true }),
        fetchPaintingReturnOrders(),
      ]);
      setJobs(Array.isArray(jobList) ? jobList : []);
      setReturns(Array.isArray(returnList) ? returnList : []);
    } catch (e) {
      setError(e?.message || 'Load failed');
      setJobs([]);
      setReturns([]);
    } finally {
      setLoading(false);
    }
  }, [allowed]);

  useFocusEffect(
    useCallback(() => {
      const hasCached = listData.length > 0;
      loadQueue({ showLoading: !hasCached });
    }, [loadQueue, listData.length]),
  );

  useEffect(() => subscribeProductionRefresh(() => loadQueue({ showLoading: false })), [loadQueue]);

  const wrapJobBusy = async (jobId, fn) => {
    setBusyId(`job:${jobId}`);
    try {
      await fn();
      await loadQueue();
    } catch (e) {
      Alert.alert(tUi('manufactureFailed', locale), e?.message || '');
    } finally {
      setBusyId('');
    }
  };

  const startPaintingJob = useCallback(async (jobId) => {
    const id = String(jobId || '').trim();
    if (!id || timerOpsRef.current.has(id)) return;

    let applied = false;
    setJobs((prev) => {
      const job = prev.find((j) => String(j.job_id || j.id) === id);
      if (!job) return prev;
      applied = true;
      jobsSnapshotRef.current = prev;
      return mergeJobInList(prev, id, optimisticResumeJobPatch());
    });
    if (!applied) return;

    timerOpsRef.current.add(id);
    setTimerBusyId(id);
    try {
      const result = await resumePaintingProductionJob(id);
      const serverPatch = serverJobPatchFromResponse(result);
      if (serverPatch) {
        setJobs((prev) => mergeJobInList(prev, id, serverPatch));
      }
    } catch (e) {
      setJobs(jobsSnapshotRef.current);
      Alert.alert(tUi('manufactureFailed', locale), e?.message || '');
    } finally {
      timerOpsRef.current.delete(id);
      setTimerBusyId((cur) => (cur === id ? '' : cur));
    }
  }, [locale]);

  const onPlay = (jobId) => {
    void startPaintingJob(jobId);
  };

  const onSetPhase = useCallback(async (job, phase) => {
    const id = String(job?.job_id || job?.id || '').trim();
    if (!id) return;
    const started = job.status === 'running' || job.status === 'paused'
      || Boolean(job.painting_accepted_by_alias);
    if (phase === 'finishing' && !started) return;
    setBusyId(`job:${id}`);
    try {
      const result = await setPaintingProductionJobPhase(id, phase);
      const serverPatch = serverJobPatchFromResponse(result);
      if (serverPatch) {
        setJobs((prev) => mergeJobInList(prev, id, { ...serverPatch, painting_phase: phase }));
      } else {
        setJobs((prev) => mergeJobInList(prev, id, { painting_phase: phase }));
      }
    } catch (e) {
      Alert.alert(tUi('manufactureFailed', locale), e?.message || '');
    } finally {
      setBusyId('');
    }
  }, [locale]);

  const onSetUnitsCompleted = useCallback(async (jobId, completedCount) => {
    const id = String(jobId || '').trim();
    if (!id) return;
    let snapshot = null;
    setJobs((prev) => {
      const job = prev.find((j) => String(j.job_id || j.id) === id);
      if (!job) return prev;
      snapshot = prev;
      const patch = optimisticSetUnitsCompletedPatch(job, completedCount);
      if (!patch) return prev;
      return mergeJobInList(prev, id, patch);
    });
    setUnitBusyId(id);
    try {
      const result = await setPaintingProductionJobUnitsCompleted(id, completedCount);
      const patch = serverJobPatchFromResponse(result);
      if (patch) {
        setJobs((prev) => mergeJobInList(prev, id, patch));
      }
    } catch (e) {
      if (snapshot) setJobs(snapshot);
      Alert.alert(tUi('manufactureFailed', locale), e?.message || '');
    } finally {
      setUnitBusyId('');
    }
  }, [locale]);

  const completePaintingFinish = (jobId, destination) => {
    wrapJobBusy(jobId, async () => {
      const result = await finishPaintingProductionJob(jobId, {
        destination,
        confirm_text: 'OK',
      });
      const dest = result?.finish_destination || destination;
      const warn = String(result?.label_print_warning || '').trim();
      if (warn) {
        Alert.alert(tUi('upholsteryJobFinish', locale), warn);
        return;
      }
      Alert.alert(
        tUi('upholsteryJobFinish', locale),
        dest === 'floor1'
          ? tUi('paintingJobFinishDoneFloor1', locale)
          : tUi('paintingJobFinishDoneDelivery', locale),
      );
    });
  };

  const finishConfirmMessage = useMemo(() => {
    if (!finishConfirmJob) return '';
    const qty = Math.max(1, Math.floor(Number(finishConfirmJob.product_qty) || 1));
    const name = finishConfirmJob.product_name || 'product';
    const matCount = (finishConfirmJob.manual_material_lines || []).length;
    let body = tUi('paintingJobFinishBody', locale)
      .replace('{name}', name)
      .replace('{qty}', String(qty));
    if (matCount === 0) body = `${body}\n\n${tUi('jobFinishNoMaterialsHint', locale)}`;
    return body;
  }, [finishConfirmJob, locale]);

  const proceedFinishJob = (job) => {
    const jobId = job.job_id || job.id;
    InteractionManager.runAfterInteractions(() => {
      setTimeout(() => {
        alertProductionFinishDisposition({
          tUi,
          locale,
          onFloor1: () => completePaintingFinish(jobId, 'floor1'),
          onDelivery: () => completePaintingFinish(jobId, 'delivery'),
        });
      }, 350);
    });
  };

  const onFinish = (job) => {
    setFinishConfirmJob(job);
  };

  const runReturnOp = async (row, op, body, { timerAction } = {}) => {
    const optimistic = timerAction ? optimisticReturnTimerRow(row, timerAction) : null;
    if (optimistic) mergeReturnOrderRow(setReturns, optimistic);
    setBusyId(`return:${row.id}`);
    setError('');
    try {
      const res = await warehouseMobileRequest(op, { return_order_id: row.id, ...body });
      if (res?.return_order) mergeReturnOrderRow(setReturns, res.return_order);
      void loadQueue({ showLoading: false });
    } catch (err) {
      setError(err?.message || tUi('returnAcceptFailed', locale));
      void loadQueue({ showLoading: false });
    } finally {
      setBusyId('');
    }
  };

  const onReturnPlay = (row) => {
    if (row.status === 'submitted') {
      runReturnOp(row, 'return-order-accept', {}, { timerAction: 'accept' });
      return;
    }
    runReturnOp(row, 'return-order-resume', {}, { timerAction: 'resume' });
  };

  const onReturnStop = (row) => {
    Alert.alert(
      tUi('repairCompleteConfirm', locale),
      tUi('repairCompleteFloor2Hint', locale),
      [
        { text: tUi('cancel', locale), style: 'cancel' },
        {
          text: tUi('repairCompleteConfirmBtn', locale),
          onPress: () => runReturnOp(row, 'return-order-complete'),
        },
      ],
    );
  };

  if (!allowed) {
    return (
      <View style={[kiosk.screen, kioskScreenEdgesSafe(insets, 32), styles.flex]}>
        <ProductionKioskTopBar
          title={tUi('paintingJobsTitle', locale)}
          locale={locale}
          onToggleLocale={toggleLocale}
        />
        <Text style={kiosk.noticeErr}>{tUi('accessDenied', locale)}</Text>
        {accessHint ? <Text style={[kiosk.hint, { textAlign }]}>{accessHint}</Text> : null}
        {typeof onRefreshAccess === 'function' ? (
          <Pressable style={[kiosk.btn, { marginTop: 16 }]} onPress={() => onRefreshAccess({ background: false })}>
            <Text style={kiosk.btnText}>{tUi('retryAccess', locale)}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[kiosk.screen, styles.flex, kioskScreenEdgesSafe(insets, 16)]}>
      <ProductionKioskTopBar
        title={tUi('paintingJobsTitle', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      {loading && listData.length === 0 ? (
        <ActivityIndicator color={KIOSK_ICON_BLUE_ON_DARK} style={{ marginVertical: 16 }} />
      ) : null}
      {error ? <Text style={kiosk.noticeErr}>{error}</Text> : null}
      <FlatList
        data={listData}
        keyExtractor={(item) => item.sortKey}
        refreshing={loading}
        onRefresh={() => {
          setLoading(true);
          loadQueue();
        }}
        contentContainerStyle={listData.length === 0 ? styles.listEmpty : { paddingBottom: 24 }}
        renderItem={({ item }) => {
          if (item.kind === 'return') {
            const row = item.row;
            return (
              <View>
                <RepairCard
                  row={row}
                  locale={locale}
                  textAlign={textAlign}
                  busy={busyId === `return:${row.id}`}
                  onPlay={onReturnPlay}
                  onStop={onReturnStop}
                  onMaterials={(r) => setRepairMaterials(r)}
                />
              </View>
            );
          }
          const jobRow = item.job;
          return (
            <JobCard
              job={jobRow}
              locale={locale}
              textAlign={textAlign}
              busy={busyId === `job:${jobRow.job_id || jobRow.id}`}
              timerLocked={timerBusyId === String(jobRow.job_id || jobRow.id)}
              unitBusy={unitBusyId === String(jobRow.job_id || jobRow.id)}
              onPlay={onPlay}
              onFinish={onFinish}
              onMaterials={(job) => setMaterialsJob(job)}
              onSetUnitsCompleted={onSetUnitsCompleted}
              onSetPhase={onSetPhase}
            />
          );
        }}
        ListEmptyComponent={
          !loading && !error ? (
            <Text style={[kiosk.hint, styles.empty, { textAlign: 'center' }]}>
              {tUi('paintingJobEmpty', locale)}
            </Text>
          ) : null
        }
      />
      <ProductionJobMaterialsModal
        visible={!!materialsJob}
        locale={locale}
        textAlign={textAlign}
        jobKind="painting"
        allowFloor2WipDeduction={false}
        jobId={materialsJob?.job_id || materialsJob?.id || ''}
        initialLines={materialsJob?.manual_material_lines || []}
        onClose={() => setMaterialsJob(null)}
        onSaved={() => {
          setMaterialsJob(null);
          loadQueue();
        }}
      />
      <ProductionJobMaterialsModal
        visible={!!repairMaterials}
        locale={locale}
        textAlign={textAlign}
        jobKind="repair"
        allowFloor2WipDeduction={false}
        jobId={repairMaterials?.id || ''}
        returnOrderId={repairMaterials?.id || ''}
        initialLines={repairMaterials?.manual_material_lines
          || repairMaterials?.metadata?.manual_material_lines
          || []}
        onClose={() => setRepairMaterials(null)}
        onSaved={() => {
          setRepairMaterials(null);
          loadQueue();
        }}
      />
      <ConfirmTypeOkModal
        visible={Boolean(finishConfirmJob)}
        title={tUi('upholsteryJobFinishTitle', locale)}
        message={finishConfirmMessage}
        typeHint={tUi('jobFinishTypeOkHint', locale)}
        confirmLabel={tUi('upholsteryJobFinish', locale)}
        cancelLabel={tUi('cancel', locale)}
        textAlign={textAlign}
        onCancel={() => setFinishConfirmJob(null)}
        onConfirm={() => {
          const job = finishConfirmJob;
          setFinishConfirmJob(null);
          if (job) proceedFinishJob(job);
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  empty: { marginTop: 24 },
  kindChip: {
    fontSize: 11,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    color: theme.primaryDark,
    marginBottom: 4,
  },
  kindChipReturn: { color: theme.danger },
  jobTitleCenter: {
    fontSize: 20,
    fontWeight: '800',
    color: theme.text,
    textAlign: 'center',
    marginBottom: 2,
  },
  jobMetaCenter: {
    fontSize: 14,
    color: theme.muted,
    textAlign: 'center',
    marginBottom: 8,
  },
  jobCard: { marginBottom: 12 },
  quoteBadgeRight: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.primary,
    textAlign: 'right',
    alignSelf: 'stretch',
    marginBottom: 6,
  },
  productRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  phaseRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  phaseChip: {
    flexGrow: 1,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(148,163,184,0.45)',
    paddingVertical: 10,
    paddingHorizontal: 10,
    backgroundColor: 'rgba(15,23,42,0.45)',
  },
  phaseChipOn: {
    borderColor: theme.primary,
    backgroundColor: 'rgba(59,130,246,0.22)',
  },
  phaseChipText: {
    color: '#e2e8f0',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  thumbInline: { width: 56, height: 56, borderRadius: 8, backgroundColor: '#ffffff' },
  iconCaption: { color: '#e2e8f0', fontSize: 11, fontWeight: '700', marginTop: 2, textAlign: 'center', maxWidth: 88 },
  jobThumb: { width: '100%', height: 160, borderRadius: 10, marginBottom: 8, backgroundColor: '#ffffff' },
  jobTitle: { fontSize: 18, fontWeight: '700', color: theme.text, marginBottom: 4 },
  jobMeta: { fontSize: 13, color: theme.muted, marginBottom: 10 },
  timerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16, flexWrap: 'wrap' },
  timerLabel: { fontSize: 13, color: theme.muted },
  timerValue: { fontSize: 22, fontWeight: '800', color: theme.primary },
  statusChip: {
    fontSize: 12,
    fontWeight: '600',
    color: theme.primary,
    borderWidth: 1,
    borderColor: theme.primary,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  iconRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    marginTop: 4,
    marginBottom: 8,
  },
  iconBtn: { padding: 4 },
});
