import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, ScrollView, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useT, type Lang } from '@/i18n';
import { Icon, PracticeRibbon, Text, space, useTheme, useTitleFocus } from '@/ui';
import { CarDrawing } from '@/ui/CarDrawing';
import { SignMark } from '@/ui/Opening';
import { isWeb } from '@/ui/theme';

const ROAD = 84;
const POST = 14;

/** The first thing anybody sees: a street corner. The two street signs are the two languages. */
export function StreetCorner({ onChoose }: { onChoose: (lang: Lang) => void }) {
  const { c, wide, textScale, topInset } = useTheme();
  const insets = useSafeAreaInsets();
  const t = useT('account');
  const app = useT('common');
  const side = wide ? 64 : space.page;
  const title = useTitleFocus();
  return (
    <View role="main" style={{ flex: 1, backgroundColor: c.land, paddingTop: topInset }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ flexGrow: 1 }}>
        <PracticeRibbon inset={insets.top} place="page" />
        <View style={{ flexGrow: 1, flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'stretch', paddingBottom: ROAD + 26 + insets.bottom }}>
          <View style={{ gap: space.md, paddingHorizontal: side, paddingTop: space.lg, paddingBottom: space.xl, flexBasis: wide ? '50%' : 'auto', maxWidth: wide ? 680 : undefined }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingBottom: space.xs }}>
              <SignMark width={44} />
              <Text variant="place">{app('app.name')}</Text>
            </View>
            <Text ref={title} tabIndex={isWeb ? -1 : undefined} variant={wide ? 'hero' : 'sign'} heading={1}>{t('welcome.headline')}</Text>
            <Text variant="lead">{t('welcome.lead')}</Text>
          </View>
          <View style={{ flexGrow: 1, alignSelf: 'stretch', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: space.page }}>
            <View role="group" aria-label={t('welcome.choose')} style={{ width: '100%', maxWidth: wide ? 460 : 400, gap: space.lg, paddingTop: 26, paddingBottom: textScale >= 1.5 ? 40 : 74 }}>
              <View aria-hidden style={{ position: 'absolute', top: 0, bottom: 0, left: '50%', width: POST, marginLeft: -POST / 2, borderTopLeftRadius: 5, borderTopRightRadius: 5, backgroundColor: c.metal, borderWidth: 1.5, borderBottomWidth: 0, borderColor: c.metalDark }} />
              <Blade lang="en" name="English" detail={t('welcome.english')} onPress={() => onChoose('en')} lean="left" />
              <Blade lang="es" name="Español" detail={t('welcome.spanish')} onPress={() => onChoose('es')} lean="right" />
            </View>
          </View>
        </View>
        <Street bottom={insets.bottom} />
      </ScrollView>
    </View>
  );
}

function Blade({ lang, name, detail, onPress, lean }: { lang: Lang; name: string; detail: string; onPress: () => void; lean: 'left' | 'right' }) {
  const { c, textScale } = useTheme();
  const [hover, setHover] = useState(false);
  return (
    <View style={{ marginLeft: lean === 'right' ? 22 : 0, marginRight: lean === 'left' ? 22 : 0 }}>
      <View aria-hidden style={{ position: 'absolute', top: -6, bottom: -6, left: '50%', width: 34, marginLeft: lean === 'left' ? -6 : -28, borderRadius: 4, backgroundColor: c.metalDark }} />
      <Pressable
        role="button"
        testID={`language-${lang}`}
        {...{ lang }}
        onPress={onPress}
        onHoverIn={() => setHover(true)}
        onHoverOut={() => setHover(false)}
        style={({ pressed }) => ({ borderRadius: 14, padding: 6, backgroundColor: pressed || hover ? c.goPressed : c.sign })}
      >
        <View style={{ minHeight: 88, borderRadius: 9, borderWidth: 3, borderColor: c.onSign, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm, paddingHorizontal: space.lg }}>
          <View style={{ flex: 1 }}>
            <Text variant="sign" tone="onGo" maxScale={1.35}>{name}</Text>
            <Text variant="small" tone="onGo">{detail}</Text>
          </View>
          {textScale < 1.5 ? <Icon name="next" color="you" size={40} stroke={3.4} /> : null}
        </View>
      </Pressable>
    </View>
  );
}

const FAR = 'M0 250V120L70 96L128 112L210 58L262 84L330 40L402 92L470 70L548 104L622 62L700 26L760 66L826 48L900 100L978 74L1050 110L1128 82L1200 104V250Z';
const NEAR = 'M0 250V150L96 132L180 152L276 116L360 146L452 128L560 158L668 124L742 146L838 118L930 150L1034 130L1120 154L1200 140V250Z';

/** The desert ridge, the road, and one car that drives up once and stops. */
function Street({ bottom }: { bottom: number }) {
  const { c, dark, reducedMotion, wide } = useTheme();
  const car = wide ? 230 : 164;
  const drive = useRef(new Animated.Value(reducedMotion ? 1 : 0)).current;
  useEffect(() => {
    if (reducedMotion) { drive.setValue(1); return; }
    const animation = Animated.timing(drive, { toValue: 1, duration: 1500, delay: 250, easing: Easing.out(Easing.cubic), useNativeDriver: false });
    animation.start();
    return () => animation.stop();
  }, [drive, reducedMotion]);
  return (
    <View aria-hidden style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 250 + bottom, zIndex: -1, pointerEvents: 'none' }}>
      <Svg width="100%" height={250} viewBox="0 0 1200 250" preserveAspectRatio="xMidYMax slice">
        <Path d={FAR} fill={c.roadEdge} />
        <Path d={NEAR} fill={c.go} opacity={dark ? 0.45 : 0.3} />
        <Rect y={250 - ROAD - 26} width={1200} height={ROAD + 26} fill={c.metal} />
        <Rect y={250 - ROAD - 12} width={1200} height={ROAD} fill={c.ribbon} />
        <Path d={`M0 ${250 - ROAD / 2 - 10}H1200`} stroke={c.you} strokeWidth={5} strokeDasharray="44 30" />
      </Svg>
      <View style={{ height: bottom, backgroundColor: c.metal }} />
      <Animated.View style={{ position: 'absolute', left: wide ? 64 : 14, bottom: bottom + 34, transform: [{ translateX: drive.interpolate({ inputRange: [0, 1], outputRange: [-car - 80, 0] }) }] }}>
        <CarDrawing color="#F4F5F2" width={car} />
      </Animated.View>
    </View>
  );
}
