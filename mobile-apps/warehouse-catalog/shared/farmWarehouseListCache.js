const STALE_MS = 90_000;

let cache = null;
let fetchedAt = 0;
let inflight = null;

export function peekFarmWarehouseListCache() {
  return cache;
}

export function farmWarehouseListCacheFresh() {
  return Boolean(cache?.products) && Date.now() - fetchedAt <= STALE_MS;
}

export function setFarmWarehouseListCache(next) {
  cache = next;
  fetchedAt = Date.now();
  return cache;
}

export function takeFarmWarehouseListInflight() {
  return inflight;
}

export function setFarmWarehouseListInflight(promise) {
  inflight = promise;
  return promise;
}

export function clearFarmWarehouseListInflight() {
  inflight = null;
}
