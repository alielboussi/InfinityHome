/**
 * Shared product-grid card chrome for catalog + delivery apps.
 * Card height follows content and ends on the qty footer.
 */

export const PRODUCT_GRID_CARD_HEIGHT = 348;
export const PRODUCT_GRID_QTY_FOOTER_MIN_HEIGHT = 0;
export const PRODUCT_GRID_QTY_BADGE_MIN_HEIGHT = 0;
export const PRODUCT_GRID_CAPTION_MIN_HEIGHT = 0;
export const PRODUCT_GRID_QTY_LINES = 4;

export const PRODUCT_GRID_ROW_GAP = 6;

export const productGridCatalogRowStyle = {
  gap: PRODUCT_GRID_ROW_GAP,
  marginBottom: PRODUCT_GRID_ROW_GAP,
  alignItems: 'flex-start',
};

/** @deprecated Cards size to content — do not use with variable-height grids. */
export function productGridGetItemLayout(index, columns = 2) {
  const length = PRODUCT_GRID_CARD_HEIGHT + PRODUCT_GRID_ROW_GAP;
  const row = Math.floor(Math.max(0, index) / Math.max(1, columns));
  return { length, offset: length * row, index };
}

export const productGridCatalogCardStyle = {
  flexGrow: 1,
  flexShrink: 1,
  flexBasis: 0,
  maxWidth: '48%',
  minWidth: 0,
  overflow: 'visible',
};

export const productGridDeliveryRowStyle = {
  marginHorizontal: -4,
  alignItems: 'stretch',
};

export const productGridDeliveryCellStyle = {
  width: '50%',
  paddingHorizontal: 4,
  marginBottom: 8,
};
