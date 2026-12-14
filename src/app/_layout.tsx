import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { getMapUiPalette } from '@/components/map-ui/formatters';
import { useResolvedMapTheme } from '@/hooks/use-resolved-map-theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const theme = useResolvedMapTheme();
  const palette = getMapUiPalette(theme);

  useEffect(() => {
    // Map screen paints immediately (offline-first); release the splash right after first layout.
    SplashScreen.hideAsync().catch(() => {});
  }, []);

  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(palette.surface).catch(() => {});
  }, [palette.surface]);

  const modalScreenOptions = {
    headerStyle: { backgroundColor: palette.surface },
    headerTintColor: palette.text,
    headerTitleStyle: { color: palette.text },
    headerShadowVisible: false,
    contentStyle: { backgroundColor: palette.surface },
  } as const;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <StatusBar style={theme === 'dark' ? 'light' : 'dark'} />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen
            name="packs"
            options={{
              ...modalScreenOptions,
              presentation: 'formSheet',
              title: 'Offline Philippines Map',
              headerShown: true,
              sheetAllowedDetents: [0.6, 1],
              sheetGrabberVisible: true,
              sheetCornerRadius: 24,
            }}
          />
          <Stack.Screen
            name="saved"
            options={{
              ...modalScreenOptions,
              presentation: 'formSheet',
              title: 'Saved Places',
              headerShown: true,
              sheetAllowedDetents: [0.6, 1],
              sheetGrabberVisible: true,
              sheetCornerRadius: 24,
            }}
          />
          <Stack.Screen
            name="settings"
            options={{
              ...modalScreenOptions,
              presentation: 'formSheet',
              title: 'Settings & Attribution',
              headerShown: true,
              sheetAllowedDetents: [0.7, 1],
              sheetGrabberVisible: true,
              sheetCornerRadius: 24,
            }}
          />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
});
