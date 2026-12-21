import { useEffect, useState } from 'react';
import { Image, Platform, StyleSheet, View } from 'react-native';
import { theme } from './theme';

const naturalSizeByUri = new Map();

/**
 * Square white cell. Android Fresco ignores resizeMode contain for RGBA PNGs
 * (Black Cherry is 540×540 color-type 6) and draws the bitmap 1:1 top-left,
 * which clips to the logo. Measure the photo and letterbox with stretch.
 */
export default function CatalogUniformThumb({ uri, style }) {
  const src = String(uri || '').trim();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [nat, setNat] = useState({ w: 0, h: 0 });

  useEffect(() => {
    if (!src) {
      setNat({ w: 0, h: 0 });
      return undefined;
    }
    const cached = naturalSizeByUri.get(src);
    if (cached) {
      setNat(cached);
      return undefined;
    }
    setNat({ w: 0, h: 0 });
    let cancelled = false;
    Image.getSize(
      src,
      (w, h) => {
        if (!(w > 0 && h > 0)) return;
        const next = { w, h };
        naturalSizeByUri.set(src, next);
        if (!cancelled) setNat(next);
      },
      () => {
        const next = { w: 1, h: 1 };
        naturalSizeByUri.set(src, next);
        if (!cancelled) setNat(next);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [src]);

  let imgW = 0;
  let imgH = 0;
  if (box.w > 0 && box.h > 0 && nat.w > 0 && nat.h > 0) {
    const scale = Math.min(box.w / nat.w, box.h / nat.h);
    imgW = Math.max(1, Math.round(nat.w * scale));
    imgH = Math.max(1, Math.round(nat.h * scale));
  }

  return (
    <View
      style={[styles.frame, style]}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        const w = Math.round(width);
        const h = Math.round(height);
        if (w > 0 && h > 0 && (w !== box.w || h !== box.h)) setBox({ w, h });
      }}
    >
      {src && imgW > 0 ? (
        <Image
          source={{ uri: src }}
          style={{ width: imgW, height: imgH, backgroundColor: '#ffffff' }}
          resizeMode="stretch"
          resizeMethod={Platform.OS === 'android' ? 'resize' : 'auto'}
          fadeDuration={0}
          accessibilityLabel=""
        />
      ) : (
        <View style={styles.empty} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  empty: {
    width: '100%',
    height: '100%',
    backgroundColor: theme.surface,
  },
});
