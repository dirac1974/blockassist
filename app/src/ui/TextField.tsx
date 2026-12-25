import { useId, useState } from 'react';
import { TextInput, View, type TextInputProps } from 'react-native';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { isWeb, useTheme } from './theme';
import { radius, size, space } from './tokens';

export interface TextFieldProps extends Omit<TextInputProps, 'style' | 'placeholder' | 'accessibilityLabel'> {
  label: string; // always visible. There is no placeholder: grey words in a box look already filled in
  hint?: string;
  error?: string | null; // what to do, not only what is wrong
  icon?: IconName;
}

export function TextField({ label, hint, error, icon, multiline, onFocus, onBlur, ...input }: TextFieldProps) {
  const { c, font, webScale } = useTheme();
  const id = useId();
  const [focused, setFocused] = useState(false);
  const notes = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean).join(' ');
  const web = isWeb ? { 'aria-describedby': notes || undefined, 'aria-invalid': Boolean(error) } : { accessibilityHint: [hint, error].filter(Boolean).join('. ') };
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
          {...web}
          {...{ dataSet: { focus: 'none' } }}
          multiline={multiline}
          aria-label={label}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          selectionColor={c.goText}
          style={[
            font('text'),
            { flex: 1, minWidth: 0, color: c.ink, fontSize: 22 * webScale, paddingVertical: space.lg, minHeight: multiline ? 132 : size.main - 4 },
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
