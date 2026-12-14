import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

function catalogLowMemoryDevice() {
  return Boolean(globalThis.__INFINITY_LOW_MEMORY_DEVICE__);
}

/** RN 0.88+ — InteractionManager removed from core. */
function deferAfterUiIdle(fn) {
  if (typeof requestIdleCallback === 'function') {
    const id = requestIdleCallback(() => fn(), { timeout: 400 });
    return () => {
      if (typeof cancelIdleCallback === 'function') cancelIdleCallback(id);
    };
  }
  const t = setTimeout(fn, 0);
  return () => clearTimeout(t);
}

/** Mount on first visit; after idle, warm the rest so the next tab is already in memory. */
export function useCatalogKeepAliveIds(activeId, candidateIds) {
  const idsKey = (candidateIds || []).map((id) => String(id ?? '')).join('\0');
  const ids = useMemo(
    () => [...new Set(idsKey ? idsKey.split('\0') : [])],
    [idsKey],
  );
  const active = String(activeId ?? '');
  const [mounted, setMounted] = useState(() => new Set([active]));

  useEffect(() => {
    setMounted((prev) => {
      if (prev.has(active)) return prev;
      const next = new Set(prev);
      next.add(active);
      return next;
    });
  }, [active]);

  useEffect(() => {
    if (catalogLowMemoryDevice()) return undefined;
    let cancelled = false;
    const cancelIdle = deferAfterUiIdle(() => {
      if (cancelled) return;
      setMounted((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.add(id));
        return next;
      });
    });
    return () => {
      cancelled = true;
      cancelIdle();
    };
  }, [ids]);

  return mounted;
}

export function CatalogKeepAlivePane({ mounted, active, children }) {
  if (!mounted) return null;
  return (
    <View
      style={active ? styles.active : styles.idle}
      pointerEvents={active ? 'auto' : 'none'}
      collapsable={false}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  active: { flex: 1 },
  idle: {
    height: 0,
    overflow: 'hidden',
    opacity: 0,
  },
});
