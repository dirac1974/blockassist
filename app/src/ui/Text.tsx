import type { Ref } from 'react';
import { Text as NativeText, type HostInstance, type TextProps as NativeTextProps, type TextStyle } from 'react-native';
import { useTheme } from './theme';
import { isSignFamily, size, space, type, type Colors, type TypeName } from './tokens';

export type Tone = 'ink' | 'soft' | 'go' | 'danger' | 'onGo' | 'onYou' | 'onDanger';
const TONE: Record<Tone, keyof Colors> = { ink: 'ink', soft: 'soft', go: 'goText', danger: 'dangerText', onGo: 'onGo', onYou: 'onYou', onDanger: 'onDanger' };

export interface TextProps extends Omit<NativeTextProps, 'ref'> {
  variant?: TypeName;
  tone?: Tone;
  align?: TextStyle['textAlign'];
  /** Heading level for screen readers. Screen already renders the level 1 title. */
  heading?: 1 | 2 | 3;
  /** Upper limit on the reader's text-size setting. Only for words that are already very large. */
  maxScale?: number;
  tabIndex?: 0 | -1; // web: lets code move focus to a heading
  ref?: Ref<HostInstance>;
}

/** Large words grow with the reader's setting only until the longest one fills a line, so none is broken in two. */
function longestWordScale(text: string, fontSize: number, room: number): number {
  const longest = Math.max(...text.split(/[\s-]+/).map((word) => word.length));
  const besideIcon = fontSize < 30 ? 60 : 0;
  return Math.max(1.2, (room - space.page * 2 - besideIcon) / (longest * 0.62 * fontSize));
}

/** All words in the app. `title`, `place` and the other variants are in tokens.ts. */
export function Text({ variant = 'body', tone = 'ink', align, heading, maxScale = Infinity, style, ...rest }: TextProps) {
  const { c, font, webScale, textScale, signShift, width, wide } = useTheme();
  const step = type[variant];
  const limit = textScale > 1.2 && step.size >= 24 && typeof rest.children === 'string'
    ? Math.min(maxScale, longestWordScale(rest.children, step.size, wide ? size.dock : width)) : maxScale;
  const k = Math.min(webScale, limit);
  const shift = isSignFamily(step.family) ? Math.round(step.size * k * signShift) : 0;
  return (
    <NativeText
      {...(heading ? { role: 'heading' as const, 'aria-level': heading } : null)}
      maxFontSizeMultiplier={Number.isFinite(limit) ? limit : undefined}
      style={[
        font(step.family),
        {
          fontSize: step.size * k,
          lineHeight: step.line * k,
          letterSpacing: 'track' in step ? step.track * k : undefined,
          color: c[TONE[tone]],
          textAlign: align,
          includeFontPadding: false,
          marginTop: shift,
          marginBottom: -shift,
        },
        style,
      ]}
      {...rest}
    />
  );
}
