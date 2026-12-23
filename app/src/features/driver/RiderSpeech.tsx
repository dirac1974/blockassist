import { View } from 'react-native';
import { useT } from '@/i18n';
import { Avatar, PracticeBox, Text, radius, space, useTheme } from '@/ui';

const LINE = 44;

/** The simulated rider reads the number out. A real rider would say it aloud. */
export function RiderSpeech({ name, photo, digits }: { name: string; photo: string; digits: string | null }) {
  const { c, narrow, textScale } = useTheme();
  const t = useT('driver');
  const spoken = digits && t('practice.numberSpoken', { name, digits: [...digits].join(', ') });
  return (
    <PracticeBox>
      <View role="status" aria-live="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
        {narrow || textScale >= 1.5 ? null : <Avatar id={photo} size={LINE} />}
        <View style={{ flex: 1, minHeight: LINE, justifyContent: 'center' }}>
          {spoken ? (
            <View role="img" aria-label={spoken} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.md, minHeight: LINE, paddingHorizontal: space.md, borderRadius: radius.control, backgroundColor: c.tint }}>
              <Text variant="small" aria-hidden>{t('practice.says', { name })}</Text>
              <Text variant="sign" aria-hidden maxScale={1} style={{ letterSpacing: 5, fontSize: 32, lineHeight: LINE }}>{digits}</Text>
            </View>
          ) : <Text variant="small" tone="soft">{t('practice.looking', { name })}</Text>}
        </View>
      </View>
    </PracticeBox>
  );
}
