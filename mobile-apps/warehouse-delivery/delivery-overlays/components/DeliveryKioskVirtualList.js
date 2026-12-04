import { FlatList } from 'react-native';
import { DELIVERY_LIST_PERF } from '../lib/deliveryListPerf';

/** FlatList tuned for delivery kiosk scroll + taps (same API as RN FlatList). */
export default function DeliveryKioskVirtualList(props) {
  return (
    <FlatList
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      showsVerticalScrollIndicator
      initialNumToRender={DELIVERY_LIST_PERF.initialNumToRender}
      maxToRenderPerBatch={DELIVERY_LIST_PERF.maxToRenderPerBatch}
      windowSize={DELIVERY_LIST_PERF.windowSize}
      updateCellsBatchingPeriod={DELIVERY_LIST_PERF.updateCellsBatchingPeriod}
      removeClippedSubviews={DELIVERY_LIST_PERF.removeClippedSubviews}
      {...props}
    />
  );
}