import { useCallback, useMemo, useState } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import OrdersScreenShell from '../components/OrdersScreenShell';
import { kiosk } from '../components/kioskStyles';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { tUi } from '../lib/productionKioskI18n';
import { theme } from '../shared/theme';
import {
  createOrdersShowroomQuote,
  fetchOrdersShowroomFloor2,
} from '../services/ordersApi';

function productImage(p) {
  return String(p?.floor2_image_url || p?.image_url || '').trim();
}

export default function ShowroomOrderCreateScreen({
  navigation,
  allowed,
  accessHint,
  onRefreshAccess,
}) {
  const { locale, toggleLocale } = useProductionKioskLocale();
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState([]);
  const [busy, setBusy] = useState(false);
  const [sourceMode, setSourceMode] = useState(null);
  const [workshopRoute, setWorkshopRoute] = useState('');

  const load = useCallback(async () => {
    if (!allowed) return;
    setLoading(true);
    setError('');
    try {
      const list = await fetchOrdersShowroomFloor2();
      setProducts(Array.isArray(list) ? list : []);
    } catch (e) {
      setError(e?.message || tUi('loadFailed', locale));
      setProducts([]);
    } finally {
      setLoading(false);
    }
  }, [allowed, locale]);

  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q || !workshopRoute) return [];
    return products.filter((p) => {
      const name = String(p.name || '').toLowerCase();
      const sku = String(p.family_sku || '').toLowerCase();
      const route = String(p.workshop_route || 'carpentry').toLowerCase();
      if (route !== workshopRoute) return false;
      return name.includes(q) || sku.includes(q);
    });
  }, [products, search, workshopRoute]);

  const addLine = (product) => {
    if (!workshopRoute) {
      Alert.alert(tUi('showroomSelectWorkshopTitle', locale), tUi('showroomSelectWorkshopBody', locale));
      return;
    }
    const aid = String(product.assembly_id || '').trim();
    if (!aid) return;
    const stockQty = Math.max(0, Number(product.quantity) || 0);
    const route = String(product.workshop_route || 'carpentry').toLowerCase();
    if (route !== workshopRoute) {
      Alert.alert(
        tUi('showroomMixedWorkshopTitle', locale),
        tUi('showroomMixedWorkshopBody', locale),
      );
      return;
    }
    if (cart.some((c) => c.assembly_id === aid)) return;
    if (stockQty < 1) {
      Alert.alert(tUi('loadFailed', locale), `No Floor 2 stock for "${product.name}".`);
      return;
    }
    setCart((prev) => [...prev, {
      assembly_id: aid,
      name: product.name,
      route: workshopRoute,
      stockQty,
      quantity: 1,
      description: '',
      image_urls: [productImage(product)].filter(Boolean),
      image_url: productImage(product),
    }]);
  };

  const setLineQty = (aid, text) => {
    const n = Math.max(1, Math.floor(Number(text) || 1));
    setCart((prev) => prev.map((l) => {
      if ((l.assembly_id || l.id) !== aid) return l;
      const cap = Math.max(1, Math.floor(Number(l.stockQty) || 0) || 1);
      return { ...l, quantity: Math.min(n, cap) };
    }));
  };

  const removeLine = (aid) => setCart((prev) => prev.filter((l) => (l.assembly_id || l.id) !== aid));

  const submit = async () => {
    if (!workshopRoute) {
      Alert.alert(tUi('showroomSelectWorkshopTitle', locale), tUi('showroomSelectWorkshopBody', locale));
      return;
    }
    if (!cart.length || busy) return;
    const overStock = cart.find((l) => l.assembly_id && Number(l.quantity) > Number(l.stockQty || 0));
    if (overStock) {
      Alert.alert(
        tUi('loadFailed', locale),
        `Floor 2 stock for "${overStock.name}" is ${overStock.stockQty || 0}. Reduce qty before sending.`,
      );
      return;
    }
    setBusy(true);
    try {
      const res = await createOrdersShowroomQuote(
        cart.map((l) => ({
          assembly_id: l.assembly_id || undefined,
          name: l.name,
          quantity: l.quantity,
          route: workshopRoute,
          description: l.description,
          line_image_urls: l.image_urls || (l.image_url ? [l.image_url] : []),
          line_image_url: l.image_url || (l.image_urls || [])[0] || '',
        })),
      );
      const dept = res.route === 'carpentry' ? tUi('routeCarpentry', locale) : tUi('routeUpholstery', locale);
      Alert.alert(
        tUi('showroomCreatedTitle', locale),
        `${res.quote_number || ''}\n${tUi('showroomCreatedSent', locale)} ${dept}.`,
        [{
          text: tUi('close', locale),
          onPress: () => navigation.navigate('ShowroomOrders'),
        }],
      );
      setCart([]);
    } catch (e) {
      Alert.alert(tUi('loadFailed', locale), e?.message || '');
    } finally {
      setBusy(false);
    }
  };

  return (
    <OrdersScreenShell
      title={tUi('tileNewShowroomOrder', locale)}
      locale={locale}
      onToggleLocale={toggleLocale}
      navigation={navigation}
      allowed={allowed}
      accessHint={accessHint}
      onRefreshAccess={onRefreshAccess}
    >
      {!sourceMode ? (
        <View style={{ marginBottom: 16 }}>
          <Text style={[kiosk.hint, { marginBottom: 10 }]}>{tUi('showroomChooseSource', locale)}</Text>
          <Pressable style={[kiosk.btn, { marginBottom: 8 }]} onPress={() => { setSourceMode('floor2'); setCart([]); setWorkshopRoute(''); }}>
            <Text style={kiosk.btnText}>{tUi('showroomSourceFloor2', locale)}</Text>
          </Pressable>
          <Pressable style={kiosk.btn} onPress={() => { setSourceMode('new'); setCart([]); setWorkshopRoute(''); }}>
            <Text style={kiosk.btnText}>{tUi('showroomSourceNew', locale)}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          <Pressable onPress={() => { setSourceMode('floor2'); setCart([]); setWorkshopRoute(''); }}>
            <Text style={{ fontWeight: sourceMode === 'floor2' ? '800' : '600', color: theme.primary }}>
              {tUi('showroomSourceFloor2', locale)}
            </Text>
          </Pressable>
          <Pressable onPress={() => { setSourceMode('new'); setCart([]); setWorkshopRoute(''); }}>
            <Text style={{ fontWeight: sourceMode === 'new' ? '800' : '600', color: theme.primary }}>
              {tUi('showroomSourceNew', locale)}
            </Text>
          </Pressable>
        </View>
      )}
      {sourceMode === 'new' ? (
        <Text style={[kiosk.hint, { marginBottom: 8 }]}>{tUi('showroomNewIntro', locale)}</Text>
      ) : null}
      {sourceMode ? (
        <View style={{ marginBottom: 12 }}>
          <Text style={[kiosk.hint, { marginBottom: 8, fontWeight: '800' }]}>{tUi('workshopRoute', locale)}</Text>
          {['upholstery', 'carpentry', 'aluminum'].map((id) => (
            <Pressable
              key={id}
              style={[kiosk.btn, { marginBottom: 8 }, workshopRoute === id ? null : { opacity: 0.72 }]}
              onPress={() => { setWorkshopRoute(id); setCart([]); }}
            >
              <Text style={kiosk.btnText}>
                {id === 'upholstery' ? tUi('routeUpholstery', locale)
                  : id === 'carpentry' ? tUi('routeCarpentry', locale)
                    : tUi('routeAluminum', locale)}
              </Text>
            </Pressable>
          ))}
          {!workshopRoute ? (
            <Text style={kiosk.hint}>{tUi('showroomSelectWorkshopBody', locale)}</Text>
          ) : null}
        </View>
      ) : null}
      {sourceMode === 'floor2' && workshopRoute ? (
      <>
      <Text style={[kiosk.hint, { marginBottom: 8 }]}>{tUi('showroomCreateIntro', locale)}</Text>
      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder={tUi('showroomFloor2Search', locale)}
        placeholderTextColor={theme.textDim}
        style={[kiosk.input, { marginBottom: 10 }]}
      />
      {error ? <Text style={kiosk.noticeErr}>{error}</Text> : null}
      {loading && !products.length ? (
        <ActivityIndicator color={theme.primary} />
      ) : (
        <FlatList
          style={{ flex: 1, maxHeight: 280 }}
          data={filtered}
          keyExtractor={(item) => String(item.assembly_id)}
          ListEmptyComponent={(
            <Text style={kiosk.hint}>
              {search.trim() ? tUi('showroomFloor2Empty', locale) : tUi('showroomFloor2SearchHint', locale)}
            </Text>
          )}
          renderItem={({ item }) => {
            const inCart = cart.some((c) => c.assembly_id === item.assembly_id);
            const stockQty = Math.max(0, Number(item.quantity) || 0);
            const img = productImage(item);
            const route = item.workshop_route === 'upholstery'
              ? tUi('routeUpholstery', locale)
              : tUi('routeCarpentry', locale);
            return (
              <Pressable
                style={[kiosk.card, styles.pickRow, inCart && styles.pickDisabled]}
                disabled={inCart}
                onPress={() => addLine(item)}
              >
                {img ? <Image source={{ uri: img }} style={styles.thumb} resizeMode="cover" /> : null}
                <Text style={styles.pickName}>{item.name}</Text>
                <Text style={kiosk.hint}>
                  {tUi('showroomStockLabel', locale)}: {stockQty} · {route}
                </Text>
              </Pressable>
            );
          }}
        />
      )}
      </> : null}

      {sourceMode === 'new' && workshopRoute ? (
        <Pressable
          style={[kiosk.btn, { marginBottom: 10 }]}
          onPress={() => setCart((prev) => [...prev, {
            assembly_id: '',
            id: `custom-${Date.now()}`,
            name: 'Showroom product',
            route: workshopRoute,
            quantity: 1,
            description: '',
            image_urls: [],
          }])}
        >
          <Text style={kiosk.btnText}>{tUi('showroomAddLine', locale)}</Text>
        </Pressable>
      ) : null}

      {sourceMode ? (
      <>
      <Text style={[styles.cartTitle, { color: theme.text }]}>{tUi('showroomCartTitle', locale)}</Text>
      {!cart.length ? (
        <Text style={kiosk.hint}>{tUi('showroomCartEmpty', locale)}</Text>
      ) : (
        cart.map((line) => (
          <View key={line.assembly_id || line.id} style={[kiosk.card, styles.cartLine]}>
            {(line.image_url || line.image_urls?.[0]) ? (
              <Image source={{ uri: line.image_url || line.image_urls[0] }} style={styles.cartThumb} resizeMode="cover" />
            ) : null}
            <Text style={styles.pickName}>{line.name}</Text>
            <TextInput
              value={line.description || ''}
              onChangeText={(t) => setCart((prev) => prev.map((l) => (
                (l.assembly_id || l.id) === (line.assembly_id || line.id) ? { ...l, description: t } : l
              )))}
              placeholder={tUi('showroomDescription', locale)}
              placeholderTextColor={theme.textDim}
              style={[kiosk.input, { marginTop: 6, minHeight: 64 }]}
              multiline
            />
            <View style={styles.qtyRow}>
              <Text style={kiosk.hint}>{tUi('qty', locale)}</Text>
              <TextInput
                keyboardType="number-pad"
                value={String(line.quantity)}
                onChangeText={(t) => setLineQty(line.assembly_id || line.id, t)}
                style={[kiosk.input, styles.qtyInput]}
              />
              {line.assembly_id ? (
                <Text style={kiosk.hint}>
                  {tUi('showroomStockLabel', locale)}: {line.stockQty ?? 0}
                </Text>
              ) : null}
            </View>
            <Pressable onPress={() => removeLine(line.assembly_id || line.id)}>
              <Text style={{ color: theme.primary, fontWeight: '700' }}>{tUi('remove', locale)}</Text>
            </Pressable>
          </View>
        ))
      )}
      </>
      ) : null}

      {sourceMode ? (
      <Pressable
        style={[kiosk.btn, styles.submitBtn, (!workshopRoute || !cart.length || busy) && styles.submitDisabled]}
        disabled={!workshopRoute || !cart.length || busy}
        onPress={submit}
      >
        <Text style={kiosk.btnText}>
          {busy ? tUi('saving', locale) : tUi('showroomCreateSubmit', locale)}
        </Text>
      </Pressable>
      ) : null}
    </OrdersScreenShell>
  );
}

const styles = StyleSheet.create({
  pickRow: { marginBottom: 8 },
  pickDisabled: { opacity: 0.45 },
  thumb: { width: '100%', height: 100, borderRadius: 8, marginBottom: 6, backgroundColor: '#e2e8f0' },
  pickName: { fontWeight: '700', fontSize: 15, color: theme.text },
  cartTitle: { fontWeight: '800', fontSize: 16, marginTop: 12, marginBottom: 6 },
  cartLine: { marginBottom: 8 },
  cartThumb: { width: 72, height: 72, borderRadius: 6, marginBottom: 6 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 6 },
  qtyInput: { width: 64, minHeight: 40, textAlign: 'center' },
  submitBtn: { marginTop: 12, marginBottom: 24, backgroundColor: '#1565c0' },
  submitDisabled: { opacity: 0.5 },
});