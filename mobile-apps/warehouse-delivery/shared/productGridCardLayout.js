/**
 * Shared product-grid card chrome for catalog + delivery apps.
 * Boxed qty (Box Qty / Unit / Box / Total Qty) must not change card size.
 */

export const PRODUCT_GRID_CARD_HEIGHT = 420;
export const PRODUCT_GRID_QTY_FOOTER_MIN_HEIGHT = 52;
export const PRODUCT_GRID_QTY_BADGE_MIN_HEIGHT = 48;
export const PRODUCT_GRID_CAPTION_MIN_HEIGHT = 92;
export const PRODUCT_GRID_QTY_LINES = 4;

export const productGridCatalogRowStyle = {
  gap: 8,
  marginBottom: 8,
  alignItems: 'stretch',
};

export const productGridCatalogCardStyle = {
  flexGrow: 1,
  flexShrink: 1,
  flexBasis: 0,
  maxWidth: '48%',
  minWidth: 0,
  height: PRODUCT_GRID_CARD_HEIGHT,
  minHeight: PRODUCT_GRID_CARD_HEIGHT,
  maxHeight: PRODUCT_GRID_CARD_HEIGHT,
  overflow: 'hidden',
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
