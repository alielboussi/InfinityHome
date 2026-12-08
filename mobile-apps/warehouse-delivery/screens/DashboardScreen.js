import { useCallback, useEffect } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ProductionKioskTopBar from '../deliveryKit/components/ProductionKioskTopBar';
import { kiosk, KIOSK_ICON_BLUE } from '../deliveryKit/components/kioskStyles';
import { kioskFooterBottomPad } from '../deliveryKit/lib/kioskLayout';
import { useProductionDashboardTileLayout } from '../deliveryKit/lib/productionDashLayout';
import { useProductionKioskLocale } from '../deliveryKit/hooks/useProductionKioskLocale';
import { tUi } from '../deliveryKit/lib/productionKioskI18n';
import { outputDeliveryNote } from '../deliveryKit/lib/deliveryNoteOutput';
import {
  isWorkshopOrDeliveryScreenAllowed,
} from '../shared/mobileAccessManifest';
import { theme } from '../shared/theme';
import { useDashboardNotificationBadges } from '../shared/hooks/useDashboardNotificationBadges';
import DashboardTileBadge from '../shared/components/DashboardTileBadge';
import {
  DELIVERY_ORDERS_HUB_SCREEN_IDS,
  isWorkshopOrdersHubAllowed,
  sumDashboardBadgeCounts,
} from '../shared/lib/workshopOrdersHubAccess';

function DashboardTile({
  icon, title, width, height, onPress, badgeCount = 0,
}) {
  const iconSize = Math.round(Math.min(44, height * 0.32));
  return (
    <Pressable
      style={({ pressed }) => [
        kiosk.dashTile,
        kiosk.dashTileCard,
        { width, height },
        pressed && kiosk.dashTilePressed,
      ]}
      onPress={onPress}
      accessibilityRole="button"
    >
      <DashboardTileBadge count={badgeCount} />
      <MaterialCommunityIcons
        name={icon}
        size={iconSize}
        color={KIOSK_ICON_BLUE}
        style={kiosk.dashTileIcon}
      />
      <Text
        style={kiosk.dashBtnText}
        numberOfLines={3}
        adjustsFontSizeToFit
        minimumFontScale={0.72}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export default function DashboardScreen({
  navigation,
  route,
  grant,
  userDisplayName,
  userEmail,
  allowed,
  onRefreshAccess,
  accessHint,
  accessBlockReason = 'unknown',
  accessBooting = false,
}) {
  const insets = useSafeAreaInsets();
  const { locale, toggleLocale, ready } = useProductionKioskLocale();
  const { counts, clearBadge } = useDashboardNotificationBadges();

  useFocusEffect(useCallback(() => {
    const pending = route?.params?.pendingDeliveryNote;
    if (!pending || typeof pending !== 'object' || !String(pending.deliveryNumber || '').trim()) {
      return undefined;
    }
    const payload = { ...pending };
    navigation.setParams({ pendingDeliveryNote: undefined });
    void outputDeliveryNote({ copies: 1, ...payload }).catch(() => {});
    return undefined;
  }, [navigation, route?.params?.pendingDeliveryNote]));

  const allTiles = [
    {
      key: 'floor1',
      screenId: 'delivery_send_kitwe',
      icon: 'warehouse',
      title: tUi('dashFloor1Deliveries', locale),
      onPress: () => navigation.navigate('KitweSendHome'),
    },
    {
      key: 'farm',
      screenId: 'delivery_farm',
      icon: 'barn',
      title: tUi('dashFarmDeliveries', locale),
      onPress: () => navigation.navigate('WarehouseFromFarmHome'),
    },
    {
      key: 'floor2_farm',
      screenId: 'delivery_floor2_to_farm',
      icon: 'silo',
      title: tUi('dashFloor2ToFarm', locale),
      onPress: () => navigation.navigate('FarmSendHome'),
    },
    {
      key: 'orders',
      screenId: 'delivery_production_orders',
      hubScreenIds: DELIVERY_ORDERS_HUB_SCREEN_IDS,
      icon: 'clipboard-list-outline',
      title: tUi('dashUnifiedOrders', locale),
      badgeKeys: ['delivery_orders', 'delivery_repairs'],
      onPress: () => {
        ['delivery_orders', 'delivery_repairs'].forEach((k) => clearBadge(k));
        navigation.navigate('DeliveryUnifiedQueue');
      },
    },
    {
      key: 'sent',
      screenId: 'delivery_sent_list',
      icon: 'clipboard-text-clock-outline',
      title: tUi('dashSentDeliveries', locale),
      onPress: () => navigation.navigate('KitweSentDeliveries'),
    },
    {
      key: 'sold',
      screenId: 'delivery_sold_orders',
      icon: 'package-variant-closed',
      title: tUi('dashSold', locale),
      onPress: () => navigation.navigate('SoldOrders'),
    },
  ];

  let tiles = grant
    ? allTiles.filter((t) => (
      t.hubScreenIds
        ? isWorkshopOrdersHubAllowed(grant, null, t.hubScreenIds)
        : isWorkshopOrDeliveryScreenAllowed(grant, t.screenId, null)
    ))
    : [];
  // Skip dashboard only when Farm is the sole enabled Delivery page.
  // Any extra page (Floor 1, Orders, Sent, Sold) keeps the dashboard tiles.
  const farmOnlyHome = Boolean(
    allowed
    && !accessBooting
    && tiles.length === 1
    && tiles[0]?.key === 'farm',
  );

  useEffect(() => {
    if (!farmOnlyHome) return;
    navigation.replace('WarehouseFromFarmHome', { hideBack: true });
  }, [farmOnlyHome, navigation]);

  const tileCount = Math.max(1, tiles.length);
  const {
    tileWidth, tileHeight, gap, contentWidth,
  } = useProductionDashboardTileLayout(tileCount);

  if (farmOnlyHome) {
    return (
      <View style={[kiosk.screen, styles.root, { paddingTop: insets.top + 16 }]}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  if (!allowed) {
    return (
      <View style={[
        kiosk.screen,
        styles.root,
        {
          paddingTop: insets.top + 16,
          paddingBottom: kioskFooterBottomPad(insets) + 16,
          paddingHorizontal: 20,
        },
      ]}
      >
        <ProductionKioskTopBar
          title={tUi('dashDeliveryAppTitle', ready ? locale : 'en')}
          locale={ready ? locale : 'en'}
          onToggleLocale={toggleLocale}
        />
        <Text style={[kiosk.noticeErr, { textAlign: 'center' }]}>
          {accessBlockReason === 'verify_failed'
            ? tUi('deliveryAccessVerifyFailed', ready ? locale : 'en')
            : tUi('deliveryAccessDenied', ready ? locale : 'en')}
        </Text>
        {userEmail ? (
          <Text style={[styles.user, { textAlign: 'center', marginTop: 12 }]}>Signed in as {userEmail}</Text>
        ) : (
          <Text style={[styles.user, { textAlign: 'center', marginTop: 12 }]}>Not signed in</Text>
        )}
        {accessHint ? (
          <Text style={[styles.hint, { textAlign: 'center' }]}>{accessHint}</Text>
        ) : null}
        {typeof onRefreshAccess === 'function' ? (
          <Pressable style={[kiosk.btn, { marginTop: 16 }]} onPress={() => onRefreshAccess()}>
            <Text style={kiosk.btnText}>{tUi('retryAccess', ready ? locale : 'en')}</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View
      style={[
        kiosk.screen,
        styles.root,
        {
          paddingTop: insets.top + 8,
          paddingBottom: kioskFooterBottomPad(insets) + 8,
        },
      ]}
    >
      <ProductionKioskTopBar
        title={tUi('dashDeliveryAppTitle', locale)}
        locale={locale}
        onToggleLocale={toggleLocale}
      />
      {(userDisplayName || userEmail) ? (
        <Text style={[styles.user, { textAlign: 'center' }]} numberOfLines={1}>
          {userDisplayName || userEmail}
        </Text>
      ) : null}

      {accessBooting ? (
        <View style={styles.booting}>
          <ActivityIndicator size="large" color={theme.primary} />
        </View>
      ) : null}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[
          styles.gridScroll,
          { paddingBottom: kioskFooterBottomPad(insets) + 16 },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View
          style={[
            kiosk.dashGrid,
            styles.gridArea,
            {
              gap,
              width: contentWidth,
              paddingHorizontal: 0,
              marginTop: 8,
            },
          ]}
        >
          {tiles.map((tile) => (
            <DashboardTile
              key={tile.key}
              icon={tile.icon}
              title={tile.title}
              width={tileWidth}
              height={tileHeight}
              badgeCount={tile.badgeKeys
                ? sumDashboardBadgeCounts(counts, tile.badgeKeys)
                : (tile.badgeKey ? counts[tile.badgeKey] || 0 : 0)}
              onPress={tile.onPress}
            />
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  booting: { alignItems: 'center', paddingVertical: 12 },
  gridScroll: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: 4,
  },
  gridArea: {
    justifyContent: 'flex-start',
    alignContent: 'flex-start',
  },
  user: { color: theme.textMuted, marginBottom: 4, fontSize: 15, fontWeight: '500' },
  hint: { color: theme.textMuted, marginTop: 10, fontSize: 13, lineHeight: 18 },
});
