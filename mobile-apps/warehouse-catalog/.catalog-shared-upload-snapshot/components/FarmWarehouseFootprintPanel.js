import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import {
  formatWarehouseFootprintDims,
  formatWarehouseVolumeM3,
  parseWarehouseFootprintMeters,
  readWarehouseFootprintM,
  warehouseFootprintCapacityM3,
  warehouseUtilizationPercent,
} from '../farmWarehouseFootprint';
import { theme } from '../theme';

export default function FarmWarehouseFootprintPanel({
  warehouse,
  stockM3 = 0,
  linesMissingDims = 0,
  title,
  hideDimensions = false,
  capacityM3: capacityOverride,
}) {
  const saved = useMemo(() => readWarehouseFootprintM(warehouse), [warehouse]);
  const footprintMeters = useMemo(
    () => parseWarehouseFootprintMeters(saved.lengthM, saved.widthM, saved.heightM),
    [saved.lengthM, saved.widthM, saved.heightM],
  );
  const derivedCapacity = useMemo(
    () => warehouseFootprintCapacityM3(footprintMeters),
    [footprintMeters],
  );
  const capacityM3 = capacityOverride !== undefined ? capacityOverride : derivedCapacity;
  const utilization = warehouseUtilizationPercent(stockM3, capacityM3);
  const label = String(warehouse?.label || warehouse?.name || 'Warehouse').trim();
  const heading = title || `Warehouse space — ${label}`;
  const dimsLine = formatWarehouseFootprintDims(warehouse);

  return (
    <View style={styles.root}>
      <Text style={styles.title}>{heading}</Text>
      <View style={styles.statsRow}>
        {hideDimensions ? null : (
          <View style={styles.stat}>
            <Text style={styles.statLabel}>Warehouse dimensions</Text>
            <Text style={styles.statValue}>{dimsLine}</Text>
          </View>
        )}
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Stock on list</Text>
          <Text style={styles.statValue}>{formatWarehouseVolumeM3(stockM3)} m³</Text>
          {linesMissingDims > 0 ? (
            <Text style={styles.statNote}>
              {linesMissingDims} without dims
            </Text>
          ) : null}
        </View>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Warehouse capacity</Text>
          <Text style={styles.statValue}>
            {capacityM3 != null ? `${formatWarehouseVolumeM3(capacityM3)} m³` : '—'}
          </Text>
        </View>
        <View style={styles.stat}>
          <Text style={styles.statLabel}>Used</Text>
          <Text style={styles.statValue}>
            {utilization != null ? `${utilization.toLocaleString('en-US', { maximumFractionDigits: 1 })}%` : '—'}
          </Text>
        </View>
      </View>
      {utilization != null && capacityM3 > 0 ? (
        <View style={styles.barTrack}>
          <View
            style={[
              styles.barFill,
              utilization > 100 && styles.barFillOver,
              { width: `${Math.min(100, utilization)}%` },
            ]}
          />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    marginHorizontal: 12,
    marginBottom: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(148, 163, 184, 0.35)',
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
  },
  title: { color: theme.text, fontSize: 15, fontWeight: '700', marginBottom: 10 },
  statsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 16, marginBottom: 10 },
  stat: { minWidth: 120, flexGrow: 1, flexBasis: '40%' },
  statLabel: { color: theme.textMuted, fontSize: 10, textTransform: 'uppercase', letterSpacing: 0.5 },
  statValue: { color: theme.text, fontSize: 17, fontWeight: '700', marginTop: 2 },
  statNote: { color: theme.textMuted, fontSize: 10, marginTop: 2 },
  barTrack: {
    height: 8,
    borderRadius: 4,
    backgroundColor: 'rgba(148, 163, 184, 0.25)',
    overflow: 'hidden',
  },
  barFill: { height: '100%', backgroundColor: '#22c55e', borderRadius: 4 },
  barFillOver: { backgroundColor: '#f97316' },
});
