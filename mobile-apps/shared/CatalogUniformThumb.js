import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { theme } from './theme';

/**
 * Square white cell. expo-image contentFit contain — Android RN Image was still covering.
 */
export default function CatalogUniformThumb({ uri, style }) {
  const src = String(uri || '').trim();
  return (
    <View style={[styles.frame, style]}>
      {src ? (
        <Image
          source={{ uri: src }}
          style={styles.image}
          contentFit="contain"
          contentPosition="center"
          cachePolicy="memory-disk"
          recyclingKey={src}
          transition={0}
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
  },
  image: {
    width: '100%',
    height: '100%',
    backgroundColor: '#ffffff',
  },
  empty: {
    width: '100%',
    height: '100%',
    backgroundColor: theme.surface,
  },
});
