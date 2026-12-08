import { useCallback, useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';

const DEBUG_BUILD_TAG = 'carpentry-debug-v2';

function clip(text, max = 1600) {
  const s = String(text || '').trim();
  if (s.length <= max) return s;
  return `${s.slice(0, max)}…`;
}

/** @param {unknown} err @param {{ screen?: string, op?: string, phase?: string }} meta */
export function formatCarpentryDebugError(err, meta = {}) {
  const e = err && typeof err === 'object' ? err : { message: String(err ?? '') };
  const lines = [
    `build: ${DEBUG_BUILD_TAG}`,
    `screen: ${meta.screen || '—'}`,
    `phase: ${meta.phase || meta.op || '—'}`,
    `message: ${clip(e.message || e, 400)}`,
  ];
  if (e.op) lines.push(`apiOp: ${e.op}`);
  if (e.serverMessage) lines.push(`serverMessage: ${clip(e.serverMessage, 400)}`);
  if (e.bodyPreview) lines.push(`bodyPreview: ${clip(e.bodyPreview, 400)}`);
  if (e.status != null) lines.push(`httpStatus: ${e.status}`);
  if (e.gateway != null) lines.push(`gateway: ${String(e.gateway)}`);
  if (e.code) lines.push(`code: ${String(e.code)}`);
  const msg = String(e.message || '');
  if (/Server API module load failed/i.test(msg) || /import statement outside a module/i.test(msg)) {
    lines.push('source: vercel-server-esm (deploy backend / api/warehouse-mobile.js)');
  }
  const stack = String(e.stack || '').trim();
  if (stack) lines.push(`stack:\n${clip(stack, 1200)}`);
  return lines.join('\n');
}

/**
 * Dynamic import / API probes — pinpoints client bundle vs server.
 * @param {'manufacture'|'orders'} screen
 */
export async function runCarpentryImportProbes(screen) {
  const results = [];
  const push = async (label, fn) => {
    const started = Date.now();
    try {
      await fn();
      results.push({ label, ok: true, ms: Date.now() - started, detail: 'ok' });
    } catch (err) {
      results.push({
        label,
        ok: false,
        ms: Date.now() - started,
        detail: clip(formatCarpentryDebugError(err, { screen, phase: label }), 800),
      });
    }
  };

  await push('import:services/productionApi', () => import('../../services/productionApi.js'));
  await push('import:shared/warehouseCatalogStockMaps', () => import('../warehouseCatalogStockMaps.js'));

  if (screen === 'orders') {
    await push('import:ProductionJobMaterialsModal', () => import('../../productionKiosk/components/ProductionJobMaterialsModal.js'));
    await push('import:quoteProductionPartialUi', () => import('../quoteProductionPartialUi.js'));
  }

  const { warehouseMobileRequest } = await import('../warehouseMobileApi.js');
  if (screen === 'manufacture') {
    await push('api:carpentry-manufacture-list', () => warehouseMobileRequest('carpentry-manufacture-list', {}));
  } else {
    await push('api:carpentry-job-list', () => warehouseMobileRequest('carpentry-job-list', { active_only: true }));
    await push('api:production-quotes-list', () => warehouseMobileRequest('production-quotes-list', {
      route: 'carpentry',
      limit: 20,
    }));
  }

  return results;
}

export function useCarpentryScreenDebug(screenId) {
  const [expanded, setExpanded] = useState(false);
  const [probes, setProbes] = useState([]);
  const [probing, setProbing] = useState(false);
  const [lastLoad, setLastLoad] = useState('');

  const runProbes = useCallback(async () => {
    setProbing(true);
    try {
      const next = await runCarpentryImportProbes(screenId);
      setProbes(next);
      setExpanded(true);
    } finally {
      setProbing(false);
    }
  }, [screenId]);

  const recordLoadError = useCallback((err, meta = {}) => {
    const text = formatCarpentryDebugError(err, { screen: screenId, ...meta });
    setLastLoad(text);
    setExpanded(true);
    console.warn(`[CarpentryDebug/${screenId}]`, text);
    return text;
  }, [screenId]);

  return useMemo(
    () => ({
      expanded,
      setExpanded,
      probes,
      probing,
      lastLoad,
      runProbes,
      recordLoadError,
      buildTag: DEBUG_BUILD_TAG,
    }),
    [expanded, probes, probing, lastLoad, runProbes, recordLoadError],
  );
}

export function CarpentryScreenDebugPanel({
  debug,
  locale,
  errorText = '',
}) {
  if (!debug) return null;
  const failedProbe = (debug.probes || []).some((p) => !p.ok);
  const show = Boolean(errorText) || failedProbe || debug.lastLoad || debug.expanded;
  if (!show && !String(errorText || '').toLowerCase().includes('import')) {
    return (
      <Pressable style={styles.hintBtn} onPress={() => debug.runProbes()}>
        <Text style={styles.hintText}>
          {debug.probing ? 'Running diagnostics…' : 'Tap for import / API diagnostics'}
        </Text>
      </Pressable>
    );
  }

  const { probes = [], probing, lastLoad, runProbes, buildTag } = debug;

  return (
    <View style={styles.wrap}>
      <Pressable
        style={styles.headerRow}
        onPress={() => debug.setExpanded(!debug.expanded)}
      >
        <Text style={styles.headerTitle}>Import / API debug ({buildTag})</Text>
        <Text style={styles.headerToggle}>{debug.expanded ? '▼' : '▶'}</Text>
      </Pressable>
      <Pressable
        style={[styles.runBtn, probing && { opacity: 0.6 }]}
        onPress={() => runProbes()}
        disabled={probing}
      >
        <Text style={styles.runBtnText}>{probing ? 'Running…' : 'Re-run diagnostics'}</Text>
      </Pressable>
      {debug.expanded ? (
        <ScrollView style={styles.body} nestedScrollEnabled>
          {errorText ? (
            <Text style={styles.mono}>{`uiError:\n${clip(errorText, 400)}`}</Text>
          ) : null}
          {lastLoad ? (
            <Text style={styles.mono}>{`lastLoad:\n${lastLoad}`}</Text>
          ) : null}
          {probes.length ? (
            <Text style={styles.mono}>
              {`probes (${locale || 'en'}):\n`}
              {probes.map((p) => (
                `${p.ok ? 'OK' : 'FAIL'} ${p.label} (${p.ms}ms)\n${!p.ok ? `${p.detail}\n` : ''}`
              )).join('\n')}
            </Text>
          ) : (
            <Text style={styles.mono}>No probes yet — tap Re-run diagnostics.</Text>
          )}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    marginVertical: 8,
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: theme.surface,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerTitle: {
    fontWeight: '700',
    fontSize: 13,
    color: theme.text,
  },
  headerToggle: {
    fontSize: 12,
    color: theme.textMuted,
  },
  runBtn: {
    marginTop: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: theme.primarySoft || '#e0f2fe',
    borderRadius: 6,
    alignSelf: 'flex-start',
  },
  runBtnText: {
    fontWeight: '700',
    fontSize: 12,
    color: theme.primary,
  },
  body: {
    maxHeight: 220,
    marginTop: 8,
  },
  mono: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 11,
    lineHeight: 16,
    color: theme.textSecondary,
  },
  hintBtn: {
    marginVertical: 6,
    paddingVertical: 6,
  },
  hintText: {
    fontSize: 12,
    color: theme.textMuted,
    textDecorationLine: 'underline',
  },
});