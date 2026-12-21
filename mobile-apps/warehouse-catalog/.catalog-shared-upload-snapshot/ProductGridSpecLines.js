import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  formatAssemblyDimensions,
  formatAssemblyVolumeAmount,
} from './warehouseAssemblySpecs';
import { theme } from './theme';

function Field({ label, value }) {
  return (
    <>
      <Text style={styles.head}>{label}</Text>
      <Text style={styles.value}>{value || '—'}</Text>
    </>
  );
}

function volumeDisplay(volText, assembly, stockQty, dimHost) {
  if (volText != null) {
    const raw = String(volText || '').trim();
    if (!raw) return '—';
    return raw.replace(/^total m³:\s*/i, '').replace(/\s*m³\s*$/i, '').trim() || '—';
  }
  const host = dimHost || assembly;
  const amount = host ? formatAssemblyVolumeAmount(host, stockQty) : null;
  return amount != null ? String(amount) : '—';
}

function ProductGridSpecLines({
  title,
  sku,
  assembly,
  stockQty,
  dimHost,
  dimText,
  dimLines,
  volText,
  extra,
}) {
  const host = dimHost || assembly;
  const lines = Array.isArray(dimLines)
    ? dimLines.map((line) => String(line?.text || line || '').trim()).filter(Boolean)
    : [];
  const dims = dimText != null
    ? (String(dimText || '').trim() || '—')
    : (host ? (formatAssemblyDimensions(host) || '—') : '—');
  const vol = volumeDisplay(volText, assembly, stockQty, dimHost);
  return (
    <View style={styles.block}>
      {title != null && String(title).trim() ? (
        <Text style={styles.title} numberOfLines={2}>{String(title).trim()}</Text>
      ) : null}
      <Field label="Sku" value={String(sku || '').trim() || '—'} />
      {lines.length > 1 ? (
        <>
          <Text style={styles.head}>Dimension</Text>
          {lines.map((text) => (
            <Text key={text} style={styles.value}>{text}</Text>
          ))}
        </>
      ) : (
        <Field label="Dimension" value={lines[0] || dims} />
      )}
      <Field label="Total m³" value={vol} />
      {extra}
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    alignItems: 'center',
    paddingTop: 2,
    paddingHorizontal: 2,
  },
  title: {
    color: theme.text,
    fontSize: 12,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 15,
    marginBottom: 1,
  },
  head: {
    color: theme.text,
    fontSize: 10,
    fontWeight: '800',
    textDecorationLine: 'underline',
    textAlign: 'center',
    marginTop: 3,
    lineHeight: 12,
  },
  value: {
    color: theme.textMuted,
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
    lineHeight: 13,
  },
});

export default memo(ProductGridSpecLines);
