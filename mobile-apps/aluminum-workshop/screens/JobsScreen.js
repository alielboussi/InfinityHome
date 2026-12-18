import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator, Alert, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import DeliverySignaturePad from '../components/DeliverySignaturePad';
import { kiosk } from '../components/kioskStyles';
import { kioskFooterBottomPad } from '../lib/kioskLayout';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { tUi } from '../lib/productionKioskI18n';
import { theme } from '../shared/theme';
import {
  acceptAluminumQuote,
  completeAluminumQuoteWithAck,
  fetchAluminumQuotes,
} from '../services/aluminumApi';

export default function JobsScreen({
  navigation, allowed, accessHint, onRefreshAccess, userDisplayName,
}) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [ackQuote, setAckQuote] = useState(null);
  const [custName, setCustName] = useState('');
  const [custPhone, setCustPhone] = useState('');
  const sigRef = useRef(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await fetchAluminumQuotes());
    } catch (e) {
      Alert.alert(tUi('quoteOrderFailed', locale), e?.message || '');
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const start = async (quote) => {
    const id = quote.quote_id;
    setBusyId(id);
    try {
      await acceptAluminumQuote(id);
      await load();
    } catch (e) {
      Alert.alert(tUi('quoteOrderFailed', locale), e?.message || '');
    } finally {
      setBusyId('');
    }
  };

  const openAck = (quote) => {
    const meta = quote.metadata || {};
    setCustName(String(meta.customer_name || quote.customer_name || '').trim());
    setCustPhone(String(meta.customer_phone || quote.customer_phone || '').trim());
    setAckQuote(quote);
  };

  const submitAck = async () => {
    const quote = ackQuote;
    if (!quote) return;
    let dataUri = '';
    try {
      dataUri = await sigRef.current?.exportPngBase64?.();
    } catch {
      dataUri = '';
    }
    if (!String(custName).trim() || !String(custPhone).trim() || !dataUri) {
      Alert.alert(tUi('quoteOrderFailed', locale), tUi('aluminumAckRequired', locale));
      return;
    }
    setBusyId(quote.quote_id);
    try {
      const result = await completeAluminumQuoteWithAck({
        quoteId: quote.quote_id,
        customerFullName: custName.trim(),
        customerPhone: custPhone.trim(),
        signaturePngBase64: dataUri,
      });
      setAckQuote(null);
      Alert.alert(
        tUi('upholsteryJobFinish', locale),
        result?.walm_number
          ? `${tUi('aluminumWalmReady', locale)} ${result.walm_number}`
          : tUi('paintingJobFinishDoneDelivery', locale),
      );
      await load();
    } catch (e) {
      Alert.alert(tUi('quoteOrderFailed', locale), e?.message || '');
    } finally {
      setBusyId('');
    }
  };

  if (!allowed) {
    return (
      <View style={[kiosk.screen, { paddingTop: insets.top + 12, paddingHorizontal: 16 }]}>
        <ProductionKioskTopBar title={tUi('dashUnifiedOrders', locale)} locale={locale} onToggleLocale={toggleLocale} />
        <Text style={kiosk.noticeErr}>{accessHint || tUi('accessDenied', locale)}</Text>
        <Pressable style={kiosk.btn} onPress={() => onRefreshAccess?.()}><Text style={kiosk.btnText}>{tUi('retryAccess', locale)}</Text></Pressable>
      </View>
    );
  }

  return (
    <View style={[kiosk.screen, { paddingTop: insets.top + 8, paddingBottom: kioskFooterBottomPad(insets) }]}>
      <ProductionKioskTopBar
        title={tUi('dashUnifiedOrders', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      <Pressable onPress={() => navigation.navigate('Dashboard')} style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
        <Text style={{ color: theme.textMuted }}>{tUi('aluminumBack', locale)}</Text>
      </Pressable>
      {loading ? <ActivityIndicator color={theme.primary} /> : (
        <FlatList
          data={rows}
          keyExtractor={(item) => String(item.quote_id || item.id)}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          ListEmptyComponent={<Text style={[kiosk.hint, { textAlign }]}>{tUi('emptyList', locale)}</Text>}
          renderItem={({ item }) => {
            const done = Boolean(item.completed_at);
            const accepted = Boolean(item.accepted_at);
            return (
              <View style={[kiosk.card, styles.card]}>
                <Text style={[styles.title, { textAlign }]}>{item.quote_number || item.quote_id}</Text>
                <Text style={[kiosk.metaLine, { textAlign }]}>{item.customer_name || item.metadata?.customer_name || ''}</Text>
                {!done && !accepted ? (
                  <Pressable style={kiosk.btn} disabled={busyId === item.quote_id} onPress={() => start(item)}>
                    <Text style={kiosk.btnText}>{tUi('quoteOrderAcceptStart', locale)}</Text>
                  </Pressable>
                ) : null}
                {accepted && !done ? (
                  <Pressable style={[kiosk.btn, { marginTop: 8 }]} onPress={() => openAck(item)}>
                    <Text style={kiosk.btnText}>{tUi('upholsteryJobFinish', locale)}</Text>
                  </Pressable>
                ) : null}
                {done ? <Text style={[kiosk.hint, { textAlign }]}>{tUi('quoteOrderLockedViewOnly', locale)}</Text> : null}
              </View>
            );
          }}
        />
      )}
      <Modal visible={Boolean(ackQuote)} animationType="slide" onRequestClose={() => setAckQuote(null)}>
        <View style={[kiosk.screen, { paddingTop: insets.top + 12, paddingHorizontal: 16 }]}>
          <Text style={styles.title}>{tUi('aluminumAckTitle', locale)}</Text>
          <TextInput
            value={custName}
            onChangeText={setCustName}
            placeholder={tUi('aluminumCustomerName', locale)}
            placeholderTextColor={theme.textMuted}
            style={styles.input}
          />
          <TextInput
            value={custPhone}
            onChangeText={setCustPhone}
            placeholder={tUi('aluminumCustomerPhone', locale)}
            placeholderTextColor={theme.textMuted}
            keyboardType="phone-pad"
            style={styles.input}
          />
          <Text style={[kiosk.hint, { marginBottom: 8 }]}>{tUi('deliverySignatureTitle', locale)}</Text>
          <DeliverySignaturePad ref={sigRef} locale={locale} textAlign={textAlign} />
          <Text style={[kiosk.hint, { marginTop: 8 }]}>{tUi('aluminumGeneratedBy', locale)}: {userDisplayName || '—'}</Text>
          <Pressable style={[kiosk.btn, { marginTop: 12 }]} onPress={submitAck} disabled={Boolean(busyId)}>
            <Text style={kiosk.btnText}>{tUi('aluminumConfirm', locale)}</Text>
          </Pressable>
          <Pressable style={[kiosk.btn, { marginTop: 8, backgroundColor: theme.card }]} onPress={() => setAckQuote(null)}>
            <Text style={kiosk.btnText}>{tUi('cancel', locale)}</Text>
          </Pressable>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 12 },
  title: { color: theme.text, fontSize: 18, fontWeight: '700', marginBottom: 6 },
  input: {
    borderWidth: 1, borderColor: '#334', borderRadius: 8, padding: 10, color: theme.text, marginBottom: 8,
  },
});
