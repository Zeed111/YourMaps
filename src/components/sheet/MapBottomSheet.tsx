import * as Haptics from 'expo-haptics';
import { type ReactNode, useCallback, useEffect } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  GestureDetector,
  ScrollView as RNGHScrollView,
  usePanGesture,
} from 'react-native-gesture-handler';
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

import { getMapUiPalette } from '@/components/map-ui/formatters';
import { useResolvedMapTheme } from '@/hooks/use-resolved-map-theme';
import type { ResolvedMapTheme, SheetDetent } from '@/types/map';

export const SHEET_SPRING_CONFIG = {
  damping: 28,
  stiffness: 320,
  mass: 0.9,
} as const;

export interface SheetDetentHeights {
  /** Visible height in px at peek detent */
  peek: number;
  /** Visible height in px at mid detent */
  mid: number;
  /** Visible height in px at full detent */
  full: number;
}

export interface MapBottomSheetProps {
  theme?: ResolvedMapTheme;
  detent: SheetDetent;
  onDetentChange: (detent: SheetDetent) => void;
  /** Optional custom detent heights (defaults to 18% / 48% / 90% of viewport height) */
  detentHeights?: Partial<SheetDetentHeights>;
  /**
   * Optional Reanimated SharedValue updated on the UI thread with the sheet's
   * `translateY` (0 = full, positive = lowered toward peek).
   */
  translateY?: SharedValue<number>;
  /**
   * Optional Reanimated SharedValue updated on the UI thread with the sheet's
   * currently visible height in pixels above the bottom edge (ideal for 120fps FAB tracking).
   */
  visibleHeight?: SharedValue<number>;
  /**
   * Content rendered inside the always-draggable top header (below the drag pill).
   * Ideal for search bar, place title, or compact nav HUD.
   */
  headerContent?: ReactNode;
  /** Scrollable body content below the header. */
  children?: ReactNode;
  /** Disable internal scrolling (e.g., when body manages its own FlatList or compact nav HUD). */
  scrollable?: boolean;
  /** Hide the sheet completely (e.g., fullscreen preview). */
  hidden?: boolean;
  /** Optional extra container style for the sheet surface. */
  style?: StyleProp<ViewStyle>;
}

const DETENT_ORDER: readonly SheetDetent[] = ['peek', 'mid', 'full'];

function computeNearestDetent(
  currentY: number,
  velocityY: number,
  fullY: number,
  midY: number,
  peekY: number
): { detent: SheetDetent; targetY: number } {
  'worklet';
  const projected = currentY + velocityY * 0.14;
  const distFull = Math.abs(projected - fullY);
  const distMid = Math.abs(projected - midY);
  const distPeek = Math.abs(projected - peekY);

  if (distFull <= distMid && distFull <= distPeek) {
    return { detent: 'full', targetY: fullY };
  }
  if (distMid <= distPeek) {
    return { detent: 'mid', targetY: midY };
  }
  return { detent: 'peek', targetY: peekY };
}

export function MapBottomSheet({
  theme,
  detent,
  onDetentChange,
  detentHeights,
  translateY: externalTranslateY,
  visibleHeight: externalVisibleHeight,
  headerContent,
  children,
  scrollable = true,
  hidden = false,
  style,
}: MapBottomSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const fallbackTheme = useResolvedMapTheme();
  const resolvedTheme = theme ?? fallbackTheme;
  const isDark = resolvedTheme === 'dark';
  const palette = getMapUiPalette(resolvedTheme);

  // Compute clamped pixel heights for each detent
  const fullHeight = Math.max(
    360,
    Math.min(
      windowHeight - Math.max(insets.top, 16) - 8,
      detentHeights?.full ?? Math.round(windowHeight * 0.9)
    )
  );
  const midHeight = Math.max(
    220,
    Math.min(fullHeight - 80, detentHeights?.mid ?? Math.round(windowHeight * 0.48))
  );
  const peekHeight = Math.max(
    116 + insets.bottom,
    Math.min(midHeight - 60, detentHeights?.peek ?? Math.round(windowHeight * 0.19) + insets.bottom)
  );

  // TranslateY offsets (0 = full height visible; positive = pushed downward)
  const fullY = 0;
  const midY = fullHeight - midHeight;
  const peekY = fullHeight - peekHeight;

  const getYForDetent = useCallback(
    (target: SheetDetent): number => {
      if (target === 'full') return fullY;
      if (target === 'mid') return midY;
      return peekY;
    },
    [fullY, midY, peekY]
  );

  const internalTranslateY = useSharedValue(getYForDetent(detent));
  const sheetY = externalTranslateY ?? internalTranslateY;
  const dragStartY = useSharedValue(getYForDetent(detent));
  const scrollOffsetY = useSharedValue(0);
  const isBodyDraggingSheet = useSharedValue(false);

  // Keep shared values in sync whenever controlled detent or viewport dimensions change
  useEffect(() => {
    const targetY = hidden ? fullHeight + 40 : getYForDetent(detent);
    sheetY.set(withSpring(targetY, SHEET_SPRING_CONFIG));
    if (externalVisibleHeight) {
      externalVisibleHeight.set(
        withSpring(hidden ? 0 : fullHeight - targetY, SHEET_SPRING_CONFIG)
      );
    }
  }, [detent, hidden, fullHeight, getYForDetent, sheetY, externalVisibleHeight]);

  const notifySnap = useCallback(
    (nextDetent: SheetDetent, changed: boolean) => {
      if (Platform.OS !== 'web' && changed) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
      if (changed) {
        onDetentChange(nextDetent);
      }
    },
    [onDetentChange]
  );

  const handleCycleDetent = useCallback(() => {
    const idx = DETENT_ORDER.indexOf(detent);
    const next = DETENT_ORDER[(idx + 1) % DETENT_ORDER.length];
    notifySnap(next, next !== detent);
  }, [detent, notifySnap]);

  // Always-draggable pan gesture for the drag handle + header region
  const handlePanGesture = usePanGesture({
    activeOffsetY: [-6, 6],
    failOffsetX: [-24, 24],
    onActivate: () => {
      'worklet';
      dragStartY.set(sheetY.get());
    },
    onUpdate: (event) => {
      'worklet';
      const rawNext = dragStartY.get() + event.translationY;
      // Subtle rubber-band resistance past full/peek bounds
      let clamped = rawNext;
      if (rawNext < fullY) {
        clamped = fullY + (rawNext - fullY) * 0.2;
      } else if (rawNext > peekY) {
        clamped = peekY + (rawNext - peekY) * 0.25;
      }
      sheetY.set(clamped);
      if (externalVisibleHeight) {
        externalVisibleHeight.set(Math.max(0, fullHeight - clamped));
      }
    },
    onDeactivate: (event) => {
      'worklet';
      const { detent: bestDetent, targetY } = computeNearestDetent(
        sheetY.get(),
        event.canceled ? 0 : event.velocityY,
        fullY,
        midY,
        peekY
      );
      sheetY.set(withSpring(targetY, SHEET_SPRING_CONFIG));
      if (externalVisibleHeight) {
        externalVisibleHeight.set(withSpring(fullHeight - targetY, SHEET_SPRING_CONFIG));
      }
      scheduleOnRN(notifySnap, bestDetent, bestDetent !== detent);
    },
  });

  // Body pan gesture that coordinates with inner ScrollView (only drags sheet when scrolled to top or not at full)
  const bodyPanGesture = usePanGesture({
    activeOffsetY: [-14, 14],
    failOffsetX: [-10, 10],
    onActivate: () => {
      'worklet';
      const currentY = sheetY.get();
      dragStartY.set(currentY);
      isBodyDraggingSheet.set(currentY > fullY + 2 || scrollOffsetY.get() <= 0);
    },
    onUpdate: (event) => {
      'worklet';
      const startY = dragStartY.get();
      const pullingDownAtTop = scrollOffsetY.get() <= 0 && event.translationY > 0;
      const notFullyExpanded = startY > fullY + 2;
      if (!isBodyDraggingSheet.get() && !pullingDownAtTop && !notFullyExpanded) {
        return;
      }
      if (!notFullyExpanded && event.translationY < 0) {
        // Already at full detent and user is scrolling down through list
        return;
      }
      isBodyDraggingSheet.set(true);
      const rawNext = startY + event.translationY;
      const clamped = Math.max(fullY, Math.min(peekY + 24, rawNext));
      sheetY.set(clamped);
      if (externalVisibleHeight) {
        externalVisibleHeight.set(Math.max(0, fullHeight - clamped));
      }
    },
    onDeactivate: (event) => {
      'worklet';
      if (isBodyDraggingSheet.get()) {
        isBodyDraggingSheet.set(false);
        const { detent: bestDetent, targetY } = computeNearestDetent(
          sheetY.get(),
          event.canceled ? 0 : event.velocityY,
          fullY,
          midY,
          peekY
        );
        sheetY.set(withSpring(targetY, SHEET_SPRING_CONFIG));
        if (externalVisibleHeight) {
          externalVisibleHeight.set(withSpring(fullHeight - targetY, SHEET_SPRING_CONFIG));
        }
        scheduleOnRN(notifySnap, bestDetent, bestDetent !== detent);
      }
    },
  });

  const animatedSheetStyle = useAnimatedStyle(() => {
    'worklet';
    return {
      transform: [{ translateY: sheetY.get() }],
    };
  });

  const handleScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrollOffsetY.set(Math.max(0, event.nativeEvent.contentOffset.y));
    },
    [scrollOffsetY]
  );

  const surfaceBg = palette.surface;
  const borderColor = palette.border;
  const pillColor = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(15,23,42,0.22)';

  return (
    <View style={styles.overlayRoot} pointerEvents="box-none">
      <Animated.View
        pointerEvents={hidden ? 'none' : 'auto'}
        style={[
          styles.sheetContainer,
          {
            height: fullHeight,
            backgroundColor: surfaceBg,
            borderColor,
            paddingBottom: insets.bottom,
          },
          animatedSheetStyle,
          style,
        ]}>
        <GestureDetector gesture={handlePanGesture}>
          <View style={styles.headerWrapper}>
            <Pressable
              onPress={handleCycleDetent}
              accessibilityRole="button"
              accessibilityLabel="Resize map panel"
              hitSlop={12}
              style={styles.handleTouchArea}>
              <View style={[styles.handlePill, { backgroundColor: pillColor }]} />
            </Pressable>
            {headerContent}
          </View>
        </GestureDetector>

        {children ? (
          scrollable ? (
            <GestureDetector gesture={bodyPanGesture}>
              <RNGHScrollView
                simultaneousWith={bodyPanGesture}
                nestedScrollEnabled
                directionalLockEnabled
                style={styles.scrollView}
                contentContainerStyle={[
                  styles.scrollContent,
                  { paddingBottom: Math.max(24, insets.bottom + 16) },
                ]}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                scrollEventThrottle={16}
                onScroll={handleScroll}>
                {children}
              </RNGHScrollView>
            </GestureDetector>
          ) : (
            <GestureDetector gesture={handlePanGesture}>
              <View style={styles.staticBody}>{children}</View>
            </GestureDetector>
          )
        ) : null}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  overlayRoot: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'flex-end',
    zIndex: 20,
  },
  sheetContainer: {
    width: '100%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderRightWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: -6 },
        shadowOpacity: 0.14,
        shadowRadius: 16,
      },
      android: {
        elevation: 16,
      },
      web: {
        boxShadow: '0px -8px 28px rgba(0, 0, 0, 0.16)',
      },
    }),
  },
  headerWrapper: {
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  handleTouchArea: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 10,
    paddingBottom: 10,
  },
  handlePill: {
    width: 38,
    height: 4,
    borderRadius: 999,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
  },
  staticBody: {
    flex: 1,
    paddingHorizontal: 16,
  },
});
