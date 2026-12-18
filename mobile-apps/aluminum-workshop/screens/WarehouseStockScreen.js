import { useCallback, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator, FlatList, Image, Pressable, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import { kiosk } from '../components/kioskStyles';
import { kioskFooterBottomPad } from '../lib/kioskLayout';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { tUi } from '../lib/productionKioskI18n';
import { theme } from '../shared/theme';
import { fetchAluminumStock } from '../services/aluminumApi';

export default function WarehouseStockScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const [items, setItems] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);

  useFocusEffect(useCallback(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const rows = await fetchAluminumStock();
        if (alive) setItems(rows);
      } catch {
        if (alive) setItems([]);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, []));

  const filtered = items.filter((row) => {
    const blob = `${row.name || ''} ${row.sku || ''}`.toLowerCase();
    return blob.includes(String(q || '').trim().toLowerCase());
  });

  return (
    <View style={[kiosk.screen, { paddingTop: insets.top + 8, paddingBottom: kioskFooterBottomPad(insets) }]}>
      <ProductionKioskTopBar
        title={tUi('dashAluminumStock', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      <Pressable onPress={() => navigation.navigate('Dashboard')} style={{ paddingHorizontal: 16, paddingBottom: 8 }}>
        <Text style={{ color: theme.textMuted }}>{tUi('aluminumBack', locale)}</Text>
      </Pressable>
      <TextInput
        value={q}
        onChangeText={setQ}
        placeholder={tUi('search', locale)}
        placeholderTextColor={theme.textMuted}
        style={styles.search}
      />
      {loading ? <ActivityIndicator color={theme.primary} /> : (
        <FlatList
          data={filtered}
          numColumns={2}
          columnWrapperStyle={{ gap: 0 }}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={{ padding: 12 }}
          ListEmptyComponent={<Text style={[kiosk.hint, { textAlign }]}>{tUi('aluminumStockEmpty', locale)}</Text>}
          renderItem={({ item }) => (
            <View style={styles.card}>
              {item.image_url ? (
                <Image source={{ uri: item.image_url }} style={styles.thumb} />
              ) : <View style={[styles.thumb, styles.thumbEmpty]} />}
              <Text style={styles.name} numberOfLines={2}>{item.name}</Text>
              <Text style={styles.meta}>{item.sku}</Text>
              <Text style={styles.meta}>{item.source_kind === 'storeroom' ? 'Storeroom' : 'Warehouse'}</Text>
              <Text style={styles.qty}>{Number(item.qty) || 0} {item.uom || ''}</Text>
            </View>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  search: {
    marginHorizontal: 16, marginBottom: 8, borderWidth: 1, borderColor: '#334',
    borderRadius: 8, padding: 10, color: theme.text,
  },
  card: {
    flex: 1, margin: 6, backgroundColor: theme.card, borderRadius: 12, padding: 8, maxWidth: '48%',
  },
  thumb: { width: '100%', height: 90, borderRadius: 8, backgroundColor: '#111' },
  thumbEmpty: { backgroundColor: '#222' },
  name: { color: theme.text, fontWeight: '700', marginTop: 6 },
  meta: { color: theme.textMuted, fontSize: 12 },
  qty: { color: theme.text, marginTop: 4, fontWeight: '600' },
});
