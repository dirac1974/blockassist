import { ActivityIndicator } from 'react-native';
import { useTheme } from './theme';

/** Stands still for people who asked for less motion; the words beside it say what is happening. */
export function Spinner({ color, large = false }: { color: string; large?: boolean }) {
  const { reducedMotion } = useTheme();
  return <ActivityIndicator size={large ? 'large' : 'small'} color={color} animating={!reducedMotion} hidesWhenStopped={false} aria-hidden />;
}
