import { View } from 'react-native';
import { useT } from '@/i18n';
import { Icon } from './Icon';
import { Text } from './Text';
import { useTheme } from './theme';
import { space } from './tokens';

export interface TimelineStep { title: string; when?: string; detail?: string; state: 'done' | 'now' | 'next' }

/** Road markings: a solid line behind you, a dashed line ahead. */
export function Timeline({ steps, label }: { steps: readonly TimelineStep[]; label: string }) {
  const { c } = useTheme();
  const t = useT('common');
  return (
    <View role="list" aria-label={label}>
      {steps.map((step, i) => {
        const last = i === steps.length - 1;
        const now = step.state === 'now';
        const done = step.state === 'done';
        return (
          <View role="listitem" key={i} style={{ flexDirection: 'row', gap: space.lg }}>
            <View aria-hidden style={{ width: 32, alignItems: 'center' }}>
              <View style={{
                width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
                backgroundColor: done ? c.goText : c.panel, borderWidth: done ? 0 : now ? 5 : 2.5, borderColor: now ? c.goText : c.line,
              }}
              >
                {done ? <Icon name="check" color="panel" size={20} stroke={3.6} /> : now ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.goText }} /> : null}
              </View>
              {last ? null : (
                <View style={{ flex: 1, marginVertical: 5, borderLeftWidth: 4, borderStyle: done ? 'solid' : 'dashed', borderColor: done ? c.goText : c.line, minHeight: 26 }} />
              )}
            </View>
            <View style={{ flex: 1, paddingTop: 1, paddingBottom: last ? 0 : space.xl }}>
              <Text variant={step.state === 'next' ? 'body' : 'bodyBold'}>
                <Text style={HIDDEN} variant="body">{`${t(`step.${step.state}`)}: `}</Text>
                {step.title}
              </Text>
              {step.when ? <Text variant="small" tone="soft">{step.when}</Text> : null}
              {step.detail ? <Text variant="small" style={{ marginTop: space.xs }}>{step.detail}</Text> : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const HIDDEN = { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 } as const;
