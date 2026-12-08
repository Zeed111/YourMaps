import { SymbolView } from 'expo-symbols';
import { type ComponentRef, useRef } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type {
  PackStatus,
  PlaceCategory,
  ResolvedMapTheme,
  SheetMode,
} from '@/types/map';

import { FloatingSurface } from './FloatingSurface';
import { getMapUiPalette, PH_QUICK_CATEGORIES } from './formatters';

export interface FloatingSearchBarProps {
  theme: ResolvedMapTheme;
  sheetMode: SheetMode;
  query: string;
  activeCategory: PlaceCategory | null;
  packStatus: PackStatus;
  onChangeQuery: (text: string) => void;
  onSubmitQuery: () => void;
  onFocusSearch: () => void;
  onClearSearch: () => void;
  onSelectCategory: (category: PlaceCategory) => void;
  onPressSaved: () => void;
  onPressPacks: () => void;
  onPressSettings: () => void;
}

export function FloatingSearchBar({
  theme,
  sheetMode,
  query,
  activeCategory,
  packStatus,
  onChangeQuery,
  onSubmitQuery,
  onFocusSearch,
  onClearSearch,
  onSelectCategory,
  onPressSaved,
  onPressPacks,
  onPressSettings,
}: FloatingSearchBarProps) {
  const insets = useSafeAreaInsets();
  const palette = getMapUiPalette(theme);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  if (sheetMode === 'navigating' || sheetMode === 'routePreview') {
    return null;
  }

  const isPackReady = packStatus === 'installed';
  const isPackBusy =
    packStatus === 'downloading' || packStatus === 'extracting' || packStatus === 'verifying';

  return (
    <Animated.View
      entering={FadeInUp.duration(200)}
      exiting={FadeOutUp.duration(180)}
      pointerEvents="box-none"
      style={[styles.wrapper, { top: Math.max(insets.top, 12) + 6 }]}>
      {/* Main Floating Search Pill */}
      <View style={styles.pillRow}>
        <FloatingSurface theme={theme} interactive style={styles.searchPill}>
          <Pressable
            onPress={() => {
              onFocusSearch();
              inputRef.current?.focus();
            }}
            style={styles.searchInner}
            accessibilityLabel="Search Philippines places">
            <SymbolView
              name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
              size={20}
              tintColor={palette.textSecondary}
            />
            <TextInput
              ref={inputRef}
              value={query}
              onChangeText={onChangeQuery}
              onFocus={onFocusSearch}
              onSubmitEditing={onSubmitQuery}
              placeholder="Search Philippines, barangays, places..."
              placeholderTextColor={palette.textSecondary}
              returnKeyType="search"
              autoCorrect={false}
              style={[styles.input, { color: palette.text }]}
            />
            {query.length > 0 || activeCategory ? (
              <Pressable
                onPress={() => {
                  onClearSearch();
                  inputRef.current?.blur();
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                style={styles.iconBtn}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={18}
                  tintColor={palette.textSecondary}
                />
              </Pressable>
            ) : (
              <View style={styles.trailingActions}>
                <Pressable
                  onPress={onPressSaved}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Saved places"
                  style={styles.iconBtn}>
                  <SymbolView
                    name={{ ios: 'bookmark.fill', android: 'bookmark', web: 'bookmark' }}
                    size={19}
                    tintColor={palette.accent}
                  />
                </Pressable>
                <Pressable
                  onPress={onPressPacks}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Offline map packs"
                  style={styles.iconBtn}>
                  <View>
                    <SymbolView
                      name={{
                        ios: isPackReady ? 'arrow.down.circle.fill' : 'arrow.down.circle',
                        android: 'download',
                        web: 'download',
                      }}
                      size={20}
                      tintColor={
                        isPackReady
                          ? palette.success
                          : isPackBusy
                            ? palette.accent
                            : palette.warning
                      }
                    />
                    {!isPackReady && (
                      <View
                        style={[
                          styles.statusDot,
                          { backgroundColor: isPackBusy ? palette.accent : palette.warning },
                        ]}
                      />
                    )}
                  </View>
                </Pressable>
                <Pressable
                  onPress={onPressSettings}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Map settings"
                  style={styles.iconBtn}>
                  <SymbolView
                    name={{ ios: 'gearshape', android: 'settings', web: 'settings' }}
                    size={19}
                    tintColor={palette.textSecondary}
                  />
                </Pressable>
              </View>
            )}
          </Pressable>
        </FloatingSurface>
      </View>

      {/* PH Category Quick-Chips */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.chipsContent}
        style={styles.chipsScroll}>
        {PH_QUICK_CATEGORIES.map((cat) => {
          const isSelected = activeCategory === cat.id;
          return (
            <Pressable
              key={cat.id}
              onPress={() => onSelectCategory(cat.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              style={({ pressed }) => [pressed && styles.pressed]}>
              <FloatingSurface
                theme={theme}
                interactive
                disableGlass={isSelected}
                style={[
                  styles.chip,
                  isSelected && {
                    backgroundColor: palette.accent,
                    borderColor: palette.accent,
                  },
                ]}>
                <SymbolView
                  name={cat.icon}
                  size={15}
                  tintColor={isSelected ? palette.accentText : palette.text}
                />
                <Text
                  style={[
                    styles.chipText,
                    { color: isSelected ? palette.accentText : palette.text },
                  ]}>
                  {cat.label}
                </Text>
              </FloatingSurface>
            </Pressable>
          );
        })}
      </ScrollView>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    zIndex: 30,
  },
  pillRow: {
    paddingHorizontal: 14,
  },
  searchPill: {
    borderRadius: 28,
    minHeight: 50,
    justifyContent: 'center',
  },
  searchInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 16,
    paddingRight: 10,
    gap: 10,
    minHeight: 50,
  },
  input: {
    flex: 1,
    fontSize: 15,
    fontWeight: '500',
    paddingVertical: 10,
  },
  trailingActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusDot: {
    position: 'absolute',
    top: -1,
    right: -1,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  chipsScroll: {
    marginTop: 10,
  },
  chipsContent: {
    paddingHorizontal: 14,
    gap: 8,
    paddingBottom: 4,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 20,
    minHeight: 38,
  },
  chipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.78,
  },
});
