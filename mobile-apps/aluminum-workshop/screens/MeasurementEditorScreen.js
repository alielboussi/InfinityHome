import { useMemo, useState } from 'react';
import {
  Alert, Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Line, Text as SvgText } from 'react-native-svg';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import { kiosk } from '../components/kioskStyles';
import { kioskFooterBottomPad } from '../lib/kioskLayout';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { tUi } from '../lib/productionKioskI18n';
import { theme } from '../shared/theme';
import { formatAreaM2, sectionTotalM2 } from '../lib/aluminumMeasurementCalc';
import { submitMeasurement, upsertMeasurement } from '../services/aluminumApi';

const UNITS = ['mm', 'cm', 'm'];

export default function MeasurementEditorScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const initial = route?.params?.session || {};
  const [title, setTitle] = useState(initial.title || '');
  const [project, setProject] = useState(initial.project_reference || '');
  const [images, setImages] = useState(initial.images || []);
  const [width, setWidth] = useState('1500');
  const [height, setHeight] = useState('2100');
  const [widthUnit, setWidthUnit] = useState('mm');
  const [heightUnit, setHeightUnit] = useState('mm');
  const [qty, setQty] = useState('1');
  const [sections, setSections] = useState(initial.sections || []);
  const [busy, setBusy] = useState(false);

  const live = useMemo(() => {
    try {
      return sectionTotalM2({
        width, widthUnit, height, heightUnit, quantity: qty, deductionAreaM2: 0,
      });
    } catch {
      return null;
    }
  }, [width, height, widthUnit, heightUnit, qty]);

  const total = sections.reduce((s, row) => s + Number(row.section_total_m2 || 0), 0);

  const addPhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(tUi('quoteOrderFailed', locale), tUi('aluminumCameraDenied', locale));
      return;
    }
    const shot = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: false });
    if (shot.canceled || !shot.assets?.[0]?.uri) return;
    const uri = shot.assets[0].uri;
    setImages((prev) => [...prev, {
      id: `img-${Date.now()}`,
      url: uri,
      annotations: [{
        id: `ann-${Date.now()}`,
        start: { x: 0.15, y: 0.4 },
        end: { x: 0.85, y: 0.4 },
        originalValue: Number(width),
        originalUnit: widthUnit,
      }],
    }]);
  };

  const addSection = () => {
    if (!live) {
      Alert.alert(tUi('quoteOrderFailed', locale), tUi('aluminumInvalidDims', locale));
      return;
    }
    setSections((prev) => [...prev, {
      id: `sec-${Date.now()}`,
      label: `Section ${prev.length + 1}`,
      width: Number(width),
      width_unit: widthUnit,
      height: Number(height),
      height_unit: heightUnit,
      quantity: live.quantity,
      section_total_m2: live.sectionTotalM2,
      net_area_m2: live.netAreaM2,
    }]);
  };

  const persist = async (submit) => {
    setBusy(true);
    try {
      const payload = {
        id: initial.id,
        title: title || project || 'Measurements',
        project_reference: project,
        images,
        sections,
      };
      const saved = await upsertMeasurement(payload);
      const id = saved?.session?.id || initial.id;
      if (submit) {
        await submitMeasurement({ id, images, sections });
        Alert.alert(tUi('aluminumSubmitted', locale));
        navigation.goBack();
        return;
      }
      Alert.alert(tUi('save', locale));
    } catch (e) {
      Alert.alert(tUi('quoteOrderFailed', locale), e?.message || '');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[kiosk.screen, { paddingTop: insets.top + 8, paddingBottom: kioskFooterBottomPad(insets) }]}>
      <ProductionKioskTopBar
        title={tUi('dashAluminumMeasurements', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      <Pressable onPress={() => navigation.goBack()} style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
        <Text style={{ color: theme.textMuted }}>{tUi('aluminumBack', locale)}</Text>
      </Pressable>
      <ScrollView contentContainerStyle={{ padding: 16 }}>
        <TextInput value={title} onChangeText={setTitle} placeholder={tUi('aluminumMeasTitle', locale)} placeholderTextColor={theme.textMuted} style={styles.input} />
        <TextInput value={project} onChangeText={setProject} placeholder={tUi('aluminumProjectRef', locale)} placeholderTextColor={theme.textMuted} style={styles.input} />
        <Pressable style={kiosk.btn} onPress={addPhoto}><Text style={kiosk.btnText}>{tUi('aluminumCapturePhoto', locale)}</Text></Pressable>
        {images.map((img) => (
          <View key={img.id} style={{ marginTop: 12 }}>
            <View style={{ height: 180 }}>
              <Image source={{ uri: img.url }} style={StyleSheet.absoluteFill} resizeMode="contain" />
              <Svg width="100%" height="180" style={StyleSheet.absoluteFill}>
                {(img.annotations || []).map((ann) => (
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
                {(img.annotations || []).map((ann) => (
                  <SvgText
                    key={`${ann.id}-t`}
                    x="50%"
                    y="20"
                    fill="#fff"
                    fontSize="14"
                    textAnchor="middle"
                  >
                    {`${ann.originalValue} ${ann.originalUnit}`}
                  </SvgText>
                ))}
              </Svg>
            </View>
          </View>
        ))}
        <Text style={[styles.label, { textAlign }]}>{tUi('aluminumSectionDims', locale)}</Text>
        <View style={styles.row}>
          <TextInput value={width} onChangeText={setWidth} keyboardType="decimal-pad" style={[styles.input, { flex: 1 }]} />
          {UNITS.map((u) => (
            <Pressable key={`w-${u}`} style={[styles.chip, widthUnit === u && styles.chipOn]} onPress={() => setWidthUnit(u)}>
              <Text style={styles.chipText}>{u}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.row}>
          <TextInput value={height} onChangeText={setHeight} keyboardType="decimal-pad" style={[styles.input, { flex: 1 }]} />
          {UNITS.map((u) => (
            <Pressable key={`h-${u}`} style={[styles.chip, heightUnit === u && styles.chipOn]} onPress={() => setHeightUnit(u)}>
              <Text style={styles.chipText}>{u}</Text>
            </Pressable>
          ))}
        </View>
        <TextInput value={qty} onChangeText={setQty} keyboardType="number-pad" style={styles.input} placeholder="Qty" placeholderTextColor={theme.textMuted} />
        <Text style={kiosk.metaLine}>{live ? `${formatAreaM2(live.sectionTotalM2)} m²` : '—'}</Text>
        <Pressable style={[kiosk.btn, { marginTop: 8 }]} onPress={addSection}><Text style={kiosk.btnText}>{tUi('aluminumAddSection', locale)}</Text></Pressable>
        {sections.map((sec) => (
          <Text key={sec.id} style={[kiosk.metaLine, { marginTop: 6 }]}>
            {sec.label}: {sec.width} {sec.width_unit} × {sec.height} {sec.height_unit} × {sec.quantity} = {formatAreaM2(sec.section_total_m2)} m²
          </Text>
        ))}
        <Text style={[styles.total, { textAlign }]}>{tUi('aluminumProjectTotal', locale)}: {formatAreaM2(total)} m²</Text>
        <Pressable style={[kiosk.btn, { marginTop: 12 }]} disabled={busy} onPress={() => persist(false)}>
          <Text style={kiosk.btnText}>{tUi('save', locale)}</Text>
        </Pressable>
        <Pressable style={[kiosk.btn, { marginTop: 8 }]} disabled={busy} onPress={() => persist(true)}>
          <Text style={kiosk.btnText}>{tUi('aluminumSubmitMeas', locale)}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1, borderColor: '#334', borderRadius: 8, padding: 10, color: theme.text, marginBottom: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: '#223' },
  chipOn: { backgroundColor: '#1565c0' },
  chipText: { color: '#fff', fontWeight: '700' },
  label: { color: theme.text, marginTop: 8, marginBottom: 4, fontWeight: '600' },
  total: { color: theme.text, fontSize: 18, fontWeight: '800', marginTop: 12 },
});
