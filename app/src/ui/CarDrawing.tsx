import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { contrast } from './contrast';
import { useTheme } from './theme';

const SEDAN = {
  body: 'M14 92C12 78 18 69 36 65L80 57C100 37 121 26 152 25H190C217 26 238 39 258 57L292 64C307 68 312 77 311 92L310 99C309 103 306 105 302 105H18C15 105 14 102 14 98Z',
  glass: ['M98 57C112 43 128 35 151 34H164V57Z', 'M175 34H190C210 35 225 44 240 57H175Z'],
  seam: 'M169.5 59V98M92 100C88 84 84 72 86 60',
  handles: ['M146 70h13', 'M218 70h13'],
};
const VAN = {
  body: 'M12 96V46C12 31 20 23 35 22H196C214 22 228 31 243 53L291 64C307 68 312 77 311 92L310 99C309 103 306 105 302 105H20C15 105 12 101 12 96Z',
  glass: ['M27 54V44C27 37 31 33 38 33H88V54Z', 'M98 33H164V54H98Z', 'M175 33H194C207 33 217 40 227 54H175Z'],
  seam: 'M169.5 56V98M93 56V98',
  handles: ['M146 68h13', 'M182 68h13'],
};

/** Side view in the car's own colour, so people can match it at the kerb. The words beside it say the same. */
export function CarDrawing({ color, van = false, width = 220 }: { color: string; van?: boolean; width?: number }) {
  const { c } = useTheme();
  const shape = van ? VAN : SEDAN;
  // Seams and handles must show on both a black and a white car.
  const detail = contrast(color, '#12211D') > 3 ? '#12211D' : '#FFFFFF';
  return (
    <Svg width={width} height={width * 0.41} viewBox="0 0 324 133" aria-hidden>
      <Path d="M4 129.500H320" stroke={c.line} strokeWidth={3} strokeLinecap="round" />
      <Path d={shape.body} fill={color} stroke={c.ink} strokeWidth={4.5} strokeLinejoin="round" />
      {shape.glass.map((d) => <Path key={d} d={d} fill="#DCE7E3" stroke={detail} strokeWidth={3} strokeLinejoin="round" />)}
      <Path d={shape.seam} fill="none" stroke={detail} strokeWidth={2.5} strokeLinecap="round" opacity={0.7} />
      {shape.handles.map((d) => <Path key={d} d={d} stroke={detail} strokeWidth={4} strokeLinecap="round" />)}
      <Path d="M297 73c5 1 8 5 9 11h-9z" fill="#FFFFFF" stroke={c.ink} strokeWidth={2.5} strokeLinejoin="round" />
      <Rect x={14} y={74} width={8} height={13} rx={2} fill="#A3201A" stroke={c.ink} strokeWidth={2.5} />
      {[76, 250].map((x) => (
        <Path key={x} d={`M${x - 28} 106a28 28 0 0 1 56 0z`} fill={c.ink} />
      ))}
      {[76, 250].map((x) => (
        <Circle key={x} cx={x} cy={106} r={21} fill="#24312D" stroke={c.panel} strokeWidth={3} />
      ))}
      {[76, 250].map((x) => (
        <Circle key={x} cx={x} cy={106} r={9} fill="#C3CCC8" />
      ))}
    </Svg>
  );
}
