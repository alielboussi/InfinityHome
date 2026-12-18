import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import { kiosk } from '../components/kioskStyles';
import { kioskFooterBottomPad } from '../lib/kioskLayout';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { tUi } from '../lib/productionKioskI18n';
import { theme } from '../shared/theme';
import { formatAreaM2 } from '../lib/aluminumMeasurementCalc';
import { listMeasurements } from '../services/aluminumApi';

export default function MeasurementsScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const [rows, setRows] = useState([]);

  useFocusEffect(useCallback(() => {
    let alive = true;
    listMeasurements().then((list) => { if (alive) setRows(list); }).catch(() => {});
    return () => { alive = false; };
  }, []));

  return (
    <View style={[kiosk.screen, { paddingTop: insets.top + 8, paddingBottom: kioskFooterBottomPad(insets) }]}>
      <ProductionKioskTopBar
        title={tUi('dashAluminumMeasurements', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      <Pressable onPress={() => navigation.navigate('Dashboard')} style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
        <Text style={{ color: theme.textMuted }}>{tUi('aluminumBack', locale)}</Text>
      </Pressable>
      <Pressable style={[kiosk.btn, { margin: 16 }]} onPress={() => navigation.navigate('MeasurementCustomer')}>
        <Text style={kiosk.btnText}>{tUi('aluminumNewMeasurement', locale)}</Text>
      </Pressable>
      <FlatList
        data={rows}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={{ paddingHorizontal: 16 }}
        ListEmptyComponent={<Text style={[kiosk.hint, { textAlign }]}>{tUi('emptyList', locale)}</Text>}
        renderItem={({ item }) => (
          <Pressable
            style={[kiosk.card, styles.card]}
            onPress={() => {
              if (item.status === 'submitted') {
                navigation.navigate('MeasurementReview', {
                  sessionId: item.id,
                  customerName: item.project_reference || item.title,
                  shots: item.images || [],
                  notes: item.notes || '',
                  readOnly: true,
                });
                return;
              }
              navigation.navigate('MeasurementCapture', {
                sessionId: item.id,
                customerName: item.project_reference || item.title,
                shots: item.images || [],
              });
            }}
          >
            <Text style={[styles.title, { textAlign }]}>{item.title || item.project_reference || item.id}</Text>
            <Text style={[kiosk.metaLine, { textAlign }]}>{item.status} · {formatAreaM2(item.total_area_m2)} m²</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { marginBottom: 10 },
  title: { color: theme.text, fontWeight: '700', fontSize: 16 },
});
