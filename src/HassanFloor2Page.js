import React from 'react';
import WarehouseFloor2Page from './WarehouseFloor2Page';

export default function HassanFloor2Page() {
  return (
    <WarehouseFloor2Page
      readOnly
      loadFreshOnMount
      floor2StockPhysicalOnly
      pageTitle="Floor 2"
      pageSubtitle="Warehouse Floor 2 products, including qty 0. Floor 1 catalog stays on Floor 1."
    />
  );
}