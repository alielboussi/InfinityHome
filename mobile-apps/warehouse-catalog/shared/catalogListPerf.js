/** Shared FlatList windowing for catalog grids — first paint stays small. */
export const CATALOG_LIST_PERF = Object.freeze({
  initialNumToRender: 6,
  maxToRenderPerBatch: 6,
  windowSize: 5,
  updateCellsBatchingPeriod: 16,
  removeClippedSubviews: true,
});
