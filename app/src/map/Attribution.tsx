import { Linking, Text, View } from 'react-native';
import { isWeb, useTheme } from '../ui/theme';
import * as tokens from '../ui/tokens';

const LINKS = {
  osm: ['© OpenStreetMap', 'https://www.openstreetmap.org/copyright'],
  omt: ['© OpenMapTiles', 'https://www.openmaptiles.org/'],
  ofm: ['OpenFreeMap', 'https://openfreemap.org'],
} as const;

export const CREDIT_HEIGHT = 32; // with a margin above, so no name is written under it
export const CREDIT_GAP = 6; // to the edge of the map, or of the panel over it

// Required by the data and tile licenses. It must stay visible above any panel: `bottom` is the edge of what covers the map.
export function Attribution({ live, bottom, width, dark }: { live: boolean; bottom: number; width: number; dark: boolean }) {
  const { font } = useTheme();
  const c = dark ? tokens.dark : tokens.light;
  const shown = live ? [LINKS.ofm, LINKS.omt, LINKS.osm] : [LINKS.osm];
  return (
    <View
      style={{
        position: 'absolute', left: CREDIT_GAP, bottom, maxWidth: Math.min(width - CREDIT_GAP * 2, 480),
        flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6, backgroundColor: c.panel,
      }}
    >
      {shown.map(([text, url]) => (
        <Text
          key={url} role="link" {...(isWeb ? { href: url, hrefAttrs: { target: '_blank', rel: 'noopener noreferrer' } } : { onPress: () => void Linking.openURL(url) })}
          style={[font('text'), { fontSize: 13, lineHeight: 24, color: c.soft, textDecorationLine: 'underline' }]}
        >
          {text}
        </Text>
      ))}
    </View>
  );
}
