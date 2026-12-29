import { useEffect, useState } from 'react';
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
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { theme } from './theme';
import {
  fetchWarehouseCatalogLabelPreview,
  printWarehouseCatalogLabel,
} from './warehouseCatalogLabelApi';

export default function CatalogLabelPrintModal({
  visible,
  item,
  onClose,
}) {
  const color = String(item?.color || '').trim();
  const boxLine = String(item?.boxLine || item?.box_line || '').trim();
  const boxRowKind = String(item?.boxRowKind || item?.box_row_kind || '').trim();
  const catalogNumber = String(item?.catalogNumber || item?.catalog_number || '').trim();
  const boxUnitsPerCarton = Math.max(0, Math.floor(Number(item?.boxUnitsPerCarton) || 0));
  const photoFloor = String(item?.photoFloor || item?.photo_floor || 'floor1').trim() || 'floor1';
  const dimensionOptions = Array.isArray(item?.dimensionOptions) ? item.dimensionOptions : [];
  const [dimId, setDimId] = useState('');
  const selectedDim = dimensionOptions.find((row) => String(row.id) === String(dimId)) || null;
  const name = String(selectedDim?.name || item?.name || '').trim();
  const sku = String(selectedDim?.sku || item?.sku || '').trim();
  const dimLength = selectedDim
    ? selectedDim.dimLength
    : (item?.dimLength ?? item?.dim_length ?? '');
  const dimWidth = selectedDim
    ? selectedDim.dimWidth
    : (item?.dimWidth ?? item?.dim_width ?? '');
  const dimHeight = selectedDim
    ? selectedDim.dimHeight
    : (item?.dimHeight ?? item?.dim_height ?? '');
  const dimensionsDisplay = String(
    selectedDim?.dimensionsDisplay || item?.dimensionsDisplay || '',
  ).trim();
  const [copies, setCopies] = useState(1);
  const [copiesInput, setCopiesInput] = useState('1');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [labelPreview, setLabelPreview] = useState(null);
  const [labelPng, setLabelPng] = useState('');
  const [labelCopies, setLabelCopies] = useState(1);
  const [printWarning, setPrintWarning] = useState('');

  const copiesFromStock = (raw) => Math.max(1, Math.floor(Number(raw) || 0));

  useEffect(() => {
    if (!visible) return;
    const opts = Array.isArray(item?.dimensionOptions) ? item.dimensionOptions : [];
    const initial = opts[0] || null;
    setDimId(initial?.id ? String(initial.id) : '');
    const n = copiesFromStock(initial ? initial.stockQty : item?.defaultCopies);
    setCopies(n);
    setCopiesInput(String(n));
    setError('');
    setBusy(false);
    setPreviewOpen(false);
    setLabelPreview(null);
    setLabelPng('');
    setPrintWarning('');
  }, [visible, item?.defaultCopies, name, sku]);

  const commitCopiesInput = (raw) => {
    const n = Math.max(1, Math.floor(Number(String(raw ?? '').trim()) || 0));
    setCopies(n);
    setCopiesInput(String(n));
    return n;
  };

  const closeAll = () => {
    setPreviewOpen(false);
    onClose();
  };

  const onPrint = async () => {
    if (!name || !sku || busy) return;
    const printCopies = commitCopiesInput(copiesInput);
    setBusy(true);
    setError('');
    try {
      const result = await printWarehouseCatalogLabel({
        name,
        sku,
        copies: printCopies,
        color,
        boxUnitsPerCarton,
        boxLine,
        boxRowKind,
        catalogNumber,
        dimLength,
        dimWidth,
        dimHeight,
        photoFloor,
      });
      const warning = String(result?.labelPrintWarning || '').trim();
      setPrintWarning(warning);
      setLabelCopies(result?.labelCopies || copies);
      let label = result?.label;
      let png = result?.labelPreviewPngBase64 || '';
      if (!png && label?.sku && label?.name) {
        try {
          const prev = await fetchWarehouseCatalogLabelPreview({
            name: label.name,
            sku: label.sku,
            printedAt: label.printed_at,
            color: label.color || color,
            boxUnitsPerCarton,
            boxLine,
            boxRowKind,
            catalogNumber,
            dimLength,
            dimWidth,
            dimHeight,
          });
          png = prev?.label_preview_png_base64 || '';
          if (!label && prev?.label) label = prev.label;
        } catch {
          // preview optional
        }
      }
      setLabelPreview(label || { name, sku });
      setLabelPng(png);
      setPreviewOpen(true);
    } catch (err) {
      setError(err?.message || 'Label print failed.');
    } finally {
      setBusy(false);
    }
  };

  if (!visible) return null;

  const previewUri = labelPng ? `data:image/png;base64,${labelPng}` : null;
  const previewSub = printWarning
    ? 'Preview only — labels were not sent to the printer. Check Zebra settings on the server.'
    : (labelCopies > 1
      ? `${labelCopies} labels sent to the printer.`
      : 'Label sent to the printer.');

  return (
    <>
      <Modal visible={visible && !previewOpen} transparent animationType="fade" onRequestClose={closeAll}>
        <Pressable style={styles.backdrop} onPress={closeAll}>
          <Pressable style={styles.card} onPress={(e) => e.stopPropagation()}>
            <View style={styles.titleRow}>
              <MaterialCommunityIcons name="printer" size={24} color={theme.primary} />
              <Text style={styles.title}>Print warehouse label</Text>
            </View>
            <Text style={styles.name} numberOfLines={3}>{name}</Text>
            <Text style={styles.sku}>{sku}</Text>
            {color ? (
              <Text style={styles.colorLine}>Color: {color}</Text>
            ) : null}
            {dimensionOptions.length > 1 ? (
              <View style={styles.dimBlock}>
                <Text style={styles.qtyLabel}>Dimension</Text>
                {dimensionOptions.map((row) => {
                  const on = String(row.id) === String(dimId);
                  return (
                    <Pressable
                      key={row.id}
                      style={[styles.dimOption, on && styles.dimOptionOn]}
                      onPress={() => {
                        setDimId(String(row.id));
                        const n = copiesFromStock(row.stockQty);
                        setCopies(n);
                        setCopiesInput(String(n));
                      }}
                    >
                      <Text style={[styles.dimOptionText, on && styles.dimOptionTextOn]}>
                        {row.dimensionsDisplay} — on hand {row.stockQty}
                      </Text>
                    </Pressable>
                  );
                })}
                <Text style={styles.stockHint}>
                  Copies filled from on-hand qty. Change if you need a different print count.
                </Text>
              </View>
            ) : dimensionsDisplay ? (
              <Text style={styles.colorLine}>Dimensions: {dimensionsDisplay}</Text>
            ) : null}

            <View style={styles.qtyRow}>
              <Text style={styles.qtyLabel}>Copies</Text>
              <Pressable
                style={styles.qtyBtn}
                onPress={() => {
                  const next = Math.max(1, copies - 1);
                  setCopies(next);
                  setCopiesInput(String(next));
                }}
                accessibilityLabel="Decrease copies"
              >
                <Text style={styles.qtyBtnText}>−</Text>
              </Pressable>
              <TextInput
                style={styles.qtyInput}
                value={copiesInput}
                onChangeText={(v) => {
                  const digits = String(v || '').replace(/\D/g, '');
                  setCopiesInput(digits);
                  if (digits) {
                    setCopies(Math.max(1, Math.floor(Number(digits) || 0)));
                  }
                }}
                onBlur={() => commitCopiesInput(copiesInput)}
                keyboardType="number-pad"
                maxLength={4}
                selectTextOnFocus
                editable={!busy}
                accessibilityLabel="Label copies"
              />
              <Pressable
                style={styles.qtyBtn}
                onPress={() => {
                  const next = copies + 1;
                  setCopies(next);
                  setCopiesInput(String(next));
                }}
                accessibilityLabel="Increase copies"
              >
                <Text style={styles.qtyBtnText}>+</Text>
              </Pressable>
            </View>

            {error ? <Text style={styles.error}>{error}</Text> : null}

            <Pressable
              style={[styles.primaryBtn, busy && styles.btnBusy]}
              onPress={onPrint}
              disabled={busy || !name || !sku}
            >
              {busy ? (
                <ActivityIndicator color="#0f172a" />
              ) : (
                <Text style={styles.primaryBtnText}>Print on Zebra</Text>
              )}
            </Pressable>
            <Pressable style={styles.cancelBtn} onPress={closeAll} disabled={busy}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={previewOpen} transparent animationType="slide" onRequestClose={closeAll}>
        <View style={styles.backdrop}>
          <View style={styles.card}>
            <Text style={styles.title}>Label preview</Text>
            <Text style={styles.previewSub}>{previewSub}</Text>
            {printWarning ? <Text style={styles.warn}>{printWarning}</Text> : null}
            {previewUri ? (
              <ScrollView horizontal contentContainerStyle={styles.imageWrap}>
                <Image
                  source={{ uri: previewUri }}
                  style={styles.labelImage}
                  resizeMode="contain"
                  accessibilityLabel="Printed label preview"
                />
              </ScrollView>
            ) : labelPreview ? (
              <View style={styles.fallback}>
                <Text style={styles.fallbackSku}>{labelPreview.sku}</Text>
                <Text style={styles.fallbackName}>{labelPreview.name}</Text>
              </View>
            ) : null}
            <Pressable style={styles.primaryBtn} onPress={closeAll}>
              <Text style={styles.primaryBtnText}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </>
  );
}

export function CatalogLabelPrintIconButton({ onPress, disabled }) {
  return (
    <Pressable
      onPress={(evt) => {
        evt?.stopPropagation?.();
        onPress?.();
      }}
      disabled={disabled}
      hitSlop={10}
      style={[styles.iconBtn, disabled && styles.iconBtnDisabled]}
      accessibilityLabel="Print Zebra label"
      accessibilityRole="button"
    >
      <MaterialCommunityIcons name="printer" size={20} color={disabled ? '#475569' : '#38bdf8'} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: theme.surface,
    borderRadius: 14,
    padding: 18,
    maxHeight: '92%',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  title: { flex: 1, fontSize: 17, fontWeight: '700', color: theme.text },
  name: { fontSize: 15, fontWeight: '600', color: theme.text, marginBottom: 4 },
  sku: { fontSize: 13, color: theme.textMuted, fontFamily: 'monospace', marginBottom: 14 },
  colorLine: { fontSize: 13, color: theme.text, marginBottom: 10 },
  dimBlock: { marginBottom: 12, gap: 6 },
  dimOption: {
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: theme.bg,
  },
  dimOptionOn: {
    borderColor: theme.primary,
    backgroundColor: 'rgba(56,189,248,0.12)',
  },
  dimOptionText: { fontSize: 13, color: theme.text },
  dimOptionTextOn: { fontWeight: '700' },
  stockHint: { fontSize: 12, color: theme.textMuted, marginTop: 4 },
  qtyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 14,
  },
  qtyLabel: { color: theme.textMuted, fontSize: 14, flex: 1 },
  qtyBtn: {
    minWidth: 40,
    minHeight: 40,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.border,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.bg,
  },
  qtyBtnText: { fontSize: 20, fontWeight: '700', color: theme.text },
  qtyInput: {
    fontSize: 18,
    fontWeight: '800',
    minWidth: 48,
    maxWidth: 72,
    textAlign: 'center',
    color: theme.text,
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 8,
    backgroundColor: theme.bg,
  },
  qtyVal: { fontSize: 18, fontWeight: '800', minWidth: 32, textAlign: 'center', color: theme.text },
  error: { color: theme.danger, fontSize: 13, marginBottom: 10 },
  primaryBtn: {
    backgroundColor: theme.primary,
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#0f172a', fontWeight: '700', fontSize: 15 },
  btnBusy: { opacity: 0.65 },
  cancelBtn: { marginTop: 10, paddingVertical: 8, alignItems: 'center' },
  cancelText: { color: '#38bdf8', fontWeight: '600', fontSize: 14 },
  previewSub: { fontSize: 13, color: theme.textMuted, marginBottom: 8 },
  warn: { fontSize: 13, color: theme.danger, marginBottom: 10, lineHeight: 18 },
  imageWrap: { alignItems: 'center', paddingVertical: 8 },
  labelImage: { width: 300, height: 255, borderRadius: 6, backgroundColor: '#fff' },
  fallback: { padding: 12, alignItems: 'center' },
  fallbackSku: { fontSize: 18, fontWeight: '700', color: theme.text },
  fallbackName: { fontSize: 14, color: theme.text, marginTop: 6, textAlign: 'center' },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#334155',
    backgroundColor: 'rgba(15, 23, 42, 0.85)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconBtnDisabled: { opacity: 0.4 },
});
