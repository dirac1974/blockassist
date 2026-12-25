import { encodeQR } from 'qr';
import { useMemo } from 'react';
import Svg, { Path, Rect } from 'react-native-svg';
import { size, space, useTheme } from '@/ui';

const ROOM = 4; // empty squares around the code, or cameras do not find it

/** A link that a camera can read. Always black on white: many cameras cannot read the reverse. */
export function SquareCode({ text, label }: { text: string; label: string }) {
  const { width, wide } = useTheme();
  const rows = useMemo(() => encodeQR(text, 'raw', { ecc: 'medium', border: ROOM }), [text]);
  const side = rows.length;
  const dark = rows.flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : []))).join('');
  // Whole pixels for each square, so that no light lines run through the dark parts.
  const px = side * Math.max(1, Math.floor(Math.min(296, (wide ? size.dock : width) - space.page * 2) / side));
  return (
    <Svg role="img" aria-label={label} width={px} height={px} viewBox={`0 0 ${side} ${side}`} style={{ alignSelf: 'center' }}>
      <Rect width={side} height={side} rx={1.5} fill="#fff" />
      <Path d={dark} fill="#000" />
    </Svg>
  );
}
