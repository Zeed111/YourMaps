import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import type { ResolvedMapTheme } from '@/types/map';

import { getMapUiPalette } from './formatters';

export interface FloatingSurfaceProps {
  theme: ResolvedMapTheme;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  interactive?: boolean;
  /** Disable native iOS glass when container opacity is animated to 0 (prevents GlassView glitch). */
  disableGlass?: boolean;
}

const SUPPORTS_LIQUID_GLASS = Platform.OS === 'ios' && isLiquidGlassAvailable();

export function FloatingSurface({
  theme,
  children,
  style,
  interactive = false,
  disableGlass = false,
}: FloatingSurfaceProps) {
  const palette = getMapUiPalette(theme);

  if (SUPPORTS_LIQUID_GLASS && !disableGlass) {
    return (
      <GlassView
        glassEffectStyle="regular"
        isInteractive={interactive}
        colorScheme={theme}
        style={[styles.base, style]}>
        {children}
      </GlassView>
    );
  }

  return (
    <View
      style={[
        styles.base,
        styles.fallbackElevation,
        {
          backgroundColor: palette.surfaceElevated,
          borderColor: palette.border,
          borderWidth: StyleSheet.hairlineWidth,
        },
        style,
      ]}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    overflow: 'hidden',
  },
  fallbackElevation: {
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.14,
        shadowRadius: 10,
      },
      android: {
        elevation: 6,
      },
      web: {
        boxShadow: '0px 4px 16px rgba(0, 0, 0, 0.16)',
      },
    }),
  },
});
