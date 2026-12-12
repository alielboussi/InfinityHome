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
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import { kiosk } from '../components/kioskStyles';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { kioskFooterBottomPad, kioskScreenEdges } from '../lib/kioskLayout';
import { tUi } from '../lib/productionKioskI18n';
import {
  acceptUpholsteryQuote,
  completeUpholsteryQuote,
  fetchProductionQuoteArabicTranslations,
  fetchUpholsteryProductionQuotes,
  handoffUpholsteryQuoteLine,
  markUpholsteryQuoteLineReady,
  setUpholsteryQuoteLineCompletedCount,
} from '../services/productionApi';
import ProductionJobMaterialsModal from '../components/ProductionJobMaterialsModal';
import ConfirmTypeOkModal from '../shared/components/ConfirmTypeOkModal';
import { theme } from '../shared/theme';
import { isFloor2ManufactureBlockError } from '../shared/floor2QuoteShortfall';
import { alertQuoteFloor2QtyCappedIfNeeded } from '../shared/quoteFloor2QtyCapAlert';
import {
  QuoteProductionFloor2ShortfallBanner,
  QuoteProductionLineSetBadge,
  QuoteProductionOrderBadges,
  productionQuoteDetailCustomerLabel,
  useProductionQuoteArabicMap,
} from '../shared/quoteProductionOrderUi';
import {
  QuoteProductionDispositionModal,
  QuoteProductionWorkshopLineRows,
} from '../shared/quoteProductionPartialUi';
import { displayQuoteFieldValue } from '../shared/quoteArabicTranslate';
import { isQuoteOrderFullyCompleteLines } from '../shared/lib/quoteOrderTimerFreeze';

export default function UpholsteryQuoteDetailScreen({ route, navigation }) {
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
      const list = await fetchUpholsteryProductionQuotes();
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
  const customerName = productionQuoteDetailCustomerLabel(
    quote,
    tUi,
    locale,
    arabicMap,
    displayQuoteFieldValue,
  );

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
      await acceptUpholsteryQuote(quoteId, { productionLineSet });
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

  const finishQuote = async ({ destination = 'floor1' } = {}) => {
    setCompleted(true);
    setBusy(true);
    const finishNotice = tUi('quoteOrderCompleteDone', locale);
    try {
      const result = await completeUpholsteryQuote(quoteId, {
        destination: destination === 'delivery' ? 'delivery' : 'floor1',
        productionLineSet,
        confirm_text: 'OK',
      });
      const warn = String(result?.label_print_warning || '').trim();
      setBusy(false);
      if (warn) Alert.alert(tUi('productionLabelPrintTitle', locale), warn);
      navigation.navigate({
        name: 'UpholsteryQuotes',
        params: { finishNotice },
        merge: true,
      });
    } catch (e) {
      setBusy(false);
      setCompleted(Boolean(quote?.completed_at));
      Alert.alert(tUi('quoteOrderFailed', locale), e?.message || '');
    }
  };

  const onComplete = () => {
    setEndConfirmVisible(true);
  };

  const bottomPad = kioskFooterBottomPad(insets) + 48;

  return (
    <View style={styles.safe}>
    <ScrollView
      style={[kiosk.screen, styles.scroll]}
      contentContainerStyle={[kioskScreenEdges(insets, 0), { paddingBottom: bottomPad }]}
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
      <Text style={[styles.quoteNum, { textAlign }]}>{quote.quote_number || quoteId}</Text>
      <QuoteProductionOrderBadges quote={quote} textAlign={textAlign} tUi={tUi} locale={locale} />
      <QuoteProductionLineSetBadge quote={quote} textAlign={textAlign} tUi={tUi} locale={locale} />
      <QuoteProductionFloor2ShortfallBanner quote={quote} textAlign={textAlign} tUi={tUi} locale={locale} />
      <Text style={[styles.name, { textAlign }]}>{customerName}</Text>
      <Text style={[styles.phone, { textAlign }]}>{quote.customer_phone || '—'}</Text>
      {!accepted && !completed ? (
        <Pressable style={[kiosk.btn, styles.actionBtn]} disabled={busy} onPress={onAccept}>
          <Text style={kiosk.btnText}>{tUi('quoteOrderAcceptStart', locale)}</Text>
        </Pressable>
      ) : null}
      {accepted && !completed ? (
        <Pressable
          style={[kiosk.btn, styles.actionBtn, styles.danger, { marginBottom: 16 }]}
          disabled={busy}
          onPress={onComplete}
        >
          <Text style={kiosk.btnText}>{tUi('quoteOrderEnd', locale)}</Text>
        </Pressable>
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
        route="upholstery"
        textAlign={textAlign}
        tUi={tUi}
        locale={locale}
        arabicMap={arabicMap}
        orderOpen={Boolean(quote.sent_to_production_at || quote.sent_to_production) && !completed}
        allowFloor1Handoff
        allowDeliveryHandoff
        requireHandoffChoice
        singleUnitPlusComplete
        useCompletedQtyStepper
        onSetCompleted={async (line, count) => {
          const completed = Math.max(0, Number(line.production_completed_qty) || 0);
          const next = Math.max(0, Math.floor(Number(count) || 0));
          if (next === completed) return 0;
          if (next < completed) {
            await setUpholsteryQuoteLineCompletedCount(quoteId, line.id, next, { productionLineSet });
            void reloadQuote({ quiet: true });
            return 0;
          }
          const add = next - completed;
          const markResult = await markUpholsteryQuoteLineReady(quoteId, line.id, add, { productionLineSet });
          alertQuoteFloor2QtyCappedIfNeeded(markResult, { tUi, locale });
          void reloadQuote({ quiet: true });
          return Math.max(0, Math.floor(Number(markResult?.ready_qty ?? add) || 0));
        }}
        onMarkReady={async (line, qty) => {
          const markResult = await markUpholsteryQuoteLineReady(quoteId, line.id, qty, { productionLineSet });
          alertQuoteFloor2QtyCappedIfNeeded(markResult, { tUi, locale });
          const add = Math.max(
            1,
            Math.floor(Number(markResult?.ready_qty ?? qty) || 0),
          );
          setQuote((prev) => {
            const nextLines = (Array.isArray(prev.lines) ? prev.lines : []).map((row) => {
              if (String(row.id) !== String(line.id)) return row;
              const ordered = Math.max(
                Number(row.ordered_qty) || Number(row.quantity) || 1,
                1,
              );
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
        onHandoff={async (line, target, qty, extra = {}) => {
          try {
            const result = await handoffUpholsteryQuoteLine(
              quoteId,
              line.id,
              target,
              qty,
              { confirm_text: extra.confirm_text || 'OK', productionLineSet },
            );
            const warn = String(result?.label_print_warning || '').trim();
            if (warn) Alert.alert(tUi('productionLabelPrintTitle', locale), warn);
            if (result?.order_completed) {
              navigation.navigate({
                name: 'UpholsteryQuotes',
                params: { finishNotice: tUi('quoteOrderCompleteDone', locale) },
                merge: true,
              });
              return;
            }
            const list = await fetchUpholsteryProductionQuotes();
            const found = (Array.isArray(list) ? list : []).find(
              (q) => String(q.quote_id) === quoteId,
            );
            const nextLines = Array.isArray(found?.lines) ? found.lines : [];
            if (found) {
              setQuote(found);
              setAccepted(Boolean(found.accepted_at));
              setCompleted(Boolean(found.completed_at));
            }
            if (isQuoteOrderFullyCompleteLines(nextLines) && !found?.completed_at) {
              setEndConfirmVisible(true);
              return;
            }
            void reloadQuote({ quiet: true });
          } catch (e) {
            throw e;
          }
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
        setEndDestVisible(true);
      }}
    />
    <QuoteProductionDispositionModal
      visible={endDestVisible}
      title={tUi('quoteOrderDispositionTitle', locale)}
      message={tUi('quoteOrderDispositionPrompt', locale)}
      textAlign={textAlign}
      tUi={tUi}
      locale={locale}
      requireChoice
      choices={[
        { key: 'floor1', label: tUi('quoteLineHandoffFloor1', locale) },
        { key: 'delivery', label: tUi('quoteLineHandoffDelivery', locale) },
      ]}
      onPick={(key) => {
        setEndDestVisible(false);
        void finishQuote({ destination: key === 'delivery' ? 'delivery' : 'floor1' });
      }}
      onCancel={() => setEndDestVisible(false)}
    />
    <ProductionJobMaterialsModal
      visible={materialsOpen}
      locale={locale}
      textAlign={textAlign}
      jobKind="quote"
      jobId={quoteId}
      productionRoute="upholstery"
      initialLines={quote.manual_material_lines || []}
      allowFloor2WipDeduction
      onClose={() => setMaterialsOpen(false)}
      onSaved={async () => {
        setMaterialsOpen(false);
        await reloadQuote();
      }}
    />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.bg },
  scroll: { flex: 1 },
  quoteNum: { color: theme.primary, fontWeight: '700', fontSize: 18, marginBottom: 4 },
  name: { color: theme.text, fontSize: 17, fontWeight: '600' },
  phone: { color: theme.textMuted, fontSize: 13, marginTop: 4 },
  actionBtn: { alignSelf: 'stretch', marginBottom: 8, minHeight: 52, paddingVertical: 14 },
  materialsHint: { color: theme.textMuted, fontSize: 13, marginBottom: 12, lineHeight: 18 },
  danger: { backgroundColor: '#7f1d1d' },
  section: { marginTop: 16, marginBottom: 8 },
  wrenchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  wrenchRowText: { marginLeft: 4 },
});