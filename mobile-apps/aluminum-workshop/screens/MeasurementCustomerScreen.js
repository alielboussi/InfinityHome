import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import { kiosk } from '../components/kioskStyles';
import { kioskFooterBottomPad } from '../lib/kioskLayout';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { tUi } from '../lib/productionKioskI18n';
import { theme } from '../shared/theme';
import { isFullPersonName, titleCasePersonName } from '../lib/titleCasePersonName';

export default function MeasurementCustomerScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const [name, setName] = useState('');
  const ready = isFullPersonName(name);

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
      <View style={{ padding: 16 }}>
        <Text style={[styles.label, { textAlign }]}>{tUi('aluminumCustomerName', locale)}</Text>
        <TextInput
          value={name}
          autoFocus
          autoCapitalize="words"
          onChangeText={(t) => setName(titleCasePersonName(t))}
          placeholder={tUi('aluminumNameHint', locale)}
          placeholderTextColor={theme.textMuted}
          style={styles.input}
        />
        <Pressable
          style={[kiosk.btn, !ready && { opacity: 0.45 }]}
          disabled={!ready}
          onPress={() => navigation.replace('MeasurementCapture', { customerName: name.trim() })}
        >
          <Text style={kiosk.btnText}>{tUi('aluminumNext', locale)}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: theme.text, fontWeight: '700', marginBottom: 8, fontSize: 16 },
  input: {
    borderWidth: 1, borderColor: '#334', borderRadius: 8, padding: 14, color: theme.text, marginBottom: 16, fontSize: 18,
  },
});
