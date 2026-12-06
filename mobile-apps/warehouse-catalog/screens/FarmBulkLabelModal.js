import { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { theme } from '../shared/theme';
import {
  fetchWarehouseCatalogLabelPreview,
  printWarehouseCatalogLabel,
} from '../shared/warehouseCatalogLabelApi';
import { isFarmBoardCatalogCategory, readFarmCatalogNumber } from '../shared/farmBoardCatalogNumber';

export default function FarmBulkLabelModal({
  visible,
  products,
  onClose,
}) {
  const rows = useMemo(
    () => (products || []).map((p) => ({
      id: String(p.assembly_id || p.id),
      name: String(p.name || p.raw_name || '').trim(),
      sku: String(p.family_sku || '').trim(),
      catalogNumber: readFarmCatalogNumber(p),
      categoryName: String(p.category_name || '').trim(),
      board: isFarmBoardCatalogCategory(p.category_name),
      stockOnHand: Math.max(0, Math.floor(Number(
        p.stockOnHand ?? p.quantity ?? p.farm_qty ?? p.grand_qty ?? 0,
      ) || 0)),
      dimLength: p.dim_length ?? p.dimLength,
      dimWidth: p.dim_width ?? p.dimWidth,
      dimHeight: p.dim_height ?? p.dimHeight,
    })).filter((r) => r.id && r.sku && r.name),
    [products],
  );
  const [qtyById, setQtyById] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previewPng, setPreviewPng] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [printedCount, setPrintedCount] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const next = {};
    rows.forEach((r) => { next[r.id] = Math.max(0, Math.floor(Number(r.stockOnHand) || 0)); });
    setQtyById(next);
    setError('');
    setBusy(false);
    setPreviewOpen(false);
    setPreviewPng('');
  }, [visible, rows]);

  const setQty = (id, raw) => {
    const n = Math.max(0, Math.floor(Number(String(raw ?? '').trim()) || 0));
    setQtyById((prev) => ({ ...prev, [id]: n }));
  };

  const jobsWithQty = () => rows.filter((r) => Math.max(0, Number(qtyById[r.id]) || 0) > 0);

  const onPreview = async () => {
    const sample = jobsWithQty()[0] || rows.find((r) => r.catalogNumber) || rows[0];
    if (!sample) {
      setError('No farm products to preview.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const prev = await fetchWarehouseCatalogLabelPreview({
        name: sample.name,
        sku: sample.sku,
        catalogNumber: sample.catalogNumber,
        photoFloor: 'floor1',
        dimLength: sample.dimLength,
        dimWidth: sample.dimWidth,
        dimHeight: sample.dimHeight,
      });
      const png = prev?.label_preview_png_base64 || '';
      if (!png) throw new Error('Could not build label preview.');
      setPrintedCount(0);
      setPreviewPng(png);
      setPreviewOpen(true);
    } catch (e) {
      setError(e?.message || 'Label preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const onPrint = async () => {
    const jobs = jobsWithQty();
    if (!jobs.length) {
      setError('Set print qty on at least one product.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let lastPng = '';
      let count = 0;
      for (const job of jobs) {
        const copies = Math.max(1, Math.floor(Number(qtyById[job.id]) || 0));
        const result = await printWarehouseCatalogLabel({
          name: job.name,
          sku: job.sku,
          copies,
          catalogNumber: job.catalogNumber,
          photoFloor: 'floor1',
          dimLength: job.dimLength,
          dimWidth: job.dimWidth,
          dimHeight: job.dimHeight,
        });
        count += copies;
        lastPng = result?.labelPreviewPngBase64 || lastPng;
        if (!lastPng && job.sku) {
          try {
            const prev = await fetchWarehouseCatalogLabelPreview({
              name: job.name,
              sku: job.sku,
              catalogNumber: job.catalogNumber,
              dimLength: job.dimLength,
              dimWidth: job.dimWidth,
              dimHeight: job.dimHeight,
            });
            lastPng = prev?.label_preview_png_base64 || lastPng;
          } catch {
            /* preview optional */
          }
        }
      }
      setPrintedCount(count);
      setPreviewPng(lastPng);
      setPreviewOpen(true);
    } catch (e) {
      setError(e?.message || 'Bulk label print failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!visible) return null;

  return (
    <>
      <Modal visible={visible && !previewOpen} transparent animationType="fade" onRequestClose={onClose}>
        <View style={styles.backdrop}>
          <View style={styles.card}>
            <Text style={styles.title}>Bulk print farm labels</Text>
            <Text style={styles.hint}>
              All listed products with current on-hand qty as copies. Color # prints on Melamine / MDF 16mm labels when assigned.
            </Text>
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              {rows.map((row) => (
                <View key={row.id} style={styles.row}>
                  <View style={styles.rowInfo}>
                    <Text style={styles.rowName} numberOfLines={2}>{row.name}</Text>
                    <Text style={styles.rowSku}>{row.sku}</Text>
                    <Text style={styles.rowCat}>On stock {row.stockOnHand}</Text>
                    {row.board ? (
                      <Text style={styles.rowCat}>Color # {row.catalogNumber || '—'}</Text>
                    ) : null}
                  </View>
                  <TextInput
                    style={styles.qty}
                    keyboardType="number-pad"
                    value={String(qtyById[row.id] ?? 0)}
                    editable={!busy}
                    onChangeText={(t) => setQty(row.id, t.replace(/[^0-9]/g, ''))}
                    accessibilityLabel={`Print qty for ${row.name}`}
                  />
                </View>
              ))}
            </ScrollView>
            <View style={styles.footer}>
              <Pressable
                style={[styles.secondary, busy && styles.disabled]}
                onPress={onPreview}
                disabled={busy}
              >
                <Text style={styles.secondaryText}>Preview</Text>
              </Pressable>
              <Pressable
                style={[styles.primary, busy && styles.disabled]}
                onPress={onPrint}
                disabled={busy}
              >
                {busy ? <ActivityIndicator color="#0f172a" /> : <Text style={styles.primaryText}>Print</Text>}
              </Pressable>
            </View>
            <Pressable style={[styles.secondary, { marginTop: 8 }]} onPress={onClose} disabled={busy}>
              <Text style={styles.secondaryText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      <Modal
        visible={previewOpen}
        transparent
        animationType="fade"
        onRequestClose={() => { setPreviewOpen(false); onClose(); }}
      >
        <View style={styles.backdrop}>
          <View style={styles.card}>
            <Text style={styles.title}>Label preview</Text>
            <Text style={styles.hint}>
              {printedCount
                ? `${printedCount} label${printedCount === 1 ? '' : 's'} queued.`
                : 'Preview only — nothing printed yet.'}
            </Text>
            {previewPng ? (
              <Image
                source={{ uri: `data:image/png;base64,${previewPng}` }}
                style={styles.preview}
                resizeMode="contain"
              />
            ) : (
              <Text style={styles.hint}>Preview image unavailable.</Text>
            )}
            <Pressable style={styles.secondary} onPress={() => { setPreviewOpen(false); onClose(); }}>
              <Text style={styles.secondaryText}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    justifyContent: 'center',
    padding: 12,
  },
  card: {
    backgroundColor: theme.surfaceElevated,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    padding: 14,
    maxHeight: '90%',
  },
  title: { color: theme.text, fontSize: 18, fontWeight: '800', marginBottom: 6 },
  hint: { color: theme.textMuted, fontSize: 13, marginBottom: 10 },
  error: { color: theme.danger, fontWeight: '700', marginBottom: 8 },
  list: { maxHeight: 420 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: theme.border,
  },
  rowInfo: { flex: 1, minWidth: 0 },
  rowName: { color: theme.text, fontWeight: '700', fontSize: 14 },
  rowSku: { color: theme.textMuted, fontSize: 11, marginTop: 2 },
  rowCat: { color: '#38bdf8', fontSize: 12, fontWeight: '700', marginTop: 2 },
  qty: {
    width: 64,
    backgroundColor: theme.surface,
    borderColor: theme.border,
    borderWidth: 1,
    borderRadius: 8,
    color: theme.text,
    fontWeight: '800',
    textAlign: 'center',
    paddingVertical: 8,
  },
  footer: { flexDirection: 'row', gap: 10, marginTop: 12 },
  primary: {
    flex: 1,
    backgroundColor: theme.primary,
    borderRadius: 8,
    paddingVertical: 12,
    alignItems: 'center',
  },
  primaryText: { color: '#0f172a', fontWeight: '800', fontSize: 16 },
  secondary: {
    flex: 1,
    backgroundColor: theme.surface,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    paddingVertical: 12,
    alignItems: 'center',
  },
  secondaryText: { color: theme.text, fontWeight: '700', fontSize: 16 },
  disabled: { opacity: 0.5 },
  preview: { width: '100%', height: 280, backgroundColor: '#fff', borderRadius: 8, marginBottom: 12 },
});
