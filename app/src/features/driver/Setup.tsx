import { View } from 'react-native';
import { useT } from '@/i18n';
import { useMe, useMyCar, useServices } from '@/state';
import { CarDrawing, Icon, Notice, Screen, Section, Text, space, useTheme, type IconName } from '@/ui';
import { SignInFirst } from '@/features/account/SignInFirst';

const NEEDED = [
  { icon: 'community', title: 'setup.company', body: 'setup.companyBody' },
  { icon: 'user', title: 'setup.age', body: null },
  { icon: 'list', title: 'setup.records', body: 'setup.recordsBody' },
  { icon: 'car', title: 'setup.car', body: 'setup.carBody' },
  { icon: 'receipt', title: 'setup.insurance', body: 'setup.insuranceBody' },
] as const satisfies { icon: IconName; title: string; body: string | null }[];

export default function Setup() {
  const t = useT('driver');
  const me = useMe();
  const car = useMyCar();
  const { practice } = useServices();
  const { textScale } = useTheme();
  if (!me?.onboarded) return <SignInFirst />;
  return (
    <Screen back={{ to: '/drive' }} title={t('setup.title')}>
      {car && me.car ? (
        <View style={{ gap: space.md }}>
          <CarDrawing color={car.colorHex} width={220} />
          <Text variant="place">{me.car.summary}</Text>
          {practice ? <Text>{`${t('setup.practiceCar')} ${t('setup.noRamp')}`}</Text> : null}
        </View>
      ) : null}
      <Section title={t('setup.needsTitle')} gap={space.lg}>
        {practice ? <Notice kind="warn" title={t('setup.none')}>{t('setup.noneBody')}</Notice> : null}
        <View role="list" style={{ gap: space.xl }}>
          {NEEDED.map(({ icon, title, body }) => (
            <View key={title} role="listitem" style={{ flexDirection: textScale >= 1.5 ? 'column' : 'row', gap: space.lg }}>
              <Icon name={icon} color="goText" />
              <View style={{ flexShrink: 1, flexGrow: 1 }}>
                <Text variant="bodyBold">{t(title)}</Text>
                {body ? <Text variant="small">{t(body)}</Text> : null}
              </View>
            </View>
          ))}
        </View>
        <Text variant="small" tone="soft">{t('setup.source')}</Text>
      </Section>
    </Screen>
  );
}
