import { Linking, Text, View } from 'react-native';
import { isWeb, useTheme } from '../ui/theme';
import * as tokens from '../ui/tokens';
import type { Frame } from './camera';

const LINKS = {
  osm: ['© OpenStreetMap', 'https://www.openstreetmap.org/copyright'],
  omt: ['© OpenMapTiles', 'https://www.openmaptiles.org/'],
  ofm: ['OpenFreeMap', 'https://openfreemap.org'],
} as const;

export const CREDIT_HEIGHT = 38; // with its margin, so no name is written under it

// Required by the data and tile licenses. It must stay visible above any panel.
export function Attribution({ live, frame, dark }: { live: boolean; frame: Frame; dark: boolean }) {
  const { font } = useTheme();
  const c = dark ? tokens.dark : tokens.light;
  const { padding, width } = frame;
  const shown = live ? [LINKS.ofm, LINKS.omt, LINKS.osm] : [LINKS.osm];
  return (
    <View
      style={{
        position: 'absolute', left: padding.left + 6, bottom: padding.bottom + 6, maxWidth: Math.min(width - padding.left - padding.right - 12, 480),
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
