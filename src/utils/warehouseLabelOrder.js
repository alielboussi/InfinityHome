import { countryOfOriginName, readCountryOfOrigin } from './countryOfOrigin.js';
import { compareCatalogNames, compareVariants } from './warehouseCatalogOrder.js';

// Sort before pagination or dispatch. Keep all print data on the original row.
export function orderLabelBatch(rows, assemblyFor = (row) => row, fallbackFor = () => null) {
  return rows.map((row) => {
    const assembly = assemblyFor(row);
    const fallback = fallbackFor(row);
    const code = readCountryOfOrigin(assembly) || readCountryOfOrigin(fallback);
    return {
      row,
      country: countryOfOriginName(code),
      variant: {
        name: row.name,
        variant_name: assembly?.variant_name || assembly?.metadata?.variant_name
          || fallback?.variant_name || fallback?.metadata?.variant_name,
        dim_length: row.dim_length ?? row.dimLength,
        dim_width: row.dim_width ?? row.dimWidth,
        dim_height: row.dim_height ?? row.dimHeight,
        sku: row.sku,
      },
    };
  }).sort((a, b) => Number(!a.country) - Number(!b.country)
    || compareCatalogNames(a.country, b.country)
    || compareVariants(a.variant, b.variant)
    || compareCatalogNames(a.row.name, b.row.name)
    || compareCatalogNames(a.row.assemblyId ?? a.row.assembly_id, b.row.assemblyId ?? b.row.assembly_id))
    .map(({ row }) => row);
}
