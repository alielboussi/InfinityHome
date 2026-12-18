import { useMemo, useState } from 'react';
import {
  Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import Svg, { Line, Text as SvgText } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import { kiosk } from '../components/kioskStyles';
import { kioskFooterBottomPad } from '../lib/kioskLayout';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { tUi } from '../lib/productionKioskI18n';
import { theme } from '../shared/theme';
import { formatAreaM2 } from '../lib/aluminumMeasurementCalc';
import { shotAreaM2, shotsToSections } from '../lib/measurementShot';
import { submitMeasurement, upsertMeasurement } from '../services/aluminumApi';

export default function MeasurementReviewScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const customerName = String(route?.params?.customerName || '').trim();
  const sessionId = route?.params?.sessionId;
  const shots = route?.params?.shots || [];
  const readOnly = Boolean(route?.params?.readOnly);
  const [notes, setNotes] = useState(route?.params?.notes || '');
  const [busy, setBusy] = useState(false);
  const total = useMemo(() => shots.reduce((s, row) => s + shotAreaM2(row), 0), [shots]);

  const submit = async () => {
    setBusy(true);
    try {
      await upsertMeasurement({
        id: sessionId,
        title: customerName,
        project_reference: customerName,
        notes,
        images: shots,
        sections: shotsToSections(shots),
      });
      await submitMeasurement({
        id: sessionId,
        notes,
        images: shots,
        sections: shotsToSections(shots),
      });
      Alert.alert(tUi('aluminumSubmitted', locale));
      navigation.navigate('Measurements');
    } catch (e) {
      Alert.alert(tUi('quoteOrderFailed', locale), e?.message || '');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[kiosk.screen, { paddingTop: insets.top + 8, paddingBottom: kioskFooterBottomPad(insets) }]}>
      <ProductionKioskTopBar
        title={tUi('aluminumReview', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <Text style={[styles.h, { textAlign }]}>{customerName}</Text>
        <Text style={[styles.total, { textAlign }]}>{tUi('aluminumProjectTotal', locale)}: {formatAreaM2(total)} m²</Text>
        {shots.map((shot, idx) => (
          <View key={shot.id} style={{ marginTop: 14 }}>
            <Text style={[kiosk.metaLine, { textAlign }]}>
              {idx + 1}. {formatAreaM2(shotAreaM2(shot))} m²
            </Text>
            <View style={{ height: 200 }}>
              <Image source={{ uri: shot.url }} style={StyleSheet.absoluteFill} resizeMode="contain" />
              <Svg width="100%" height="200" style={StyleSheet.absoluteFill}>
                {(shot.annotations || []).map((ann) => (
                  <Line
                    key={ann.id}
                    x1={`${(ann.start?.x || 0) * 100}%`}
                    y1={`${(ann.start?.y || 0) * 100}%`}
                    x2={`${(ann.end?.x || 0) * 100}%`}
                    y2={`${(ann.end?.y || 0) * 100}%`}
                    stroke="#38bdf8"
                    strokeWidth="3"
                  />
                ))}
                {(shot.annotations || []).map((ann) => (
                  <SvgText
                    key={`${ann.id}-t`}
                    x={`${(((ann.start?.x || 0) + (ann.end?.x || 0)) / 2) * 100}%`}
                    y={`${(((ann.start?.y || 0) + (ann.end?.y || 0)) / 2) * 100}%`}
                    fill="#fff"
                    fontSize="13"
                    textAnchor="middle"
                  >
                    {`${String(ann.kind || '').toUpperCase()} ${ann.originalValue} ${ann.originalUnit}`}
                  </SvgText>
                ))}
              </Svg>
            </View>
          </View>
        ))}
        <Text style={[styles.label, { textAlign }]}>{tUi('aluminumNotes', locale)}</Text>
        {readOnly ? (
          notes ? <Text style={[styles.notesView, { textAlign }]}>{notes}</Text> : null
        ) : (
          <TextInput
            value={notes}
            onChangeText={setNotes}
            multiline
            textAlignVertical="top"
            placeholder={tUi('aluminumNotesHint', locale)}
            placeholderTextColor={theme.textMuted}
            style={styles.notes}
          />
        )}
        {!readOnly ? (
          <Pressable style={[kiosk.btn, { marginTop: 16 }]} disabled={busy} onPress={submit}>
            <Text style={kiosk.btnText}>{tUi('aluminumSubmitMeas', locale)}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  h: { color: theme.text, fontSize: 20, fontWeight: '800' },
  total: { color: theme.text, fontSize: 18, fontWeight: '800', marginTop: 8, marginBottom: 8 },
  label: { color: theme.text, fontWeight: '700', marginTop: 16, marginBottom: 6 },
  notes: {
    minHeight: 110, borderWidth: 1, borderColor: '#334', borderRadius: 8, padding: 12, color: theme.text,
  },
  notesView: { color: theme.text, fontSize: 16, lineHeight: 22, marginTop: 4 },
});
