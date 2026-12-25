import { Pressable } from 'react-native';
import { Icon, radius, size, space, Text, useTheme } from '@/ui';

/** Looks like the box people type in, and opens the page that has it. */
export function SearchButton({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      role="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: size.main, flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md,
        borderRadius: radius.control, borderWidth: 2, borderColor: c.line, backgroundColor: pressed ? c.tint : c.panel,
      })}
    >
      <Icon name="search" color="goText" />
      <Text variant="bodyBold" style={{ flex: 1 }}>{label}</Text>
    </Pressable>
  );
}
