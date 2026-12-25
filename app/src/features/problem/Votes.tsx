import { View } from 'react-native';
import { formatUsd, refundFor, type VoteChoice } from '@blockassist/core';
import { useT } from '@/i18n';
import { Section, Text, radius, space, useTheme } from '@/ui';

/** How the neighbors answered, least to most, with the middle one lifted out. Shown only after voting has ended. */
export function Votes({ votes, fareCents }: { votes: readonly VoteChoice[]; fareCents: number }) {
  const { c, textScale, width } = useTheme();
  const t = useT('problem');
  const answers = votes.filter((v) => v !== 'cannot_tell').sort((a, b) => a - b).map((bps) => formatUsd(refundFor(fareCents, bps)));
  const cannot = votes.length - answers.length;
  if (answers.length === 0) return null;
  const upper = Math.floor(answers.length / 2);
  const middle = answers.length % 2 === 1 ? [upper] : [upper - 1, upper];
  // Five plates of up to six characters fit side by side on a phone; anything bigger goes in a column.
  const inRow = textScale < 1.2 && width >= 380 && answers.every((a) => a.length <= 6);
  const spoken = t('votes.list', { list: answers.join(', '), middle: middle.map((i) => answers[i]).join(', ') });

  return (
    <Section title={t('votes.title')}>
      <Text>{t('votes.count', { count: answers.length })}</Text>
      <View role="img" aria-label={spoken} style={inRow ? { flexDirection: 'row', alignItems: 'flex-end', gap: 6 } : { gap: space.sm }}>
        {answers.map((amount, i) => {
          const counts = middle.includes(i);
          const word = counts ? <Text variant="smallBold" align={inRow ? 'center' : 'left'}>{t('votes.middle')}</Text> : null;
          return (
            <View key={i} style={inRow ? { flex: 1, gap: space.xs } : { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md }}>
              {inRow && i === middle[0] ? <View style={{ marginHorizontal: middle.length === 1 ? -30 : 0, width: middle.length === 1 ? undefined : '220%' }}>{word}</View> : null}
              <View
                style={{
                  minHeight: counts ? 64 : 48, paddingHorizontal: inRow ? 2 : space.lg, alignItems: 'center', justifyContent: 'center', borderRadius: radius.plate,
                  backgroundColor: counts ? c.sign : c.panel, borderWidth: 2, borderColor: counts ? c.goEdge : c.line,
                }}
              >
                <Text variant="amountSmall" tone={counts ? 'onGo' : 'ink'} style={inRow ? { fontSize: 18, letterSpacing: -0.2 } : undefined}>{amount}</Text>
              </View>
              {inRow ? null : word}
            </View>
          );
        })}
      </View>
      <Text variant="small">{t('votes.why')}</Text>
      {new Set(middle.map((i) => answers[i])).size === 2 ? <Text variant="small">{t('votes.whyTwo')}</Text> : null}
      {cannot > 0 ? <Text variant="small" tone="soft">{t('votes.cannot', { count: cannot })}</Text> : null}
    </Section>
  );
}
