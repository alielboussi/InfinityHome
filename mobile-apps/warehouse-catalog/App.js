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
import CatalogHubScreenMod from './screens/CatalogHubScreen';
import PacketFormScreenMod from './screens/PacketFormScreen';
import ProductFormScreenMod from './screens/ProductFormScreen';
import SetFormScreenMod from './screens/SetFormScreen';
import WarehouseProductDetailScreenMod from './screens/WarehouseProductDetailScreen';
import MobileScreenGateMod from './shared/MobileScreenGate';
import { MOBILE_APP_DISPLAY_NAME } from './shared/mobileAccessManifest';
import { stackScreenOptions, theme } from './shared/theme';

/** Metro inlineRequires can hand SceneView a module namespace `{ default: fn }` instead of the component. */
function unwrapScreen(mod) {
  if (mod && typeof mod === 'object' && typeof mod.default === 'function') return mod.default;
  return mod;
}

const CatalogHubScreen = unwrapScreen(CatalogHubScreenMod);
const PacketFormScreen = unwrapScreen(PacketFormScreenMod);
const ProductFormScreen = unwrapScreen(ProductFormScreenMod);
const SetFormScreen = unwrapScreen(SetFormScreenMod);
const WarehouseProductDetailScreen = unwrapScreen(WarehouseProductDetailScreenMod);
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
          <CatalogHubScreen
            {...props}
            grant={grant}
            userEmail={userEmail}
            userDisplayName={userDisplayName}
          />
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
