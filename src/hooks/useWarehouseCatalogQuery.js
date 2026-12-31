import { useQuery } from '@tanstack/react-query';
import { fetchWarehouseCatalog } from '../services/warehouseCatalog';
import { cachePeek } from '../utils/staleCache';

export const WAREHOUSE_CATALOG_QUERY_KEY = ['warehouse', 'catalog', 'v3'];
const WAREHOUSE_CATALOG_CACHE_KEY = 'warehouse:catalog:v3';

export function useWarehouseCatalogQuery(options = {}) {
  const { enabled = true } = options;
  return useQuery({
    queryKey: WAREHOUSE_CATALOG_QUERY_KEY,
    // Keep cached rows on screen while React Query awaits the new snapshot.
    queryFn: () => fetchWarehouseCatalog({ forceFresh: true }),
    refetchOnMount: 'always',
    staleTime: 180_000,
    placeholderData: () => cachePeek(WAREHOUSE_CATALOG_CACHE_KEY) || undefined,
    enabled,
  });
}
