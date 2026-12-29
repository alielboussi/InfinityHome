import { useMemo, useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { theme } from '../shared/theme';
import {
  countryFlagEmoji,
  filterCountries,
  formatCountryOfOriginDisplay,
  normalizeCountryOfOrigin,
} from '../shared/countryOfOrigin';

export default function CountryOfOriginPicker({
  value,
  onChange,
  placeholder = 'Country of origin',
}) {
  const code = normalizeCountryOfOrigin(value);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const options = useMemo(() => filterCountries(query), [query]);
  const label = code ? formatCountryOfOriginDisplay(code) : placeholder;

  return (
    <>
      <Pressable style={styles.field} onPress={() => setOpen(true)}>
        <Text style={[styles.fieldText, !code && styles.placeholder]} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
      {code ? (
        <Pressable onPress={() => onChange('')} hitSlop={8}>
          <Text style={styles.clear}>Clear country</Text>
        </Pressable>
      ) : null}
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.modal}>
          <Text style={styles.title}>Country of origin</Text>
          <TextInput
            style={styles.search}
            placeholder="Search country"
            placeholderTextColor={theme.textMuted}
            value={query}
            autoFocus
            onChangeText={setQuery}
          />
          <FlatList
            data={options}
            keyExtractor={(row) => row.code}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => (
              <Pressable
                style={styles.row}
                onPress={() => {
                  onChange(item.code);
                  setOpen(false);
                  setQuery('');
                }}
              >
                <Text style={styles.flag}>{countryFlagEmoji(item.code) || item.code}</Text>
                <Text style={styles.name}>{item.name}</Text>
                <Text style={styles.code}>{item.code}</Text>
              </Pressable>
            )}
          />
          <Pressable style={styles.close} onPress={() => setOpen(false)}>
            <Text style={styles.closeText}>Close</Text>
          </Pressable>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: {
    borderWidth: 1,
    borderColor: theme.border || '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 10,
    marginTop: 8,
    backgroundColor: '#fff',
  },
  fieldText: { color: theme.text, fontSize: 14 },
  placeholder: { color: theme.textMuted || '#64748b' },
  clear: { color: theme.textMuted || '#64748b', fontSize: 12, marginTop: 4 },
  modal: { flex: 1, paddingTop: 48, paddingHorizontal: 16, backgroundColor: theme.bg || '#0f172a' },
  title: { color: theme.text, fontSize: 18, fontWeight: '700', marginBottom: 12 },
  search: {
    borderWidth: 1,
    borderColor: theme.border || '#334155',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    color: theme.text,
    marginBottom: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 10 },
  flag: { fontSize: 18, width: 32 },
  name: { flex: 1, color: theme.text, fontSize: 15 },
  code: { color: theme.textMuted || '#94a3b8', fontSize: 12 },
  close: { paddingVertical: 16, alignItems: 'center' },
  closeText: { color: theme.text, fontWeight: '700' },
});
