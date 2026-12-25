import { View } from 'react-native';
import { useT } from '@/i18n';
import { PAID_AFTER_DAYS } from '@/features/payout';
import { useMoney, useServices } from '@/state';
import { Notice, Screen, Section, Text, space, useTheme } from '@/ui';
import { NewKey } from './NewKey';
import { Steps } from './Steps';

/** The one page that may say blockchain. Every claim here is about the design, and says what is not finished. */
export default function MoneyHeld() {
  const t = useT('account');
  const { c } = useTheme();
  const { practice } = useServices();
  const { accountNumber: number } = useMoney();
  return (
    <Screen back={{ to: '/me' }} title={t('money.title')}>
      <Notice title={t('money.nowTitle')}>{t('money.now')}</Notice>
      <NewKey />
      {number ? (
        <Section title={t('money.number')}>
          <Text selectable aria-label={number}>{number.match(/.{1,4}/g)!.join(' ')}</Text>
          <Text>{t('money.numberWhat')}</Text>
          {practice ? (
            <>
              <Text variant="bodyBold">{t('money.key')}</Text>
              <Text>{t('money.keyReal')}</Text>
            </>
          ) : null}
        </Section>
      ) : null}
      <Section title={t('money.planTitle')} gap={space.lg}>
        <Steps
          steps={[
            { title: t('money.plan1'), detail: t('money.plan1Detail') },
            { title: t('money.plan2'), detail: t('money.plan2Detail', { count: PAID_AFTER_DAYS }) },
            { title: t('money.plan3'), detail: t('money.plan3Detail') },
          ]}
        />
      </Section>
      <Section title={t('money.companyTitle')}>
        <Text>{t('money.company1')}</Text>
        <Text variant="bodyBold">{t('money.company2')}</Text>
        <Text>{t('money.company3')}</Text>
      </Section>
      <Section title={t('money.oursTitle')}><Text>{t('money.ours')}</Text></Section>
      <Section title={t('money.publicTitle')}><Text>{t('money.public')}</Text></Section>
      <Section title={t('money.todoTitle')}>
        <Text>{t('money.todoLead')}</Text>
        <View role="list" style={{ gap: space.md }}>
          {([1, 2, 3, 4, 5, 6, 7] as const).map((n) => (
            <View key={n} role="listitem" style={{ flexDirection: 'row', gap: space.md }}>
              <View aria-hidden style={{ width: 24, height: 24, marginTop: 3, borderRadius: 5, borderWidth: 2.5, borderColor: c.line }} />
              <Text style={{ flex: 1 }}>{t(`money.todo${n}`)}</Text>
            </View>
          ))}
        </View>
      </Section>
    </Screen>
  );
}
