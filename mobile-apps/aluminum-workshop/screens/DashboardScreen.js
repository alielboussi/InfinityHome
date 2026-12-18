import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../components/ProductionKioskTopBar';
import { kiosk, KIOSK_ICON_BLUE } from '../components/kioskStyles';
import { kioskFooterBottomPad } from '../lib/kioskLayout';
import { useProductionDashboardTileLayout } from '../lib/productionDashLayout';
import { theme } from '../shared/theme';
import { isWorkshopOrDeliveryScreenAllowed } from '../shared/mobileAccessManifest';
import { useProductionKioskLocale } from '../hooks/useProductionKioskLocale';
import { tUi } from '../lib/productionKioskI18n';
import ProductionPressableHint from '../lib/ProductionPressableHint';

function DashboardTile({
  icon, title, width, height, onPress, hintKey, locale, textAlign,
}) {
  const iconSize = Math.round(Math.min(44, height * 0.32));
  return (
    <ProductionPressableHint
      hintKey={hintKey}
      locale={locale}
      textAlign={textAlign}
      onPress={onPress}
      style={({ pressed }) => [
        kiosk.dashTile,
        kiosk.dashTileCard,
        { width, height },
        pressed && kiosk.dashTilePressed,
      ]}
    >
      <MaterialCommunityIcons
        name={icon}
        size={iconSize}
        color={KIOSK_ICON_BLUE}
        style={kiosk.dashTileIcon}
      />
      <Text style={kiosk.dashBtnText} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.72}>
        {title}
      </Text>
    </ProductionPressableHint>
  );
}

export default function DashboardScreen({
  navigation, grant, userDisplayName, userEmail, allowed, onRefreshAccess, accessHint,
}) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, textAlign } = useProductionKioskLocale();
  const allTiles = [
    {
      key: 'orders',
      screenId: 'aluminum_orders',
      icon: 'clipboard-list-outline',
      title: tUi('dashUnifiedOrders', locale),
      onPress: () => navigation.navigate('Jobs'),
    },
    {
      key: 'stock',
      screenId: 'aluminum_warehouse_stock',
      icon: 'warehouse',
      title: tUi('dashAluminumStock', locale),
      onPress: () => navigation.navigate('WarehouseStock'),
    },
    {
      key: 'meas',
      screenId: 'aluminum_measurements',
      icon: 'ruler-square',
      title: tUi('dashAluminumMeasurements', locale),
      onPress: () => navigation.navigate('Measurements'),
    },
  ];
  const tiles = grant
    ? allTiles.filter((t) => isWorkshopOrDeliveryScreenAllowed(grant, t.screenId, 'aluminum_workshop_app'))
    : allTiles;
  const { tileWidth, tileHeight, gap, contentWidth } = useProductionDashboardTileLayout(Math.max(1, tiles.length));

  if (!allowed) {
    return (
      <View style={[kiosk.screen, styles.root, {
        paddingTop: insets.top + 16,
        paddingBottom: kioskFooterBottomPad(insets) + 16,
        paddingHorizontal: 20,
      }]}
      >
        <ProductionKioskTopBar
          title={tUi('dashAluminumTitle', locale)}
          locale={locale}
          onToggleLocale={toggleLocale}
        />
        <Text style={[kiosk.noticeErr, { textAlign: 'center' }]}>{tUi('accessDenied', locale)}</Text>
        {accessHint ? <Text style={[styles.hint, { textAlign: 'center' }]}>{accessHint}</Text> : null}
        {typeof onRefreshAccess === 'function' ? (
          <Pressable style={[kiosk.btn, { marginTop: 16 }]} onPress={() => onRefreshAccess()}>
            <Text style={kiosk.btnText}>{tUi('retryAccess', locale)}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={[kiosk.screen, styles.root, {
      paddingTop: insets.top + 8,
      paddingBottom: kioskFooterBottomPad(insets) + 8,
    }]}
    >
      <ProductionKioskTopBar
        title={tUi('dashAluminumTitle', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      {(userDisplayName || userEmail) ? (
        <Text style={[styles.user, { textAlign: 'center' }]} numberOfLines={1}>
          {userDisplayName || userEmail}
        </Text>
      ) : null}
      <ScrollView contentContainerStyle={styles.gridScroll} showsVerticalScrollIndicator={false}>
        <View style={[kiosk.dashGrid, { gap, width: contentWidth, marginTop: 0 }]}>
          {tiles.map((t) => (
            <DashboardTile
              key={t.key}
              icon={t.icon}
              title={t.title}
              hintKey="dashTileHint_orders"
              locale={locale}
              textAlign={textAlign}
              width={tileWidth}
              height={tileHeight}
              onPress={t.onPress}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  gridScroll: {
    flexGrow: 1, alignItems: 'center', justifyContent: 'flex-start', paddingHorizontal: 20, paddingTop: 8,
  },
  user: { color: theme.textMuted, marginBottom: 4, fontSize: 15, fontWeight: '500' },
  hint: { color: theme.textMuted, marginTop: 10, fontSize: 13, lineHeight: 18 },
});
