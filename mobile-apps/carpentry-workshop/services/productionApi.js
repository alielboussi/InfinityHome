/** App-root shim — kiosk components import ../services/productionApi. */
export {
  fetchProductionStoreroomMaterials,
  saveProductionJobMaterials,
  fetchProductionRecentBaseNames,
  fetchProductionLabelPreview,
  printProductionLabel,
  createCarpentryFloor2Product,
  uploadCarpentryFloor2ProductPhoto,
  createProductionPacket,
  createProductionProductOnly,
  attachProductionProductPhoto,
  cancelProductionPacketDraft,
  fetchProductionCatalog,
  fetchProductionPresets,
  fetchProductionSuggestedBaseName,
  checkProductionProductName,
} from '../productionKiosk/services/productionApi.js';
