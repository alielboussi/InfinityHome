-- Farm / PEP / Lubambe / Factory products may use the same family_sku as Floor 2.
-- Catalogs stay separate (farm_catalog metadata). Unique SKU only within each catalog.

alter table warehouse_assemblies drop constraint if exists warehouse_assemblies_family_sku_key;
drop index if exists warehouse_assemblies_family_sku_key;
drop index if exists warehouse_assemblies_family_sku_idx;

create unique index if not exists warehouse_assemblies_family_sku_warehouse_ux
  on warehouse_assemblies (family_sku)
  where coalesce(metadata->>'farm_catalog', '') <> 'true'
    and coalesce(metadata->>'farm_warehouse_product', '') <> 'true';

create unique index if not exists warehouse_assemblies_family_sku_farm_ux
  on warehouse_assemblies (family_sku)
  where metadata->>'farm_catalog' = 'true'
     or metadata->>'farm_warehouse_product' = 'true';
