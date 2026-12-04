/** FlatList windowing for Delivery kiosk grids — first paint stays small. */
export const DELIVERY_LIST_PERF = Object.freeze({
  initialNumToRender: 6,
  maxToRenderPerBatch: 6,
  windowSize: 5,
  updateCellsBatchingPeriod: 16,
  removeClippedSubviews: true,
});
