import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useT } from '@/i18n';
import { Avatar, Text, radius, space, useTheme } from '@/ui';

/** Anything that exists only because this is practice. It wears the same dark plate as the practice ribbon. */
export function PracticeBox({ label, children }: { label?: string; children: ReactNode }) {
  const { c } = useTheme();
  const t = useT('driver');
  return (
    <View style={{ borderRadius: radius.control, borderWidth: 2, borderColor: c.line, overflow: 'hidden' }}>
      <View style={{ backgroundColor: c.ribbon, paddingHorizontal: space.lg, paddingVertical: space.xs }}>
        <Text variant="small" style={{ color: c.onRibbon }}>{label ?? t('practice.label')}</Text>
      </View>
      <View style={{ paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm }}>{children}</View>
    </View>
  );
}

/** The simulated rider reads the number out. A real rider would say it aloud. */
export function RiderSpeech({ name, photo, digits }: { name: string; photo: string; digits: string | null }) {
  const { c, textScale } = useTheme();
  const t = useT('driver');
  const spoken = digits && t('practice.numberSpoken', { name, digits: [...digits].join(', ') });
  return (
    <PracticeBox label={t('practice.says', { name })}>
      <View role="status" aria-live="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        {textScale < 1.5 ? <Avatar id={photo} size={54} /> : null}
        <View style={{ flex: 1, minHeight: 54, justifyContent: 'center' }}>
          {spoken ? (
            <View role="img" aria-label={spoken} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md }}>
              <View style={{ position: 'absolute', left: -6, top: 19, width: 16, height: 16, backgroundColor: c.tint, transform: [{ rotate: '45deg' }] }} />
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, backgroundColor: c.tint, borderRadius: radius.control, paddingHorizontal: space.md, minHeight: 54, flexGrow: 1, maxWidth: '100%' }}>
                <Text variant="small" aria-hidden>{t('practice.number')}</Text>
                <Text variant="sign" aria-hidden maxScale={1} style={{ letterSpacing: 5, fontSize: 32 }}>{digits}</Text>
              </View>
            </View>
          ) : <Text variant="small" tone="soft">{t('practice.looking', { name })}</Text>}
        </View>
      </View>
    </PracticeBox>
  );
}
