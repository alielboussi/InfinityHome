import './shared/lightweightRuntime.js';
import './shared/suppressBridgelessCodegenWarnings.js';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import AppErrorBoundary from './shared/AppErrorBoundary';
import BiometricGate from './shared/BiometricGate';
import FirebaseAuthGate from './shared/AuthGate';
import { MobileAccessGrantProvider } from './shared/MobileAccessGrantContext';
import { WarehouseCatalogProvider } from './shared/WarehouseCatalogContext';
import { useMobileAccessGrant } from './shared/useMobileAccessGrant';
import DashboardScreenMod from './screens/DashboardScreen';
import WarehouseProductsScreenMod from './screens/WarehouseProductsScreen';
import FarmWarehouseScreenMod from './screens/FarmWarehouseScreen';
import WarehouseStoreroomScreenMod from './screens/WarehouseStoreroomScreen';
import WarehousePacketsScreenMod from './screens/WarehousePacketsScreen';
import WarehouseUnusedPacketsScreenMod from './screens/WarehouseUnusedPacketsScreen';
import PacketFormScreenMod from './screens/PacketFormScreen';
import ProductFormScreenMod from './screens/ProductFormScreen';
import SetFormScreenMod from './screens/SetFormScreen';
import WarehouseProductDetailScreenMod from './screens/WarehouseProductDetailScreen';
import HassanChecklistScreenMod from './screens/HassanChecklistScreen';
import MobileScreenGateMod from './shared/MobileScreenGate';
import { MOBILE_APP_DISPLAY_NAME } from './shared/mobileAccessManifest';
import { stackScreenOptions, theme } from './shared/theme';

/** Metro inlineRequires can hand SceneView a module namespace `{ default: fn }` instead of the component. */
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
const PacketFormScreen = unwrapScreen(PacketFormScreenMod);
const ProductFormScreen = unwrapScreen(ProductFormScreenMod);
const SetFormScreen = unwrapScreen(SetFormScreenMod);
const WarehouseProductDetailScreen = unwrapScreen(WarehouseProductDetailScreenMod);
const HassanChecklistScreen = unwrapScreen(HassanChecklistScreenMod);
const MobileScreenGate = unwrapScreen(MobileScreenGateMod);

const Stack = createNativeStackNavigator();

function MainStack() {
  const { grant, loading, userEmail, userDisplayName } = useMobileAccessGrant();

  if (loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  return (
    <MobileAccessGrantProvider grant={grant} userEmail={userEmail}>
    <WarehouseCatalogProvider>
    <Stack.Navigator initialRouteName="Dashboard" screenOptions={stackScreenOptions}>
      <Stack.Screen name="Dashboard" options={{ headerShown: false }}>
        {(props) => (
          <DashboardScreen
            {...props}
            grant={grant}
            userEmail={userEmail}
            userDisplayName={userDisplayName}
          />
        )}
      </Stack.Screen>
      <Stack.Screen
        name="WarehouseProducts"
        options={{ title: 'Floors' }}
        initialParams={{ catalogMode: 'complete' }}
      >
        {(props) => (
          <MobileScreenGate screenId="warehouse_products" grant={grant} navigation={props.navigation}>
            <WarehouseProductsScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen
        name="WarehouseFloor2"
        options={{ title: 'Floors' }}
      >
        {(props) => (
          <MobileScreenGate screenId="warehouse_products" grant={grant} navigation={props.navigation}>
            <WarehouseProductsScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen
        name="FarmWarehouse"
        options={{ title: 'Warehouses' }}
      >
        {(props) => (
          <MobileScreenGate screenId="warehouse_farm_1" grant={grant} navigation={props.navigation}>
            <FarmWarehouseScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen
        name="WarehouseStorerooms"
        options={{ title: 'Storerooms' }}
      >
        {(props) => (
          <MobileScreenGate screenId="warehouse_storerooms" grant={grant} navigation={props.navigation}>
            <WarehouseStoreroomScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen
        name="WarehouseStoreroom1"
        options={{ title: 'Storerooms' }}
      >
        {(props) => (
          <MobileScreenGate screenId="warehouse_storerooms" grant={grant} navigation={props.navigation}>
            <WarehouseStoreroomScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen
        name="WarehouseStoreroom2"
        options={{ title: 'Storerooms' }}
      >
        {(props) => (
          <MobileScreenGate screenId="warehouse_storerooms" grant={grant} navigation={props.navigation}>
            <WarehouseStoreroomScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen
        name="WarehouseStoreroom3"
        options={{ title: 'Storerooms' }}
      >
        {(props) => (
          <MobileScreenGate screenId="warehouse_storerooms" grant={grant} navigation={props.navigation}>
            <WarehouseStoreroomScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen
        name="WarehouseIncompleteProducts"
        options={{ title: 'Incomplete Products' }}
        initialParams={{ catalogMode: 'incomplete' }}
      >
        {(props) => (
          <MobileScreenGate screenId="warehouse_incomplete_products" grant={grant} navigation={props.navigation}>
            <WarehouseProductsScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen name="WarehousePackets" options={{ title: 'Warehouse packets' }}>
        {(props) => (
          <MobileScreenGate screenId="warehouse_packets" grant={grant} navigation={props.navigation}>
            <WarehousePacketsScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen name="WarehouseUnusedPackets" options={{ title: 'Warehouse Unused Packets' }}>
        {(props) => (
          <MobileScreenGate screenId="warehouse_unused_packets" grant={grant} navigation={props.navigation}>
            <WarehouseUnusedPacketsScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen name="WarehouseProductDetail" options={{ title: 'Product info' }}>
        {(props) => <WarehouseProductDetailScreen {...props} />}
      </Stack.Screen>
      <Stack.Screen name="PacketForm" options={{ title: 'Packet' }}>
        {(props) => (
          <MobileScreenGate screenId="warehouse_packet_form" grant={grant} navigation={props.navigation}>
            <PacketFormScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
      <Stack.Screen name="ProductForm" options={{ title: 'Product' }}>
        {(props) => <ProductFormScreen {...props} />}
      </Stack.Screen>
      <Stack.Screen name="SetForm" options={{ title: 'Set' }}>
        {(props) => <SetFormScreen {...props} />}
      </Stack.Screen>
      <Stack.Screen name="HassanKitweOrders" options={{ title: 'Hassan orders' }}>
        {(props) => (
          <MobileScreenGate screenId="hassan_kitwe_orders" grant={grant} navigation={props.navigation}>
            <HassanChecklistScreen {...props} />
          </MobileScreenGate>
        )}
      </Stack.Screen>
    </Stack.Navigator>
    </WarehouseCatalogProvider>
    </MobileAccessGrantProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <FirebaseAuthGate title={MOBILE_APP_DISPLAY_NAME} showUserBar={false}>
        <BiometricGate>
          <SafeAreaView style={styles.root} edges={['top', 'left', 'right']}>
            <StatusBar style="light" />
            <NavigationContainer>
              <AppErrorBoundary>
                <MainStack />
              </AppErrorBoundary>
            </NavigationContainer>
          </SafeAreaView>
        </BiometricGate>
      </FirebaseAuthGate>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.bg },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.bg },
});
