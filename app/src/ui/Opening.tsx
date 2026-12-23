import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { light } from './tokens';

/** Shown on web while the type loads. Same picture as the phone's splash screen, and no words to jump. */
export function Opening() {
  return (
    <View role="status" aria-label="BlockAssist" style={{ flex: 1, backgroundColor: light.go, alignItems: 'center', justifyContent: 'center' }}>
      <SignMark width={150} />
    </View>
  );
}

/** The app mark: a blank street sign on its post. Keep in step with scripts/make-icons.mjs. */
export function SignMark({ width }: { width: number }) {
  return (
    <Svg width={width} height={width} viewBox="0 0 100 100" aria-hidden>
      <Rect x={45} y={4} width={10} height={94} rx={2.5} fill={light.metal} />
      <Rect x={2} y={14} width={96} height={58} rx={10} fill={light.onGo} />
      <Rect x={6.5} y={18.5} width={87} height={49} rx={6.5} fill={light.go} />
      <Path d="M26 43H72M60 31L72 43L60 55" fill="none" stroke={light.you} strokeWidth={9.5} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={50} cy={26} r={2.8} fill={light.metal} />
      <Circle cx={50} cy={60} r={2.8} fill={light.metal} />
    </Svg>
  );
}
