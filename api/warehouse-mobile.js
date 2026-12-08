/**
 * Workshop mobile data API (warehouse catalog, delivery, carpentry, painting, upholstery, orders).
 * Standalone Vercel function — handler is not lazy-loaded from api/stocktake.js.
 */
import handleWarehouseMobile from '../server/handlers/warehouse-mobile.js';

export default handleWarehouseMobile;