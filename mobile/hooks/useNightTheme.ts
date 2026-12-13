import { useEffect, useState } from 'react';
import { ThemeState, themeStateAt, watchNightTheme } from '../services/theme-ticker';

export function useNightTheme(): ThemeState {
  const [state, setState] = useState<ThemeState>(() => themeStateAt());
  useEffect(() => {
    setState(themeStateAt());
    return watchNightTheme(setState);
  }, []);
  return state;
}
