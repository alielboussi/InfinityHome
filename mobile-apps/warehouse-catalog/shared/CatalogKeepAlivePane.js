import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

/** Mount the active tab plus the last visited one — never pre-warm every warehouse/floor list. */
export function useCatalogKeepAliveIds(activeId) {
  const active = String(activeId ?? '');
  const prevActiveRef = useRef(active);
  const [mounted, setMounted] = useState(() => new Set([active]));

  useEffect(() => {
    setMounted(() => {
      const next = new Set([active]);
      const prev = String(prevActiveRef.current ?? '');
      if (prev && prev !== active) next.add(prev);
      prevActiveRef.current = active;
      return next;
    });
  }, [active]);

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
