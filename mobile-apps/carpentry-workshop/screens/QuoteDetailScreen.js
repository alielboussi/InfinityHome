import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../productionKiosk/components/ProductionKioskTopBar';
import { kiosk } from '../productionKiosk/components/kioskStyles';
import { useProductionKioskLocale } from '../productionKiosk/hooks/useProductionKioskLocale';
import { kioskFooterBottomPad, kioskScreenEdgesSafe } from '../productionKiosk/lib/kioskLayout';
import { tUi } from '../productionKiosk/lib/productionKioskI18n';
import {
  acceptCarpentryQuote,
  completeCarpentryQuote,
  fetchCarpentryProductionQuotes,
  fetchProductionQuoteArabicTranslations,
  handoffCarpentryQuoteLine,
  markCarpentryQuoteLineReady,
} from '../services/carpentryApi';
import ProductionJobMaterialsModal from '../productionKiosk/components/ProductionJobMaterialsModal';
import ConfirmTypeOkModal from '../productionKiosk/shared/components/ConfirmTypeOkModal';
import { theme } from '../shared/theme';
import { isFloor2ManufactureBlockError } from '../shared/floor2QuoteShortfall';
import { alertQuoteFloor2QtyCappedIfNeeded } from '../shared/quoteFloor2QtyCapAlert';
import {
  QuoteProductionFloor2ShortfallBanner,
  QuoteProductionLineSetBadge,
  QuoteProductionOrderBadges,
  isProductionQuoteShowroomOrder,
  useProductionQuoteArabicMap,
} from '../shared/quoteProductionOrderUi';
import {
  QuoteProductionDispositionModal,
  QuoteProductionWorkshopLineRows,
} from '../productionKiosk/shared/quoteProductionPartialUi';
import { isQuoteOrderFullyCompleteLines } from '../shared/lib/quoteOrderTimerFreeze';

export default function QuoteDetailScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const initialQuote = route.params?.quote || {};
  const [quote, setQuote] = useState(initialQuote);
  const [loadingOrder, setLoadingOrder] = useState(true);
  const quoteId = String(quote.quote_id || initialQuote.quote_id || '');
  const productionLineSet = quote.production_line_set || initialQuote.production_line_set || null;
  const cardListId = String(quote.production_card_id || initialQuote.production_card_id || quoteId);
  const [accepted, setAccepted] = useState(Boolean(quote.accepted_at));
  const [completed, setCompleted] = useState(Boolean(quote.completed_at));
  const [busy, setBusy] = useState(false);
  const [materialsOpen, setMaterialsOpen] = useState(false);
  const [endConfirmVisible, setEndConfirmVisible] = useState(false);
  const [endDestVisible, setEndDestVisible] = useState(false);

  const reloadQuote = useCallback(async ({ quiet = false } = {}) => {
    if (!quoteId) {
      setLoadingOrder(false);
      return;
    }
    if (!quiet) setLoadingOrder(true);
    try {
      const list = await fetchCarpentryProductionQuotes();
      const found = (Array.isArray(list) ? list : []).find(
        (q) => String(q.production_card_id || q.quote_id) === cardListId,
      );
      if (found) {
        setQuote(found);
        setAccepted(Boolean(found.accepted_at));
        setCompleted(Boolean(found.completed_at));
      }
    } catch {
      // keep route params
    } finally {
      setLoadingOrder(false);
    }
  }, [quoteId, cardListId]);

  useFocusEffect(
    useCallback(() => {
      reloadQuote();
    }, [reloadQuote]),
  );

  const lines = Array.isArray(quote.lines) ? quote.lines : [];
  const arabicExtraPhrases = useMemo(
    () => [quote.customer_name, quote.customer_phone].map((s) => String(s || '').trim()).filter(Boolean),
    [quote.customer_name, quote.customer_phone],
  );
  const arabicMap = useProductionQuoteArabicMap(
    lines,
    locale,
    fetchProductionQuoteArabicTranslations,
    arabicExtraPhrases,
  );
  const customerName = isProductionQuoteShowroomOrder(quote)
    ? tUi('showroomOrderDetailLabel', locale)
    : (String(quote.customer_name || '').trim() || '—');

  const onAccept = async () => {
    const snapshot = quote;
    const nowIso = new Date().toISOString();
    setAccepted(true);
    setQuote((prev) => ({
      ...prev,
      accepted_at: nowIso,
      run_started_at: nowIso,
    }));
    setBusy(true);
    try {
      await acceptCarpentryQuote(quoteId, { productionLineSet });
    } catch (e) {
      setAccepted(Boolean(snapshot.accepted_at));
      setQuote(snapshot);
      const msg = e?.message || '';
      if (isFloor2ManufactureBlockError(msg)) {
        Alert.alert(
          tUi('quoteOrderFailed', locale),
          msg,
          [
            { text: tUi('quoteOpenManufacture', locale), onPress: () => navigation.navigate('Manufacture') },
            { text: tUi('close', locale), style: 'cancel' },
          ],
        );
      } else {
        Alert.alert(tUi('quoteOrderFailed', locale), msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const markOrderCompleteIfLinesDone = useCallback(() => {
    if (!isQuoteOrderFullyCompleteLines(lines)) return;
    setCompleted(true);
  }, [lines]);

  const finishQuote = async ({ sendToPainting = false, destination = 'delivery' } = {}) => {
    setBusy(true);
    const finishNotice = sendToPainting
      ? tUi('carpentryQuoteSentToPainting', locale)
      : tUi('quoteOrderCompleteDone', locale);
    try {
      const result = await completeCarpentryQuote(quoteId, {
        deferDeliveryQueue: Boolean(sendToPainting),
        destination: sendToPainting ? 'delivery' : destination,
        sendToPainting: Boolean(sendToPainting),
        productionLineSet,
        confirm_text: 'OK',
      });
      setCompleted(true);
      setBusy(false);
      navigation.navigate({
        name: 'Quotes',
        params: { finishNotice },
        merge: true,
      });
    } catch (e) {
      setBusy(false);
      setCompleted(Boolean(quote?.completed_at));
      void reloadQuote({ quiet: true });
      Alert.alert(tUi('quoteOrderFailed', locale), e?.message || '');
    }
  };

  const showEndDestinationAlert = () => {
    setEndDestVisible(true);
  };

  const onComplete = () => {
    setEndConfirmVisible(true);
  };

  const bottomPad = kioskFooterBottomPad(insets) + 32;

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView
        style={[kiosk.screen, styles.scroll]}
        contentContainerStyle={[kioskScreenEdgesSafe(insets, 16), { paddingBottom: bottomPad }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator
        nestedScrollEnabled
        keyboardDismissMode="on-drag"
      >
        <ProductionKioskTopBar
          title={tUi('quoteOrderScreenTitle', locale)}
          locale={locale}
          onToggleLocale={toggleLocale}
        />
        <Pressable style={kiosk.backBtn} onPress={() => navigation.goBack()}>
          <Text style={kiosk.backText}>{tUi('back', locale)}</Text>
        </Pressable>
        {loadingOrder ? (
          <ActivityIndicator color={theme.primary} style={{ marginVertical: 12 }} />
        ) : null}
        <Text style={styles.quoteNumRight}>{quote.quote_number || quoteId}</Text>
        <QuoteProductionOrderBadges quote={quote} textAlign={textAlign} tUi={tUi} locale={locale} align="center" />
        <QuoteProductionLineSetBadge quote={quote} textAlign={textAlign} tUi={tUi} locale={locale} />
        <QuoteProductionFloor2ShortfallBanner quote={quote} textAlign={textAlign} tUi={tUi} locale={locale} />
        <Text style={styles.nameCenter}>{customerName}</Text>
        <Text style={styles.phoneCenter}>{isProductionQuoteShowroomOrder(quote) ? '—' : (quote.customer_phone || '—')}</Text>
        {completed ? (
          <Text style={[kiosk.metaLine, { textAlign: 'center', marginBottom: 12 }]}>
            {tUi('quoteOrderLockedViewOnly', locale)}
          </Text>
        ) : null}
        {!completed ? (
          <View style={styles.orderControlRow}>
            {!accepted ? (
              <Pressable style={styles.iconControl} disabled={busy} onPress={onAccept}>
                <MaterialCommunityIcons name="play-circle" size={56} color="#22c55e" />
                <Text style={styles.iconControlLabel}>{tUi('quoteOrderAcceptStart', locale)}</Text>
              </Pressable>
            ) : (
              <Pressable style={styles.iconControl} disabled={busy} onPress={onComplete}>
                <MaterialCommunityIcons name="stop-circle" size={56} color={theme.danger} />
                <Text style={styles.iconControlLabel}>{tUi('quoteOrderEnd', locale)}</Text>
              </Pressable>
            )}
          </View>
        ) : null}
        <Text style={[kiosk.label, styles.section, { textAlign }]}>{tUi('quoteOrderMaterials', locale)}</Text>
        {!completed && quote.sent_to_production_at ? (
          <Pressable
            style={[kiosk.btn, kiosk.btnPrimary, styles.actionBtn, styles.wrenchRow]}
            disabled={busy}
            onPress={() => setMaterialsOpen(true)}
          >
            <MaterialCommunityIcons name="wrench" size={22} color="#fff" />
            <Text style={[kiosk.btnText, kiosk.btnPrimaryText, styles.wrenchRowText]}>
              {tUi('quoteOrderMaterials', locale)}
            </Text>
          </Pressable>
        ) : null}
        {!completed && quote.sent_to_production_at && productionLineSet !== 'floor2_wip' ? (
          <Text style={[styles.materialsHint, { textAlign }]}>
            {tUi('quoteOrderMaterialsFloor2Hint', locale)}
          </Text>
        ) : null}
        <Text style={[kiosk.label, styles.section, { textAlign }]}>{tUi('quoteOrderLines', locale)}</Text>
        <QuoteProductionWorkshopLineRows
          lines={lines}
          route="carpentry"
          textAlign={textAlign}
          tUi={tUi}
          locale={locale}
          arabicMap={arabicMap}
          orderOpen={Boolean(quote.sent_to_production_at || quote.sent_to_production) && !completed}
          allowPaintingHandoff
          allowFloor1Handoff={false}
          allowDeliveryHandoff
          requireHandoffChoice
          singleUnitPlusComplete
          onMarkReady={async (line, qty) => {
            const markResult = await markCarpentryQuoteLineReady(quoteId, line.id, qty, { productionLineSet });
            alertQuoteFloor2QtyCappedIfNeeded(markResult, { tUi, locale });
            const add = Math.max(1, Math.floor(Number(markResult?.ready_qty ?? qty) || 0));
            setQuote((prev) => {
              const nextLines = (Array.isArray(prev.lines) ? prev.lines : []).map((row) => {
                if (String(row.id) !== String(line.id)) return row;
                const ordered = Math.max(Number(row.ordered_qty) || Number(row.quantity) || 1, 1);
                const done = Math.max(Number(row.production_completed_qty) || 0, 0) + add;
                return {
                  ...row,
                  production_completed_qty: done,
                  production_remaining_qty: Math.max(0, ordered - done),
                };
              });
              return { ...prev, lines: nextLines };
            });
            void reloadQuote({ quiet: true });
            return markResult;
          }}
          onHandoffWillStart={markOrderCompleteIfLinesDone}
          onHandoff={async (line, target, qty, extra = {}) => {
            const result = await handoffCarpentryQuoteLine(quoteId, line.id, target, qty, {
              ...extra,
              productionLineSet,
            });
            if (result?.order_completed) {
              navigation.goBack();
              return;
            }
            const list = await fetchCarpentryProductionQuotes();
            const found = (Array.isArray(list) ? list : []).find(
              (q) => String(q.production_card_id || q.quote_id) === cardListId,
            );
            const nextLines = Array.isArray(found?.lines) ? found.lines : [];
            if (found) {
              setQuote(found);
              setAccepted(Boolean(found.accepted_at));
              setCompleted(Boolean(found.completed_at));
            }
            if (isQuoteOrderFullyCompleteLines(nextLines) && !found?.completed_at) {
              setCompleted(true);
              setEndDestVisible(true);
              return;
            }
            void reloadQuote({ quiet: true });
          }}
        />
      </ScrollView>
      <ConfirmTypeOkModal
        visible={endConfirmVisible}
        title={tUi('quoteOrderEndConfirmTitle', locale)}
        message={tUi('quoteOrderEndConfirmBody', locale)}
        typeHint={tUi('quoteOrderEndTypeOkHint', locale)}
        confirmLabel={tUi('quoteOrderEnd', locale)}
        cancelLabel={tUi('cancel', locale)}
        textAlign={textAlign}
        onCancel={() => setEndConfirmVisible(false)}
        onConfirm={() => {
          setEndConfirmVisible(false);
          showEndDestinationAlert();
        }}
      />
      <QuoteProductionDispositionModal
        visible={endDestVisible}
        title={tUi('quoteOrderDispositionTitle', locale)}
        message={tUi('quoteOrderCarpentryDispositionPrompt', locale)}
        textAlign={textAlign}
        tUi={tUi}
        locale={locale}
        choices={[
          { key: 'painting', label: tUi('quoteLineHandoffPainting', locale) },
          { key: 'delivery', label: tUi('quoteLineHandoffDelivery', locale) },
        ]}
        onPick={(key) => {
          setEndDestVisible(false);
          if (key === 'painting') void finishQuote({ sendToPainting: true });
          else void finishQuote({ destination: 'delivery' });
        }}
        onCancel={() => setEndDestVisible(false)}
      />
      <ProductionJobMaterialsModal
        visible={materialsOpen}
        locale={locale}
        textAlign={textAlign}
        jobKind="quote"
        jobId={quoteId}
        productionRoute="carpentry"
        initialLines={quote.manual_material_lines || []}
        allowFloor2WipDeduction={true}
        onClose={() => setMaterialsOpen(false)}
        onSaved={async () => {
          setMaterialsOpen(false);
          await reloadQuote();
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  scroll: { flex: 1 },
  quoteNum: { color: theme.primary, fontWeight: '700', fontSize: 18, marginBottom: 4 },
  quoteNumRight: {
    color: theme.primary,
    fontWeight: '800',
    fontSize: 18,
    marginBottom: 8,
    textAlign: 'right',
    alignSelf: 'stretch',
  },
  name: { color: theme.text, fontSize: 17, fontWeight: '600' },
  nameCenter: { color: theme.text, fontSize: 17, fontWeight: '600', textAlign: 'center' },
  phone: { color: theme.textMuted, fontSize: 13, marginTop: 4 },
  phoneCenter: { color: theme.textMuted, fontSize: 13, marginTop: 4, textAlign: 'center' },
  iconControl: { flex: 1, alignItems: 'center', paddingVertical: 8 },
  iconControlLabel: { color: '#e2e8f0', fontSize: 12, fontWeight: '700', marginTop: 4, textAlign: 'center' },
  timerBox: { marginVertical: 16, padding: 16, backgroundColor: theme.surface, borderRadius: 12 },
  timerLabel: { color: theme.textMuted },
  timer: { color: theme.primary, fontSize: 28, fontWeight: '700', marginTop: 8, textAlign: 'center' },
  actionBtn: { alignSelf: 'stretch', marginBottom: 8 },
  orderControlRow: { flexDirection: 'row', gap: 10, marginBottom: 8 },
  orderControlBtn: { flex: 1, alignSelf: 'stretch' },
  pauseBtn: { backgroundColor: '#334155' },
  materialsHint: { color: theme.textMuted, fontSize: 13, marginBottom: 12, lineHeight: 18 },
  danger: { backgroundColor: '#7f1d1d' },
  section: { marginTop: 16, marginBottom: 8 },
  wrenchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  wrenchRowText: { marginLeft: 4 },
});
