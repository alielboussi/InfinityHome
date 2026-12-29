import { useCallback } from 'react';
import { FlatList, Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { DELIVERY_LIST_PERF } from '../lib/deliveryListPerf';
import {
  PRODUCT_GRID_CAPTION_MIN_HEIGHT,
  PRODUCT_GRID_CARD_HEIGHT,
  PRODUCT_GRID_QTY_BADGE_MIN_HEIGHT,
  PRODUCT_GRID_QTY_LINES,
  productGridDeliveryCellStyle,
  productGridDeliveryRowStyle,
} from '../shared/productGridCardLayout';
import { theme } from '../shared/theme';

export function deliveryWarehouseGridKey(item) {
  return String(item?.assembly_id || item?.id || item?.name || 'row');
}

export const deliveryWarehouseGridCellStyle = productGridDeliveryCellStyle;

export function DeliveryWarehouseGridCard({
  item,
  selected = false,
  onSelect,
  getImageUrl,
  getQtyLabel,
  getSku,
  disabled = false,
}) {
  const id = deliveryWarehouseGridKey(item);
  const name = String(item?.name || item?.assembly_name || id);
  const catalogNumber = String(item?.catalog_number || item?.farm_catalog_number || '').trim();
  const sku = String(
    (typeof getSku === 'function' ? getSku(item) : '')
    || item?.family_sku
    || item?.sku
    || '',
  ).trim();
  const dims = [item?.dim_length, item?.dim_width, item?.dim_height].some(
    (v) => v != null && v !== '' && Number.isFinite(Number(v)),
  )
    ? [item?.dim_length, item?.dim_width, item?.dim_height]
      .map((v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? '—' : String(Number(v))))
      .join(' × ') + ' cm'
    : '';
  const imageUrl = typeof getImageUrl === 'function' ? getImageUrl(item) : '';
  const qtyText = typeof getQtyLabel === 'function'
    ? getQtyLabel(item)
    : '';

  return (
    <Pressable
      disabled={disabled}
      onPress={() => typeof onSelect === 'function' && onSelect(item)}
      style={({ pressed }) => [
        styles.card,
        selected && styles.cardSelected,
        pressed && styles.cardPressed,
        disabled && styles.cardDisabled,
      ]}
    >
      <View style={styles.photoWrap}>
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={styles.photo} resizeMode="contain" />
        ) : (
          <View style={styles.placeholder}>
            <MaterialCommunityIcons name="image-off-outline" size={36} color={theme.textMuted} />
          </View>
        )}
        {qtyText ? (
          <View style={styles.qtyBadge}>
            <Text style={styles.qtyText} numberOfLines={PRODUCT_GRID_QTY_LINES}>{qtyText}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.caption}>
        <Text style={styles.name} numberOfLines={2}>{name}</Text>
        <Text style={styles.sku} numberOfLines={1}>{sku || ' '}</Text>
        <Text style={styles.meta} numberOfLines={1}>
          {catalogNumber ? `Cat. # ${catalogNumber}` : (dims || ' ')}
        </Text>
        {catalogNumber && dims ? (
          <Text style={styles.meta} numberOfLines={1}>{dims}</Text>
        ) : (
          <Text style={styles.meta} numberOfLines={1}> </Text>
        )}
        {(() => {
          const meta = item?.metadata && typeof item.metadata === 'object' ? item.metadata : {};
          const pallet = String(
            item?.pallet_location_number
            || meta.pallet_location_number
            || meta.pallet_location
            || '',
          ).trim();
          return pallet ? (
            <Text style={styles.meta} numberOfLines={1}>{`Pallet ${pallet}`}</Text>
          ) : (
            <Text style={styles.meta} numberOfLines={1}> </Text>
          );
        })()}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cell: productGridDeliveryCellStyle,
  card: {
    flex: 1,
    height: PRODUCT_GRID_CARD_HEIGHT,
    minHeight: PRODUCT_GRID_CARD_HEIGHT,
    maxHeight: PRODUCT_GRID_CARD_HEIGHT,
    backgroundColor: theme.card,
    borderRadius: theme.radius,
    borderWidth: 1,
    borderColor: theme.border,
    overflow: 'hidden',
  },
  cardSelected: { borderColor: theme.primary, borderWidth: 2 },
  cardPressed: { opacity: 0.92 },
  cardDisabled: { opacity: 0.55 },
  photoWrap: {
    width: '100%',
    aspectRatio: 1,
    backgroundColor: '#ffffff',
    position: 'relative',
  },
  photo: { width: '100%', height: '100%', backgroundColor: '#ffffff' },
  placeholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.surface,
  },
  qtyBadge: {
    position: 'absolute',
    right: 6,
    bottom: 6,
    maxWidth: '88%',
    minHeight: PRODUCT_GRID_QTY_BADGE_MIN_HEIGHT,
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: 'rgba(15, 23, 42, 0.82)',
  },
  qtyText: { color: '#ffffff', fontSize: 11, fontWeight: '800', textAlign: 'center' },
  caption: {
    paddingHorizontal: 10,
    paddingTop: 8,
    paddingBottom: 10,
  },
  name: {
    fontSize: 14,
    fontWeight: '800',
    color: theme.text,
    lineHeight: 18,
  },
  sku: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '700',
    color: theme.muted || theme.textMuted,
  },
  meta: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '600',
    color: theme.textMuted,
  },
  row: productGridDeliveryRowStyle,
});

export default function DeliveryWarehouseProductGrid({
  items = [],
  selectedId = '',
  onSelect,
  getImageUrl,
  getQtyLabel,
  getSku,
  isItemDisabled,
  ListHeaderComponent,
  ListFooterComponent,
  contentContainerStyle,
  extraData,
}) {
  const renderItem = useCallback(({ item }) => {
    const key = deliveryWarehouseGridKey(item);
    const selected = selectedId && key === String(selectedId);
    const disabled = typeof isItemDisabled === 'function' ? isItemDisabled(item) : false;
    return (
      <View style={deliveryWarehouseGridCellStyle}>
        <DeliveryWarehouseGridCard
          item={item}
          selected={selected}
          disabled={disabled}
          onSelect={onSelect}
          getImageUrl={getImageUrl}
          getQtyLabel={getQtyLabel}
          getSku={getSku}
        />
      </View>
    );
  }, [getImageUrl, getQtyLabel, getSku, isItemDisabled, onSelect, selectedId]);

  return (
    <FlatList
      data={items}
      keyExtractor={deliveryWarehouseGridKey}
      renderItem={renderItem}
      numColumns={2}
      columnWrapperStyle={styles.row}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={DELIVERY_LIST_PERF.initialNumToRender}
      maxToRenderPerBatch={DELIVERY_LIST_PERF.maxToRenderPerBatch}
      windowSize={DELIVERY_LIST_PERF.windowSize}
      updateCellsBatchingPeriod={DELIVERY_LIST_PERF.updateCellsBatchingPeriod}
      removeClippedSubviews={DELIVERY_LIST_PERF.removeClippedSubviews}
      ListHeaderComponent={ListHeaderComponent}
      ListFooterComponent={ListFooterComponent}
      contentContainerStyle={contentContainerStyle}
      extraData={extraData ?? selectedId}
    />
  );
}
