/** Shared FlatList windowing for catalog grids — first paint stays small. */
export const CATALOG_LIST_PERF = Object.freeze({
  initialNumToRender: 4,
  maxToRenderPerBatch: 4,
  windowSize: 3,
  updateCellsBatchingPeriod: 50,
  removeClippedSubviews: true,
});
