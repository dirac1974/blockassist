import { useEffect, type ReactNode } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useT } from '@/i18n';
import { announce } from './a11y';
import { Text } from './Text';
import { useTheme } from './theme';
import { radius, space } from './tokens';

export type NoticeKind = 'info' | 'warn' | 'danger';
export interface NoticeProps {
  kind?: NoticeKind;
  title: string;
  children?: ReactNode; // a sentence, or a Button under it
  /** Read out when it appears: the title, and the words below it if they are plain text. For things that just changed. */
  live?: boolean;
}

/** The road-sign shape carries the meaning (square: information, diamond: caution, octagon: stop), so colour is never alone. */
export function Notice({ kind = 'info', title, children, live = false }: NoticeProps) {
  const { c, textScale } = useTheme();
  const t = useT('common');
  const danger = kind === 'danger';
  // Not a live region of its own: browsers do not read one that is born with its words.
  const news = live ? [title, typeof children === 'string' ? children : null].filter(Boolean).join(/[.!?]$/.test(title) ? ' ' : '. ') : null;
  useEffect(() => { if (news) announce(news, { urgent: danger }); }, [news, danger]);
  return (
    <View
      style={{
        flexDirection: textScale >= 1.5 ? 'column' : 'row', gap: space.md, padding: space.lg, borderRadius: radius.control,
        backgroundColor: danger ? c.dangerTint : c.panel, borderWidth: 2, borderColor: danger ? c.dangerEdge : c.line,
      }}
    >
      <NoticeSign kind={kind} label={t(`notice.${kind}`)} />
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: textScale >= 1.5 ? 'auto' : 0, gap: space.xs, paddingTop: 2 }}>
        <Text variant="bodyBold">{title}</Text>
        {typeof children === 'string' ? <Text variant="small">{children}</Text> : children}
      </View>
    </View>
  );
}

function NoticeSign({ kind, label }: { kind: NoticeKind; label: string }) {
  const { c } = useTheme();
  const plate = { info: 'M6 2h24a4 4 0 0 1 4 4v24a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V6a4 4 0 0 1 4-4z', warn: 'M15.9 1.900a3 3 0 0 1 4.2 0l14 14a3 3 0 0 1 0 4.200l-14 14a3 3 0 0 1-4.2 0l-14-14a3 3 0 0 1 0-4.200z', danger: 'M11.3 1.500h13.400l9.8 9.800v13.400l-9.8 9.800H11.300l-9.8-9.800V11.300z' }[kind];
  const mark = kind === 'info' ? 'M18 16.500v9.500M18 10v.1' : 'M18 9.500v10M18 26v.1';
  return (
    <Svg role="img" aria-label={label} width={36} height={36} viewBox="0 0 36 36">
      <Path d={plate} fill={kind === 'danger' ? c.danger : c.ink} stroke={kind === 'danger' ? c.dangerEdge : c.ink} strokeWidth={kind === 'danger' ? 1.5 : 0} />
      <Path d={mark} stroke={kind === 'danger' ? c.onDanger : c.panel} strokeWidth={4} strokeLinecap="round" />
    </Svg>
  );
}
