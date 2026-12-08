import { useColorScheme } from '@/hooks/use-color-scheme';
import { useMapStore } from '@/store/useMapStore';
import type { ResolvedMapTheme } from '@/types/map';

/** Resolves the user's `auto | light | dark` map theme preference against the OS color scheme. */
export function useResolvedMapTheme(): ResolvedMapTheme {
  const preference = useMapStore((state) => state.themePreference);
  const scheme = useColorScheme();
  if (preference === 'auto') {
    return scheme === 'dark' ? 'dark' : 'light';
  }
  return preference;
}
