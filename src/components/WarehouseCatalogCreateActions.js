import React, { useState } from 'react';
import { FaPlus } from 'react-icons/fa';
import { useNavigate } from 'react-router-dom';
import WarehouseAccessoryCreateDialog from './WarehouseAccessoryCreateDialog';
import { warehouseCatalogAllowsSetCreate } from '../constants/warehouseShowroomLocations';

export default function WarehouseCatalogCreateActions({
  canManage = false,
  canAddProduct = false,
  hidden = false,
  createPortal = 'warehouse-products',
  returnTo = '',
  floor = '1',
  productOnly = false,
  compact = false,
  warehouseKey = '',
  onAccessoryCreated,
} = {}) {
  const navigate = useNavigate();
  const [accessoryOpen, setAccessoryOpen] = useState(false);
  if (hidden || (!canManage && !canAddProduct)) return null;

  const newProductUrl = (kind) => {
    const params = new URLSearchParams();
    if (createPortal === 'warehouse-floor-2' || String(floor) === '2') {
      params.set('portal', 'warehouse-floor-2');
    } else if (createPortal === 'warehouse-floor-1' || String(floor) === '1') {
      params.set('portal', 'warehouse-floor-1');
    } else if (createPortal && createPortal !== 'warehouse-products') {
      params.set('portal', createPortal);
    }
    if (returnTo) params.set('return', returnTo);
    const whKey = String(warehouseKey || '').trim().toLowerCase();
    if (whKey && whKey !== 'all') params.set('warehouse', whKey);
    if (kind === 'set') params.set('kind', 'set');
    if (kind === 'variants') params.set('kind', 'variants');
    const q = params.toString();
    return `/warehouse-products/new${q ? `?${q}` : ''}`;
  };

  if (compact) {
    if (!canAddProduct) return null;
    const showSet = !productOnly && warehouseCatalogAllowsSetCreate(createPortal);
    return (
      <div className="warehouse-catalog-header-actions warehouse-catalog-header-actions--compact">
        {showSet ? (
          <button
            type="button"
            className="warehouse-catalog-action-btn warehouse-catalog-add-set-btn"
            onClick={() => navigate(newProductUrl('set'))}
          >
            <FaPlus aria-hidden />
            <span>Set</span>
          </button>
        ) : null}
        <button
          type="button"
          className="warehouse-catalog-action-btn warehouse-catalog-action-btn--primary warehouse-catalog-add-product-btn"
          onClick={() => navigate(newProductUrl('product'))}
        >
          <FaPlus aria-hidden />
          <span>Add</span>
        </button>
        <button
          type="button"
          className="warehouse-catalog-action-btn warehouse-catalog-add-product-btn"
          onClick={() => navigate(newProductUrl('variants'))}
        >
          <FaPlus aria-hidden />
          <span>Variants</span>
        </button>
      </div>
    );
  }

  const showSet = !productOnly && warehouseCatalogAllowsSetCreate(createPortal);

  return (
    <div className="warehouse-catalog-header-actions" role="group" aria-label="Create catalog items">
      {canAddProduct && showSet ? (
        <button
          type="button"
          className="warehouse-catalog-action-btn"
          onClick={() => navigate(newProductUrl('set'))}
        >
          <FaPlus aria-hidden />
          <span>Set</span>
        </button>
      ) : null}
      {canAddProduct ? (
        <button
          type="button"
          className="warehouse-catalog-action-btn warehouse-catalog-action-btn--primary"
          onClick={() => navigate(newProductUrl('product'))}
        >
          <FaPlus aria-hidden />
          <span>Product</span>
        </button>
      ) : null}
      {canAddProduct ? (
        <button
          type="button"
          className="warehouse-catalog-action-btn"
          onClick={() => navigate(newProductUrl('variants'))}
        >
          <FaPlus aria-hidden />
          <span>Product with Variants</span>
        </button>
      ) : null}
      {canAddProduct && !productOnly ? (
        <button
          type="button"
          className="warehouse-catalog-action-btn"
          onClick={() => setAccessoryOpen(true)}
        >
          <FaPlus aria-hidden />
          <span>Accessory</span>
        </button>
      ) : null}
      <WarehouseAccessoryCreateDialog
        open={accessoryOpen}
        floor={floor}
        onClose={() => setAccessoryOpen(false)}
        onCreated={() => onAccessoryCreated?.()}
      />
      {canManage && !productOnly && createPortal !== 'warehouse-farm-1' && createPortal !== 'warehouse-products' ? (
        <button
          type="button"
          className="warehouse-catalog-action-btn"
          onClick={() => navigate('/warehouse-products/packets/new')}
        >
          <FaPlus aria-hidden />
          <span>Packet</span>
        </button>
      ) : null}
    </div>
  );
}
