import { Linking, Platform, Pressable, View } from 'react-native';
import { Icon, Text, radius, size, space, useTheme, type IconName } from '@/ui';

interface Props { href: string; label: string; icon: IconName; kind: 'danger' | 'secondary'; testID?: string }

/** Looks like a button but is a real link on web, so phones show and handle tel: and sms: the way people know. */
export function LinkButton({ href, label, icon, kind, testID }: Props) {
  const { c } = useTheme();
  const danger = kind === 'danger';
  // react-native-web turns `href` into an <a>; React Native's own types do not know it.
  const link = Platform.OS === 'web' ? { href } : { onPress: () => void Linking.openURL(href) };
  return (
    <Pressable
      role="link"
      testID={testID}
      {...link}
      style={({ pressed }) => ({
        minHeight: danger ? 88 : size.main, paddingVertical: space.md, paddingHorizontal: space.xl, borderRadius: radius.control, borderWidth: 2,
        borderColor: danger ? c.dangerEdge : c.goEdge, backgroundColor: danger ? (pressed ? c.dangerPressed : c.danger) : pressed ? c.tint : c.panel,
        justifyContent: 'center',
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md }}>
        <Icon name={icon} color={danger ? 'onDanger' : 'goText'} size={danger ? 36 : 26} />
        <Text variant={danger ? 'placeBig' : 'button'} tone={danger ? 'onDanger' : 'go'} style={{ flexShrink: 1 }}>{label}</Text>
      </View>
    </Pressable>
  );
}
