import { isWarehouseSetAssembly } from './warehouseSetMath.js';
import { parseAluminumMeta } from './aluminumCatalogView.js';

const ASSEMBLIES = 'warehouse_assemblies';

export async function saveAluminumProductSelection(sb, assemblyId, selected) {
  const id = String(assemblyId || '').trim();
  if (!id) throw new Error('assembly_id required');
  const { data: row, error: readErr } = await sb
    .from(ASSEMBLIES)
    .select('id, metadata, item_kind')
    .eq('id', id)
    .maybeSingle();
  if (readErr) throw new Error(readErr.message || 'Failed to read assembly');
  if (!row?.id) throw new Error('Product not found');
  if (isWarehouseSetAssembly(row)) throw new Error('Sets cannot be added to Aluminum catalog');
  const prev = parseAluminumMeta(row);
  const metadata = {
    ...(row.metadata || {}),
    aluminum: {
      ...prev,
      selected: Boolean(selected),
    },
  };
  const { error } = await sb.from(ASSEMBLIES).update({
    metadata,
    updated_at: new Date().toISOString(),
  }).eq('id', id);
  if (error) throw new Error(error.message || 'Failed to save aluminum selection');
}
