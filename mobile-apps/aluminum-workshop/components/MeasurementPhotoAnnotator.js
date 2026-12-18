import { useRef, useState } from 'react';
import {
  Pressable, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Image } from 'react-native';
import Svg, { Line, Text as SvgText } from 'react-native-svg';
import { theme } from '../shared/theme';

const KINDS = [
  { id: 'width', label: 'W' },
  { id: 'height', label: 'H' },
];

export default function MeasurementPhotoAnnotator({
  uri, annotations, onChange, pendingKind, onPendingKind,
}) {
  const box = useRef({ w: 1, h: 1 });
  const [tap, setTap] = useState(null);
  const [value, setValue] = useState('');

  const kind = pendingKind || 'width';

  const onLayout = (e) => {
    box.current = {
      w: e.nativeEvent.layout.width || 1,
      h: e.nativeEvent.layout.height || 1,
    };
  };

  const onPress = (e) => {
    const { locationX, locationY } = e.nativeEvent;
    const nx = locationX / box.current.w;
    const ny = locationY / box.current.h;
    if (!tap) {
      setTap({ x: nx, y: ny });
      return;
    }
    const nextAnn = {
      id: `ann-${kind}-${Date.now()}`,
      kind,
      start: tap,
      end: { x: nx, y: ny },
      originalValue: Number(value),
      originalUnit: 'cm',
    };
    if (!(Number(value) > 0)) {
      setTap(null);
      return;
    }
    const rest = (annotations || []).filter((a) => a.kind !== kind);
    onChange([...rest, nextAnn]);
    setTap(null);
    setValue('');
    const order = ['width', 'height'];
    const idx = order.indexOf(kind);
    onPendingKind?.(order[Math.min(order.length - 1, idx + 1)]);
  };

  return (
    <View>
      <View style={styles.stage} onLayout={onLayout}>
        <Pressable onPress={onPress} style={StyleSheet.absoluteFill}>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="contain" />
          <Svg width="100%" height="100%" style={StyleSheet.absoluteFill} pointerEvents="none">
            {(annotations || []).map((ann) => (
              <Line
                key={ann.id}
                x1={`${(ann.start?.x || 0) * 100}%`}
                y1={`${(ann.start?.y || 0) * 100}%`}
                x2={`${(ann.end?.x || 0) * 100}%`}
                y2={`${(ann.end?.y || 0) * 100}%`}
                stroke="#38bdf8"
                strokeWidth="4"
              />
            ))}
            {(annotations || []).map((ann) => (
              <SvgText
                key={`${ann.id}-t`}
                x={`${(((ann.start?.x || 0) + (ann.end?.x || 0)) / 2) * 100}%`}
                y={`${((((ann.start?.y || 0) + (ann.end?.y || 0)) / 2) * 100) - 2}%`}
                fill="#fff"
                stroke="#0b1220"
                strokeWidth="0.6"
                fontSize="16"
                fontWeight="700"
                textAnchor="middle"
              >
                {`${String(ann.kind || '').toUpperCase()} ${ann.originalValue} ${ann.originalUnit}`}
              </SvgText>
            ))}
          </Svg>
        </Pressable>
      </View>
      <View style={styles.bar}>
        <Text style={styles.hint}>
          Tap two points on the photo for {kind.toUpperCase()} (cm)
          {tap ? ' (end point)' : ' (start point)'}
        </Text>
        <View style={styles.row}>
          {KINDS.map((k) => (
            <Pressable
              key={k.id}
              style={[styles.chip, kind === k.id && styles.chipOn]}
              onPress={() => { onPendingKind?.(k.id); setTap(null); }}
            >
              <Text style={styles.chipText}>{k.label}</Text>
            </Pressable>
          ))}
          <TextInput
            value={value}
            onChangeText={setValue}
            keyboardType="decimal-pad"
            placeholder="cm"
            placeholderTextColor="#889"
            style={styles.num}
          />
          <Text style={styles.chipText}>cm</Text>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { height: 280, backgroundColor: '#111', borderRadius: 8, overflow: 'hidden' },
  bar: { marginTop: 8, padding: 8, backgroundColor: '#1a2230', borderRadius: 8 },
  hint: { color: theme.textMuted, marginBottom: 6, fontSize: 13 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, backgroundColor: '#223' },
  chipOn: { backgroundColor: '#1565c0' },
  chipText: { color: '#fff', fontWeight: '700' },
  num: {
    minWidth: 72, borderWidth: 1, borderColor: '#445', borderRadius: 8, padding: 8, color: '#fff',
  },
});
