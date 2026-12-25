import { useId, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Defs, Path, Pattern, Rect } from 'react-native-svg';
import { useT } from '@/i18n';
import { Button } from './Button';
import { Text } from './Text';
import { useTheme } from './theme';
import { radius, space } from './tokens';

export interface PracticeBoxProps {
  children?: ReactNode; // a sentence, or whatever else exists only in practice
  /** Adds the button "Skip ahead": to the next thing that happens on this ride. */
  onSkip?: () => void;
}

/** Everything that exists only in practice, fenced off like road work. The same box everywhere; with real rides it shows nothing. */
export function PracticeBox({ children, onSkip }: PracticeBoxProps) {
  const { c, practice, short } = useTheme();
  const t = useT('common');
  if (!practice) return null;
  return (
    <View role="group" aria-label={t('practice.only')} style={{ borderWidth: 2, borderColor: c.ribbon, borderRadius: radius.control, overflow: 'hidden', backgroundColor: c.panel }}>
      <Barrier />
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: short ? space.md : space.lg, gap: short ? space.sm : space.md }}>
        <Text aria-hidden variant="smallBold">{t('practice.only')}</Text>
        {typeof children === 'string' ? <Text variant="small">{children}</Text> : children}
        {onSkip ? <Button kind="secondary" icon="skip" label={t('practice.ahead')} onPress={onSkip} /> : null}
      </View>
    </View>
  );
}

function Barrier() {
  const { c } = useTheme();
  const id = useId();
  return (
    <Svg width="100%" height={12} aria-hidden>
      <Defs>
        <Pattern id={id} width={27} height={12} patternUnits="userSpaceOnUse">
          <Rect width={27} height={12} fill={c.onRibbon} />
          <Path d="M0 12L9 0H22.500L13.500 12Z" fill={c.ribbon} />
        </Pattern>
      </Defs>
      <Rect width="100%" height={12} fill={`url(#${id})`} />
    </Svg>
  );
}
