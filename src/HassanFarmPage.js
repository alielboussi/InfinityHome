import React from 'react';
import FarmWarehouse1Page from './FarmWarehouse1Page';

export default function HassanFarmPage() {
  return (
    <FarmWarehouse1Page
      readOnly
      warehouseKey="farm"
      pageTitle="Farm"
      pageSubtitle="Farm products with photos and stock on hand — read-only (no edit or delete)."
    />
  );
}
