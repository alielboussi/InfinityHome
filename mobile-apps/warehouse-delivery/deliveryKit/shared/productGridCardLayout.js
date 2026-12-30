/**
 * Shared product-grid card chrome for catalog + delivery apps.
 * Card height follows content (dimension lines expand the card).
 */

export const PRODUCT_GRID_CARD_HEIGHT = 420;
export const PRODUCT_GRID_QTY_FOOTER_MIN_HEIGHT = 0;
export const PRODUCT_GRID_QTY_BADGE_MIN_HEIGHT = 0;
export const PRODUCT_GRID_CAPTION_MIN_HEIGHT = 0;
export const PRODUCT_GRID_QTY_LINES = 12;

export const productGridCatalogRowStyle = {
  gap: 8,
  marginBottom: 8,
  alignItems: 'flex-start',
};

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
  alignItems: 'flex-start',
};

export const productGridDeliveryCellStyle = {
  width: '50%',
  paddingHorizontal: 4,
  marginBottom: 8,
};
