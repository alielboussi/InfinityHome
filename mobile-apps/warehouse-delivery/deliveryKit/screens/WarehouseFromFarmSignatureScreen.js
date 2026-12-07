import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import DeliveryDriverPickerComponent from '../components/DeliveryDriverPicker.js';
import DeliverySignaturePad from '../components/DeliverySignaturePad';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import KioskSafeScroll from '../components/KioskSafeScroll';
import { kiosk } from '../components/kioskStyles';
import { sortDeliveryDriversByName } from '../lib/sortDeliveryDrivers';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { useDeliveryDrivers } from '../../hooks/useDeliveryDrivers';
import { getProductionDispatcherLabelSync } from '../lib/productionDispatcherLabel';
import { tUi } from '../lib/productionKioskI18n';
import { formatWarehouseMobileApiError, warehouseMobileRequest } from '../shared/warehouseMobileApi';

export default function WarehouseFromFarmSignatureScreen({ route, navigation }) {
  const DriverPicker = DeliveryDriverPickerComponent;
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const padRef = useRef(null);
  const submitLockRef = useRef(false);

  const sessionId = route.params?.sessionId || '';
  const transferRef = route.params?.transferRef || '';
  const lines = route.params?.lines || [];
  const shareGroups = route.params?.shareGroups || [];
  const creditDestination = route.params?.creditDestination || '';
  const dispatchedByName = route.params?.dispatchedByName
    || getProductionDispatcherLabelSync()
    || '';

  const [driverId, setDriverId] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPickerOpen, setDriverPickerOpen] = useState(false);
  const { drivers, loading: driversLoading } = useDeliveryDrivers();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sigValid, setSigValid] = useState(false);

  useEffect(() => {
    if (!sessionId || !lines.length) {
      navigation.replace('WarehouseFromFarmHome');
    }
  }, [sessionId, lines.length, navigation]);

  useEffect(() => {
    if (!busy) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, [busy]);

  const handleValidationChange = useCallback((result) => {
    setSigValid(Boolean(result?.ok));
  }, []);

  const submit = useCallback(async () => {
    if (submitLockRef.current || busy) return;
    if (!sessionId || !lines.length) {
      setError(tUi('deliveryNeedProduct', locale));
      return;
    }
    if (!driverName.trim()) {
      setError(tUi('deliveryNeedDriver', locale));
      return;
    }
    if (!sigValid) {
      setError(tUi('deliverySignatureInvalid', locale));
      return;
    }

    submitLockRef.current = true;
    setBusy(true);
    setError('');
    try {
      const exportFn = padRef.current?.exportPngBase64;
      if (typeof exportFn !== 'function') {
        throw Object.assign(new Error('capture_failed'), { code: 'capture_failed' });
      }
      const dataUri = await exportFn.call(padRef.current);
      if (!dataUri) {
        throw Object.assign(new Error('capture_failed'), { code: 'capture_failed' });
      }

      const submitResult = await warehouseMobileRequest('farm-return-submit', {
        session_id: sessionId,
        driver_name: driverName,
        driver_id: driverId,
        dispatched_by_name: dispatchedByName,
        signature_png_base64: dataUri,
        lines,
        share_groups: shareGroups,
        credit_destination: creditDestination,
        farm_location_id: route.params?.farmLocationId || '',
      });

      navigation.replace('WarehouseFromFarmDone', {
        transferRef: submitResult?.transfer_ref || transferRef,
        driverName,
        dispatchedByName: submitResult?.dispatched_by_name || dispatchedByName,
        shareGroups: submitResult?.share_groups || shareGroups,
        printGroups: submitResult?.print_groups || shareGroups,
        submittedAt: submitResult?.submitted_at || new Date().toISOString(),
        driverSignatureDataUri: dataUri,
        driverSignatureUrl: submitResult?.driver_signature_url || '',
        documentKind: 'farm_return',
        creditDestination: submitResult?.credit_destination || creditDestination,
      });
    } catch (err) {
      const raw = formatWarehouseMobileApiError(err?.message || err, '');
      const msg = /not a valid Firestore document|Cannot use "undefined" as a Firestore value|delivery note/i.test(String(err?.message || raw))
        ? tUi('deliveryFarmSaveFailed', locale)
        : (raw || tUi('deliverySubmitFailed', locale));
      Alert.alert(tUi('deliveryFarmToWarehouseTitle', locale), msg);
    } finally {
      setBusy(false);
      submitLockRef.current = false;
    }
  }, [
    busy,
    dispatchedByName,
    driverId,
    driverName,
    lines,
    locale,
    navigation,
    shareGroups,
    sessionId,
    sigValid,
    transferRef,
    creditDestination,
  ]);

  const sortedDrivers = sortDeliveryDriversByName(drivers || []);
  const cartTotal = (lines || []).reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);

  return (
    <KioskSafeScroll
      scrollEnabled={!busy}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={styles.wrap}
      extraBottom={36}
    >
      <ProductionKioskTopBar
        title={tUi('deliveryFarmReturnSignatureTitle', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      <Pressable onPress={() => navigation.goBack()} style={kiosk.backRow} disabled={busy}>
        <Text style={kiosk.backText}>{tUi('back', locale)}</Text>
      </Pressable>

      <View style={kiosk.card}>
        <Text style={[kiosk.heroNumber, { textAlign }]}>{transferRef}</Text>
        <Text style={[kiosk.metaLine, { textAlign }]}>{tUi('deliveryFarmDriverOnlyHint', locale)}</Text>
      </View>

      <Text style={[kiosk.sectionTitle, { textAlign }]}>
        {tUi('deliveryFarmCartTitle', locale).replace('{n}', String(cartTotal))}
      </Text>
      {(lines || []).map((line) => {
        const key = String(line.assembly_id || line.name || '');
        return (
          <View key={key} style={kiosk.cartCard}>
            <Text style={[kiosk.cartProductTitle, { textAlign }]} numberOfLines={3}>
              {line.name || key}
            </Text>
            {line.family_sku ? (
              <Text style={[kiosk.cartMeta, { textAlign }]} numberOfLines={1}>
                {line.family_sku}
              </Text>
            ) : null}
            <Text style={[kiosk.cartMeta, { textAlign }]}>
              {tUi('deliveryQtyShort', locale).replace('{n}', String(line.quantity || 0))}
            </Text>
          </View>
        );
      })}

      <View style={[kiosk.field, styles.driverField]}>
        <Text style={[kiosk.label, { textAlign }]}>{tUi('deliveryDriver', locale)}</Text>
        <Pressable
          style={[
            kiosk.driverPickerBtn,
            driverName ? kiosk.driverPickerBtnSelected : null,
          ]}
          onPress={() => setDriverPickerOpen(true)}
          disabled={busy || driversLoading}
        >
          <Text
            style={[
              driverName ? kiosk.driverPickerValueText : kiosk.driverPickerPlaceholderText,
              { textAlign: 'center' },
            ]}
            numberOfLines={2}
          >
            {driverName || (driversLoading ? '…' : tUi('deliveryDriverPlaceholder', locale))}
          </Text>
        </Pressable>
      </View>

      {error ? <Text style={[kiosk.noticeErr, { textAlign }]}>{error}</Text> : null}

      <DeliverySignaturePad
        ref={padRef}
        locale={locale}
        textAlign={textAlign}
        onValidationChange={handleValidationChange}
      />

      <Pressable
        style={[styles.sendBtn, (!sigValid || busy) && styles.btnDisabled]}
        onPress={submit}
        disabled={!sigValid || busy}
      >
        {busy ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={styles.sendBtnText}>{tUi('deliveryFarmSend', locale)}</Text>
        )}
      </Pressable>

      <DriverPicker
        visible={driverPickerOpen}
        title={tUi('deliveryDriver', locale)}
        drivers={sortedDrivers}
        loading={driversLoading}
        locale={locale}
        textAlign={textAlign}
        selectedDriverId={driverId}
        onClose={() => setDriverPickerOpen(false)}
        onSelect={(d) => {
          setDriverId(String(d?.id || ''));
          setDriverName(String(d?.name || '').trim());
          setDriverPickerOpen(false);
        }}
      />
    </KioskSafeScroll>
  );
}

const styles = StyleSheet.create({
  wrap: { flexGrow: 1, paddingHorizontal: 16 },
  driverField: { marginTop: 8 },
  sendBtn: {
    marginTop: 16,
    minHeight: 52,
    borderRadius: 12,
    backgroundColor: '#047857',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnText: { color: '#fff', fontSize: 17, fontWeight: '800' },
  btnDisabled: { opacity: 0.5 },
});
