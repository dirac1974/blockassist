import Svg, { Circle, ClipPath, Defs, Ellipse, G, Path, Rect } from 'react-native-svg';
import { useTheme } from './theme';

const SKIN = ['#F3CFB3', '#E0AC83', '#C68A5E', '#9A633F', '#6E432B'];
const HAIR = ['#2A1D18', '#5A3A24', '#A3A8A6', '#E7E6E1', '#8A4B24', '#15110F'];
const SHIRT = ['#48626B', '#7A4B5C', '#5B5F8A', '#7C6A4A', '#3F6F63'];

/** Hair behind the head, then in front of it. */
const STYLES: { back?: string; front: string }[] = [
  { front: 'M27 46C24 26 36 17 50 17s26 9 23 29c-3-9-7-13-13-14-9 3-20 3-27 1-3 3-5 7-6 13z' }, // short
  { back: 'M25 78C17 50 24 15 50 15s33 35 25 63c-6 3-44 3-50 0z', front: 'M28 48C26 30 36 20 51 20c13 0 23 9 21 28-3-9-10-15-18-17-8 7-18 9-26 17z' }, // long
  { back: 'M50 13a10 10 0 1 0 .1 0z', front: 'M27 47C24 28 35 20 50 20s26 8 23 27c-4-10-12-15-23-15s-19 5-23 15z' }, // bun
  { front: 'M26 47c-6-6-5-14 1-17-1-8 6-13 13-11 4-6 15-6 19-1 8-2 14 4 13 11 6 4 7 12 1 18-1-6-4-11-8-13-10 3-21 3-31 0-4 2-7 7-8 13z' }, // curls
  { front: 'M29.5 37c-5 4-6 13-2.5 20 3 0 4-3 3.5-7-.500-4 0-8 1.5-11zM70.5 37c5 4 6 13 2.5 20-3 0-4-3-3.5-7 .500-4 0-8-1.5-11z' }, // bald, sides
];

const pick = <T,>(list: readonly T[], n: number): T => list[n % list.length]!;

/**
 * An invented face, always the same for the same id. Never a real photo in practice mode.
 * To choose one, write "hair:skin:color", e.g. "long:2:0" (short, long, bun, curls, bald; skin 0 to 4; hair color 0 to 5).
 */
export function Avatar({ id, size = 72 }: { id: string; size?: number }) {
  const { dark } = useTheme();
  let h = 2166136261;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  const chosen = /^(short|long|bun|curls|bald):(\d):(\d)$/.exec(id);
  const skin = pick(SKIN, chosen ? Number(chosen[2]) : h >>> 3);
  const hair = pick(HAIR, chosen ? Number(chosen[3]) : h >>> 7);
  const style = pick(STYLES, chosen ? ['short', 'long', 'bun', 'curls', 'bald'].indexOf(chosen[1]!) : h >>> 11);
  const glasses = (h >>> 15) % 5 < 2;
  const line = '#12211D';
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" aria-hidden>
      <Defs><ClipPath id="avatar-plate"><Rect width={100} height={100} rx={16} /></ClipPath></Defs>
      <G clipPath="url(#avatar-plate)">
        <Rect width={100} height={100} fill={dark ? '#33504A' : '#C9DCD4'} />
        {style.back ? <Path d={style.back} fill={hair} /> : null}
        <Path d="M12 104c0-19 14-27 38-27s38 8 38 27z" fill={pick(SHIRT, h >>> 18)} />
        <Path d="M41 62h18v14c0 5-4 9-9 9s-9-4-9-9z" fill={skin} />
        <Path d="M41 70c5 4 13 4 18 0v4c-5 4-13 4-18 0z" fill={line} opacity={0.18} />
        <Ellipse cx={50} cy={47} rx={22} ry={25} fill={skin} />
        <Path d={style.front} fill={hair} />
        <Circle cx={41.5} cy={48} r={2.6} fill={line} />
        <Circle cx={58.5} cy={48} r={2.6} fill={line} />
        <Path d="M42 58.500c4 5 12 5 16 0" fill="none" stroke={line} strokeWidth={2.8} strokeLinecap="round" />
        {glasses ? <Path d="M33.5 48a8 8 0 1 0 16 0 8 8 0 1 0-16 0M50.5 48a8 8 0 1 0 16 0 8 8 0 1 0-16 0" fill="none" stroke={line} strokeWidth={2.4} /> : null}
      </G>
    </Svg>
  );
}
