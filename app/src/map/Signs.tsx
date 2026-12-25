import type { LngLat } from '@blockassist/core';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { isWeb, useTheme } from '../ui/theme';
import { light, OVERPASS_SHIFT } from '../ui/tokens';
import { middle, toScreen, type Camera, type Frame, type XY } from './camera';
import { placeSigns, POLE, type SignSpot } from './placeSigns';

const TEXT = 19;
export const guessWidth = (text: string, size = TEXT) => Math.min(230, text.length * size * 0.56 + 28);

export interface MapSign { key: string; text: string; tone: 'you' | 'place'; at: LngLat | 'middle' }
interface Props { signs: MapSign[]; camera: Camera; frame: Frame; pole: string; ring: string }

// Small street signs. The words are also in the map's label, so screen readers skip these.
export function Signs({ signs, camera, frame, pole, ring }: Props) {
  const { textScale } = useTheme();
  const size = TEXT * Math.min(1.4, textScale);
  const height = Math.round(size * 1.25) + 18;
  const [widths, setWidths] = useState<Record<string, number>>({});
  const boxes = signs.map((s) => ({
    foot: s.at === 'middle' ? middle(frame) : toScreen(camera, frame, s.at),
    width: widths[`${s.key}:${s.text}`] ?? guessWidth(s.text, size),
    height,
  }));
  const spots = placeSigns(boxes, frame);
  // The southern sign is nearer to the reader, so it goes on top.
  const order = signs.map((_, i) => i).sort((a, b) => boxes[a]!.foot.y - boxes[b]!.foot.y);
  return (
    <>
      {order.map((i) => {
        const sign = signs[i]!;
        return (
          <Sign
            key={sign.key} sign={sign} spot={spots[i]!} foot={boxes[i]!.foot} height={height} size={size} pole={pole} ring={ring}
            onWidth={(w) => setWidths((all) => (all[`${sign.key}:${sign.text}`] === w ? all : { ...all, [`${sign.key}:${sign.text}`]: w }))}
          />
        );
      })}
    </>
  );
}

interface SignProps { sign: MapSign; spot: SignSpot; foot: XY; height: number; size: number; pole: string; ring: string; onWidth: (w: number) => void }

function Sign({ sign, spot, foot, height, size, pole, ring, onWidth }: SignProps) {
  const { font } = useTheme();
  const you = sign.tone === 'you';
  const plate = you ? light.you : light.sign;
  const ink = you ? light.onYou : light.onSign;
  const pinned = sign.at === 'middle';
  return (
    <View testID={`map-sign-${sign.key}`} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
      <View style={{ position: 'absolute', left: foot.x - 2.5, top: foot.y - spot.pole, width: 5, height: spot.pole, backgroundColor: pole }} />
      <View
        style={{
          position: 'absolute', left: foot.x - 9, top: foot.y - 9, width: 18, height: 18, borderRadius: 9,
          backgroundColor: plate, borderWidth: 3, borderColor: ink,
        }}
      />
      <View
        onLayout={(e) => onWidth(Math.ceil(e.nativeEvent.layout.width))}
        style={{ position: 'absolute', left: spot.left, top: spot.top, height, maxWidth: 230, padding: 3, borderRadius: 9, backgroundColor: plate, boxShadow: `0 0 0 ${pinned ? 2.5 : 1.5}px ${ring}` }}
      >
        <View style={{ flex: 1, borderWidth: 2, borderColor: ink, borderRadius: 6, paddingHorizontal: 9, justifyContent: 'center' }}>
          <Text
            numberOfLines={1} allowFontScaling={false}
            style={[font('sign'), { color: ink, fontSize: size, lineHeight: size * 1.25, marginTop: size * OVERPASS_SHIFT * 2, includeFontPadding: false }, isWeb ? ({ whiteSpace: 'nowrap' } as object) : null]}
          >
            {sign.text}
          </Text>
        </View>
      </View>
    </View>
  );
}

// Around the places when fitting: the sign above, the credits below.
export const SIGN_ROOM = { top: POLE + 50, right: 44, bottom: 54, left: 44 };
