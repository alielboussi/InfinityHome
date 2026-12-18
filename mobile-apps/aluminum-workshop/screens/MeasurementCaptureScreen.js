import { useMemo, useState } from 'react';
import {
  Alert, Image, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { prepareCatalogPhotoForUpload } from '../shared/prepareCatalogPhotoUpload';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import MeasurementPhotoAnnotator from '../components/MeasurementPhotoAnnotator';
import { kiosk } from '../components/kioskStyles';
import { kioskFooterBottomPad } from '../lib/kioskLayout';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { tUi } from '../lib/productionKioskI18n';
import { theme } from '../shared/theme';
import { formatAreaM2 } from '../lib/aluminumMeasurementCalc';
import { annotationByKind, shotAreaM2, shotsToSections } from '../lib/measurementShot';
import { uploadMeasurementPhoto, upsertMeasurement } from '../services/aluminumApi';

export default function MeasurementCaptureScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const customerName = String(route?.params?.customerName || '').trim();
  const [sessionId, setSessionId] = useState(route?.params?.sessionId || '');
  const [shots, setShots] = useState(route?.params?.shots || []);
  const [draftUri, setDraftUri] = useState('');
  const [draftAnns, setDraftAnns] = useState([]);
  const [pendingKind, setPendingKind] = useState('width');
  const [busy, setBusy] = useState(false);

  const total = useMemo(() => shots.reduce((s, row) => s + shotAreaM2(row), 0), [shots]);
  const canSaveDraft = Boolean(
    draftUri
    && annotationByKind(draftAnns, 'width')
    && annotationByKind(draftAnns, 'height')
    && Number(annotationByKind(draftAnns, 'width')?.originalValue) > 0
    && Number(annotationByKind(draftAnns, 'height')?.originalValue) > 0,
  );

  const capture = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert(tUi('quoteOrderFailed', locale), tUi('aluminumCameraDenied', locale));
      return;
    }
    const shot = await ImagePicker.launchCameraAsync({ quality: 0.75, base64: false });
    if (shot.canceled || !shot.assets?.[0]?.uri) return;
    setDraftUri(shot.assets[0].uri);
    setDraftAnns([]);
    setPendingKind('width');
  };

  const persistDraftSession = async (nextShots, knownId) => {
    const payload = {
      id: knownId || sessionId || undefined,
      title: customerName,
      project_reference: customerName,
      images: nextShots,
      sections: shotsToSections(nextShots),
    };
    const saved = await upsertMeasurement(payload);
    const id = saved?.session?.id || knownId || sessionId;
    if (id) setSessionId(id);
    return id;
  };

  const saveDraftPhoto = async () => {
    if (!canSaveDraft) {
      Alert.alert(tUi('quoteOrderFailed', locale), tUi('aluminumAnnotateWH', locale));
      return;
    }
    setBusy(true);
    try {
      let id = sessionId;
      if (!id) id = await persistDraftSession(shots);
      const b64 = await prepareCatalogPhotoForUpload({ uri: draftUri });
      const uploaded = await uploadMeasurementPhoto({
        sessionId: id,
        imageBase64: b64,
      });
      const next = [...shots, {
        id: uploaded.image_id || `img-${Date.now()}`,
        url: uploaded.image_url || draftUri,
        annotations: draftAnns,
        quantity: 1,
      }];
      setShots(next);
      setDraftUri('');
      setDraftAnns([]);
      setPendingKind('width');
      await persistDraftSession(next, id);
    } catch (e) {
      Alert.alert(tUi('quoteOrderFailed', locale), e?.message || '');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={[kiosk.screen, { paddingTop: insets.top + 8, paddingBottom: kioskFooterBottomPad(insets) }]}>
      <ProductionKioskTopBar
        title={customerName}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
        {!draftUri ? (
          <Pressable style={kiosk.btn} onPress={capture}>
            <Text style={kiosk.btnText}>{tUi('aluminumCapturePhoto', locale)}</Text>
          </Pressable>
        ) : (
          <>
            <MeasurementPhotoAnnotator
              uri={draftUri}
              annotations={draftAnns}
              onChange={setDraftAnns}
              pendingKind={pendingKind}
              onPendingKind={setPendingKind}
            />
            <Pressable
              style={[kiosk.btn, { marginTop: 12 }, (!canSaveDraft || busy) && { opacity: 0.45 }]}
              disabled={!canSaveDraft || busy}
              onPress={saveDraftPhoto}
            >
              <Text style={kiosk.btnText}>{tUi('aluminumSavePhoto', locale)}</Text>
            </Pressable>
          </>
        )}

        {shots.map((shot, idx) => (
          <View key={shot.id} style={styles.saved}>
            <Image source={{ uri: shot.url }} style={styles.thumb} />
            <Text style={[kiosk.metaLine, { textAlign }]}>
              {idx + 1}. W {annotationByKind(shot.annotations, 'width')?.originalValue}
              {' × H '}
              {annotationByKind(shot.annotations, 'height')?.originalValue}
              {' = '}
              {formatAreaM2(shotAreaM2(shot))} m²
            </Text>
          </View>
        ))}

        <Pressable
          style={[kiosk.btn, { marginTop: 16 }, (!shots.length || draftUri) && { opacity: 0.45 }]}
          disabled={!shots.length || Boolean(draftUri)}
          onPress={() => navigation.navigate('MeasurementReview', {
            sessionId,
            customerName,
            shots,
          })}
        >
          <Text style={kiosk.btnText}>{tUi('aluminumReview', locale)}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  saved: { marginTop: 14, borderTopWidth: 1, borderTopColor: '#334', paddingTop: 10 },
  thumb: { width: '100%', height: 140, borderRadius: 8, backgroundColor: '#111' },
});
