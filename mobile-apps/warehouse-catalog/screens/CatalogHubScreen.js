import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import DashboardScreenMod from './DashboardScreen';
import WarehouseProductsScreenMod from './WarehouseProductsScreen';
import FarmWarehouseScreenMod from './FarmWarehouseScreen';
import WarehouseStoreroomScreenMod from './WarehouseStoreroomScreen';
import WarehousePacketsScreenMod from './WarehousePacketsScreen';
import WarehouseUnusedPacketsScreenMod from './WarehouseUnusedPacketsScreen';
import MobileScreenGateMod from '../shared/MobileScreenGate';
import { CatalogKeepAlivePane, useCatalogKeepAliveIds } from '../shared/CatalogKeepAlivePane';
import { theme } from '../shared/theme';

function unwrapScreen(mod) {
  if (mod && typeof mod === 'object' && typeof mod.default === 'function') return mod.default;
  return mod;
}

const DashboardScreen = unwrapScreen(DashboardScreenMod);
const WarehouseProductsScreen = unwrapScreen(WarehouseProductsScreenMod);
const FarmWarehouseScreen = unwrapScreen(FarmWarehouseScreenMod);
const WarehouseStoreroomScreen = unwrapScreen(WarehouseStoreroomScreenMod);
const WarehousePacketsScreen = unwrapScreen(WarehousePacketsScreenMod);
const WarehouseUnusedPacketsScreen = unwrapScreen(WarehouseUnusedPacketsScreenMod);
const MobileScreenGate = unwrapScreen(MobileScreenGateMod);

const HUB_TITLES = {
  WarehouseProducts: 'Floors',
  FarmWarehouse: 'Warehouses',
  WarehouseStorerooms: 'Storerooms',
  WarehouseIncompleteProducts: 'Incomplete Products',
  WarehousePackets: 'Warehouse packets',
  WarehouseUnusedPackets: 'Warehouse Unused Packets',
};

function hubRoute(name, params) {
  return { name, params: params || {}, key: name };
}

export default function CatalogHubScreen({
  navigation,
  grant,
  userEmail,
  userDisplayName,
}) {
  const [page, setPage] = useState('Dashboard');
  const mounted = useCatalogKeepAliveIds(page, ['Dashboard', page]);

  const openHubPage = useCallback((routeName) => {
    if (HUB_TITLES[routeName]) setPage(routeName);
    else navigation.navigate(routeName);
  }, [navigation]);

  useLayoutEffect(() => {
    if (page === 'Dashboard') {
      navigation.setOptions({ headerShown: false });
      return;
    }
    navigation.setOptions({
      headerShown: true,
      title: HUB_TITLES[page] || page,
      headerBackVisible: false,
      headerLeft: () => (
        <Pressable
          onPress={() => setPage('Dashboard')}
          hitSlop={12}
          style={styles.headerBack}
          accessibilityRole="button"
          accessibilityLabel="Back to dashboard"
        >
          <Text style={styles.headerBackText}>‹ Back</Text>
        </Pressable>
      ),
    });
  }, [navigation, page]);

  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (page !== 'Dashboard') {
          setPage('Dashboard');
          return true;
        }
        return false;
      });
      return () => sub.remove();
    }, [page]),
  );

  const screenProps = useMemo(
    () => ({ navigation, grant }),
    [grant, navigation],
  );

  const gate = (screenId, child) => (
    <MobileScreenGate screenId={screenId} grant={grant} navigation={navigation}>
      {child}
    </MobileScreenGate>
  );

  return (
    <View style={styles.root}>
      <CatalogKeepAlivePane mounted={mounted.has('Dashboard')} active={page === 'Dashboard'}>
        <DashboardScreen
          grant={grant}
          userEmail={userEmail}
          userDisplayName={userDisplayName}
          navigation={navigation}
          onOpenScreen={openHubPage}
        />
      </CatalogKeepAlivePane>
      <CatalogKeepAlivePane mounted={mounted.has('WarehouseProducts')} active={page === 'WarehouseProducts'}>
        {gate('warehouse_products', (
          <WarehouseProductsScreen
            {...screenProps}
            route={hubRoute('WarehouseProducts', { catalogMode: 'complete' })}
          />
        ))}
      </CatalogKeepAlivePane>
      <CatalogKeepAlivePane mounted={mounted.has('FarmWarehouse')} active={page === 'FarmWarehouse'}>
        {gate('warehouse_farm_1', <FarmWarehouseScreen {...screenProps} />)}
      </CatalogKeepAlivePane>
      <CatalogKeepAlivePane mounted={mounted.has('WarehouseStorerooms')} active={page === 'WarehouseStorerooms'}>
        {gate('warehouse_storerooms', <WarehouseStoreroomScreen {...screenProps} />)}
      </CatalogKeepAlivePane>
      <CatalogKeepAlivePane mounted={mounted.has('WarehouseIncompleteProducts')} active={page === 'WarehouseIncompleteProducts'}>
        {gate('warehouse_incomplete_products', (
          <WarehouseProductsScreen
            {...screenProps}
            route={hubRoute('WarehouseIncompleteProducts', { catalogMode: 'incomplete' })}
          />
        ))}
      </CatalogKeepAlivePane>
      <CatalogKeepAlivePane mounted={mounted.has('WarehousePackets')} active={page === 'WarehousePackets'}>
        {gate('warehouse_packets', <WarehousePacketsScreen {...screenProps} />)}
      </CatalogKeepAlivePane>
      <CatalogKeepAlivePane mounted={mounted.has('WarehouseUnusedPackets')} active={page === 'WarehouseUnusedPackets'}>
        {gate('warehouse_unused_packets', <WarehouseUnusedPacketsScreen {...screenProps} />)}
      </CatalogKeepAlivePane>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  headerBack: { paddingHorizontal: 4, paddingVertical: 8 },
  headerBackText: { color: theme.chromeFg, fontSize: 17, fontWeight: '600' },
});
