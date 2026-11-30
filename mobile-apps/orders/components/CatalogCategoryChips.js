import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { theme } from '../shared/theme';
import { UNCATEGORIZED_FILTER, uniqueCategoriesFromRows } from '../lib/catalogCategoryFilter';

export default function CatalogCategoryChips({
  rows,
  value,
  onChange,
  allLabel,
  uncategorizedLabel,
}) {
  const cats = uniqueCategoriesFromRows(rows);
  const options = [
    { id: '', name: allLabel },
    { id: UNCATEGORIZED_FILTER, name: uncategorizedLabel },
    ...cats,
  ];
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      style={styles.wrap}
    >
      {options.map((opt) => {
        const selected = String(value || '') === String(opt.id);
        return (
          <Pressable
            key={opt.id || 'all'}
            onPress={() => onChange(opt.id)}
            style={[styles.chip, selected && styles.chipOn]}
          >
            <Text style={[styles.chipText, selected && styles.chipTextOn]}>{opt.name}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  wrap: { marginBottom: 10, flexGrow: 0 },
  row: { gap: 8, paddingRight: 12, alignItems: 'center' },
  chip: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipOn: {
    borderColor: theme.primary,
    backgroundColor: '#eff6ff',
  },
  chipText: { fontSize: 13, fontWeight: '600', color: theme.textDim },
  chipTextOn: { color: theme.primary },
});
