import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useT } from '@/i18n';
import { onSpace } from './a11y';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';
import { isWeb, useTheme } from './theme';
import { radius, space } from './tokens';

export interface ToggleRowProps { label: string; detail?: string; icon?: IconName; value: boolean; onChange: (on: boolean) => void; testID?: string }

/** A yes-or-no setting. The whole row is the switch, and it says On or Off in words. */
export function ToggleRow({ label, detail, icon, value, onChange, testID }: ToggleRowProps) {
  const { c, textScale } = useTheme();
  const t = useT('common');
  const [hover, setHover] = useState(false);
  const flip = () => onChange(!value);
  return (
    <Pressable
      role="switch"
      aria-checked={value}
      aria-label={isWeb ? undefined : detail ? `${label}. ${detail}` : label}
      testID={testID}
      onPress={flip}
      onKeyDown={onSpace(flip)}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={({ pressed }) => ({
        minHeight: 72, flexDirection: 'row', flexWrap: textScale >= 1.5 ? 'wrap' : 'nowrap', alignItems: 'center', gap: space.lg,
        paddingVertical: space.md, paddingHorizontal: space.sm, marginHorizontal: -space.sm,
        borderRadius: radius.control, backgroundColor: pressed || hover ? c.tint : 'transparent',
      })}
    >
      {icon ? <Icon name={icon} color="goText" /> : null}
      <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: textScale >= 1.5 ? '70%' : 0 }}>
        <Text variant="bodyBold">{label}</Text>
        {detail ? <Text variant="small" tone="soft">{detail}</Text> : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Text aria-hidden variant="bodyBold" tone={value ? 'go' : 'soft'} align="right" style={{ minWidth: 36 }}>{value ? t('state.on') : t('state.off')}</Text>
        <View style={{ width: 68, height: 40, borderRadius: 20, borderWidth: 2.5, borderColor: value ? c.goEdge : c.line, backgroundColor: value ? c.go : c.panel, justifyContent: 'center' }}>
          <View {...{ dataSet: { mark: 'thumb' } }} style={{ width: 27, height: 27, borderRadius: 14, marginLeft: value ? 32 : 4, backgroundColor: value ? c.onGo : c.line }} />
        </View>
      </View>
    </Pressable>
  );
}
