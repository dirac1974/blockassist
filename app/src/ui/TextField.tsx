import { useId, useState, type Ref } from 'react';
import { TextInput, View, type HostInstance, type TextInputProps } from 'react-native';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { isWeb, useTheme } from './theme';
import { radius, size, space } from './tokens';

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'placeholder' | 'accessibilityLabel'> {
  label: string; // always visible. There is no placeholder: grey words in a box look already filled in
  hint?: string;
  error?: string | null; // what to do, not only what is wrong
  icon?: IconName;
  /** For a number to be read digit by digit: sign type, as large as this many characters allow. */
  digits?: number;
  inputRef?: Ref<HostInstance>;
}

export function TextField({ label, hint, error, icon, digits, inputRef, multiline, onFocus, onBlur, ...input }: TextFieldProps) {
  const { c, font, webScale, width, wide } = useTheme();
  const id = useId();
  const [focused, setFocused] = useState(false);
  const notes = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ');
  const web = isWeb ? { 'aria-describedby': notes || undefined, 'aria-invalid': Boolean(error) } : { accessibilityHint: [hint, error].filter(Boolean).join('. ') };
  const room = (wide ? size.dock : width) - (space.page + space.lg + 2) * 2;
  const fontSize = digits ? Math.min(40 * webScale, 48, room / (digits * 0.62)) : 22 * webScale;
  return (
    <View style={{ gap: space.sm }}>
      <Text variant="bodyBold" id={`${id}-label`} nativeID={`${id}-label`}>{label}</Text>
      {hint ? <Text variant="small" tone="soft" id={`${id}-hint`}>{hint}</Text> : null}
      <View
        style={{
          flexDirection: 'row', alignItems: multiline ? 'flex-start' : 'center', gap: space.md,
          minHeight: size.main, paddingHorizontal: space.lg, borderRadius: radius.control, backgroundColor: c.panel,
          // The ring goes round the whole field, so the input inside draws none.
          outlineStyle: 'solid', outlineWidth: focused ? 4 : 0, outlineOffset: 3, outlineColor: c.focus,
          borderWidth: 2, borderColor: error ? c.dangerEdge : focused ? c.goEdge : c.line,
        }}
      >
        {icon ? <Icon name={icon} color="soft" /> : null}
        <TextInput
          {...input}
          ref={inputRef as never}
          maxFontSizeMultiplier={digits ? 1.2 : undefined}
          {...web}
          {...{ dataSet: { focus: 'none' } }}
          multiline={multiline}
          aria-label={label}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          selectionColor={c.goText}
          style={[
            font(digits ? 'signBold' : 'text'),
            { flex: 1, minWidth: 0, color: c.ink, fontSize, paddingVertical: space.lg, minHeight: multiline ? 132 : size.main - 4 },
            multiline ? { lineHeight: 30 * webScale, textAlignVertical: 'top' } : null,
          ]}
        />
      </View>
      {error ? (
        <View id={`${id}-error`} role="alert" style={{ flexDirection: 'row', gap: space.sm }}>
          <Text variant="smallBold" tone="danger" style={{ flex: 1 }}>{error}</Text>
        </View>
      ) : null}
    </View>
  );
}
