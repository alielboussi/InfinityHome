import './shared/lightweightRuntime.js';
import './shared/suppressBridgelessCodegenWarnings.js';
import { useRef } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import ProductionAppAuthGate from './components/ProductionAppAuthGate';
import { useAluminumAccessGrant } from './hooks/useAluminumAccessGrant';
import { useProductionPushNotifications } from './hooks/useProductionPushNotifications';
import DashboardScreen from './screens/DashboardScreen';
import JobsScreen from './screens/JobsScreen';
import WarehouseStockScreen from './screens/WarehouseStockScreen';
import MeasurementsScreen from './screens/MeasurementsScreen';
import MeasurementCustomerScreen from './screens/MeasurementCustomerScreen';
import MeasurementCaptureScreen from './screens/MeasurementCaptureScreen';
import MeasurementReviewScreen from './screens/MeasurementReviewScreen';
import { stackScreenOptions, theme } from './shared/theme';

const Stack = createNativeStackNavigator();

function MainStack({ navigationRef }) {
  const {
    grant,
    loading,
    bootstrapped,
    userEmail,
    userDisplayName,
    allowed,
    refresh,
    accessHint,
  } = useAluminumAccessGrant();

  useProductionPushNotifications(navigationRef, { allowed });

  if (!bootstrapped && loading) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={theme.primary} />
      </View>
    );
  }

  return (
    <Stack.Navigator initialRouteName="Dashboard" screenOptions={stackScreenOptions}>
      <Stack.Screen name="Dashboard" options={{ headerShown: false }}>
        {(props) => (
          <DashboardScreen
            {...props}
            grant={grant}
            userEmail={userEmail}
            userDisplayName={userDisplayName}
            allowed={allowed}
            onRefreshAccess={() => refresh({ background: false })}
            accessHint={accessHint}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="Jobs" options={{ headerShown: false }}>
        {(props) => (
          <JobsScreen
            {...props}
            userDisplayName={userDisplayName}
            allowed={allowed}
            accessHint={accessHint}
            onRefreshAccess={() => refresh({ background: false })}
          />
        )}
      </Stack.Screen>
      <Stack.Screen name="WarehouseStock" options={{ headerShown: false }} component={WarehouseStockScreen} />
      <Stack.Screen name="Measurements" options={{ headerShown: false }} component={MeasurementsScreen} />
      <Stack.Screen name="MeasurementCustomer" options={{ headerShown: false }} component={MeasurementCustomerScreen} />
      <Stack.Screen name="MeasurementCapture" options={{ headerShown: false }} component={MeasurementCaptureScreen} />
      <Stack.Screen name="MeasurementReview" options={{ headerShown: false }} component={MeasurementReviewScreen} />
    </Stack.Navigator>
  );
}

export default function App() {
  const navigationRef = useRef(null);
  return (
    <SafeAreaProvider>
      <ProductionAppAuthGate
        titleKey="dashAluminumTitle"
        signInMethods={__DEV__ ? 'both' : 'google'}
      >
        <NavigationContainer ref={navigationRef}>
          <MainStack navigationRef={navigationRef} />
        </NavigationContainer>
      </ProductionAppAuthGate>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: theme.bg },
});
