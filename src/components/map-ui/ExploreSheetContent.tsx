import { SymbolView } from 'expo-symbols';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type {
  PackProgressState,
  PlaceCategory,
  PlaceResult,
  RecentSearch,
  ResolvedMapTheme,
  SavedPlace,
} from '@/types/map';

import {
  formatBytes,
  formatDistance,
  getCategoryIconName,
  getCategoryLabel,
  getMapUiPalette,
} from './formatters';

export interface ExploreSheetContentProps {
  theme: ResolvedMapTheme;
  query: string;
  activeCategory: PlaceCategory | null;
  searchResults: PlaceResult[];
  recentSearches: RecentSearch[];
  savedPlaces: SavedPlace[];
  packState: PackProgressState;
  onSelectPlace: (place: PlaceResult) => void;
  onSelectRecentQuery: (query: string) => void;
  onClearRecentSearches: () => void;
  onPressHome: () => void;
  onPressWork: () => void;
  onPressSaved: () => void;
  onPressOfflinePacks: () => void;
}

export function ExploreSheetContent({
  theme,
  query,
  activeCategory,
  searchResults,
  recentSearches,
  savedPlaces,
  packState,
  onSelectPlace,
  onSelectRecentQuery,
  onClearRecentSearches,
  onPressHome,
  onPressWork,
  onPressSaved,
  onPressOfflinePacks,
}: ExploreSheetContentProps) {
  const palette = getMapUiPalette(theme);
  const homePlace = savedPlaces.find((p) => p.listId === 'home');
  const workPlace = savedPlaces.find((p) => p.listId === 'work');

  const isSearching = query.trim().length > 0 || activeCategory !== null;
  const isPackInstalled = packState.status === 'installed';
  const isDownloading =
    packState.status === 'downloading' ||
    packState.status === 'extracting' ||
    packState.status === 'verifying';

  const downloadPct =
    packState.status === 'extracting'
      ? Math.round(packState.extractProgress * 100)
      : packState.bytesTotal > 0
        ? Math.round((packState.bytesDownloaded / packState.bytesTotal) * 100)
        : 0;

  return (
    <View style={styles.container}>
      {/* Offline Philippines Pack Prompt Banner */}
      {!isPackInstalled && (
        <Pressable
          onPress={onPressOfflinePacks}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.packBanner,
            {
              backgroundColor: palette.accentSoft,
              borderColor: palette.border,
            },
            pressed && styles.pressed,
          ]}>
          <View style={[styles.packIconWrap, { backgroundColor: palette.accent }]}>
            <SymbolView
              name={{ ios: 'arrow.down.circle.fill', android: 'download', web: 'download' }}
              size={20}
              tintColor={palette.accentText}
            />
          </View>
          <View style={styles.packCopy}>
            <Text style={[styles.packTitle, { color: palette.text }]}>
              {Platform.OS === 'web'
                ? 'Load Local .pmtiles or Stream Map'
                : isDownloading
                  ? `Installing PH Offline Pack (${downloadPct}%)`
                  : 'Download Offline Philippines Map'}
            </Text>
            <Text style={[styles.packSubtitle, { color: palette.textSecondary }]}>
              {Platform.OS === 'web'
                ? 'Pick a local PMTiles file or configure packs.yourmaps.com.ph'
                : isDownloading
                  ? `${packState.status === 'extracting' ? 'Extracting' : 'Downloading'} ${packState.currentArtifact ?? 'pack'} · ${formatBytes(packState.bytesDownloaded)}`
                  : '100% free offline tiles, search & turn-by-turn routing'}
            </Text>
          </View>
          <SymbolView
            name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
            size={16}
            tintColor={palette.accent}
          />
        </Pressable>
      )}

      {/* Quick Shortcuts Row (Explore mode) */}
      {!isSearching && (
        <View style={styles.shortcutsRow}>
          <Pressable
            onPress={onPressHome}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.shortcutCard,
              { backgroundColor: palette.surfaceMuted },
              pressed && styles.pressed,
            ]}>
            <SymbolView
              name={{ ios: 'house.fill', android: 'home', web: 'home' }}
              size={18}
              tintColor={palette.accent}
            />
            <Text style={[styles.shortcutLabel, { color: palette.text }]} numberOfLines={1}>
              Home
            </Text>
            <Text style={[styles.shortcutSub, { color: palette.textSecondary }]} numberOfLines={1}>
              {homePlace ? homePlace.name : 'Set'}
            </Text>
          </Pressable>

          <Pressable
            onPress={onPressWork}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.shortcutCard,
              { backgroundColor: palette.surfaceMuted },
              pressed && styles.pressed,
            ]}>
            <SymbolView
              name={{ ios: 'briefcase.fill', android: 'work', web: 'work' }}
              size={18}
              tintColor={palette.accent}
            />
            <Text style={[styles.shortcutLabel, { color: palette.text }]} numberOfLines={1}>
              Work
            </Text>
            <Text style={[styles.shortcutSub, { color: palette.textSecondary }]} numberOfLines={1}>
              {workPlace ? workPlace.name : 'Set'}
            </Text>
          </Pressable>

          <Pressable
            onPress={onPressSaved}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.shortcutCard,
              { backgroundColor: palette.surfaceMuted },
              pressed && styles.pressed,
            ]}>
            <SymbolView
              name={{ ios: 'bookmark.fill', android: 'bookmark', web: 'bookmark' }}
              size={18}
              tintColor={palette.success}
            />
            <Text style={[styles.shortcutLabel, { color: palette.text }]} numberOfLines={1}>
              Saved
            </Text>
            <Text style={[styles.shortcutSub, { color: palette.textSecondary }]} numberOfLines={1}>
              {savedPlaces.length}
            </Text>
          </Pressable>

          <Pressable
            onPress={onPressOfflinePacks}
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.shortcutCard,
              { backgroundColor: palette.surfaceMuted },
              pressed && styles.pressed,
            ]}>
            <SymbolView
              name={{ ios: 'map.fill', android: 'map', web: 'map' }}
              size={18}
              tintColor={isPackInstalled ? palette.success : palette.warning}
            />
            <Text style={[styles.shortcutLabel, { color: palette.text }]} numberOfLines={1}>
              Offline
            </Text>
            <Text style={[styles.shortcutSub, { color: palette.textSecondary }]} numberOfLines={1}>
              {isPackInstalled ? 'Ready' : 'Setup'}
            </Text>
          </Pressable>
        </View>
      )}

      {/* Search / Category Results List */}
      {isSearching ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
              {activeCategory
                ? `${getCategoryLabel(activeCategory)} nearby`
                : `Results (${searchResults.length})`}
            </Text>
          </View>

          {searchResults.length === 0 ? (
            <View style={[styles.emptyCard, { backgroundColor: palette.surfaceMuted }]}>
              <SymbolView
                name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
                size={24}
                tintColor={palette.textSecondary}
              />
              <Text style={[styles.emptyTitle, { color: palette.text }]}>No places found</Text>
              <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
                Try searching a city, barangay, mall, or Plus Code (e.g. &ldquo;BGC&rdquo;,
                &ldquo;SM Megamall&rdquo;, &ldquo;Cebu&rdquo;).
              </Text>
            </View>
          ) : (
            searchResults.map((place) => (
              <Pressable
                key={place.id}
                onPress={() => onSelectPlace(place)}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.resultRow,
                  { borderBottomColor: palette.border },
                  pressed && styles.pressed,
                ]}>
                <View style={[styles.resultIcon, { backgroundColor: palette.surfaceMuted }]}>
                  <SymbolView
                    name={getCategoryIconName(place.category)}
                    size={18}
                    tintColor={palette.accent}
                  />
                </View>
                <View style={styles.resultCopy}>
                  <Text style={[styles.resultName, { color: palette.text }]} numberOfLines={1}>
                    {place.name}
                  </Text>
                  <Text
                    style={[styles.resultSub, { color: palette.textSecondary }]}
                    numberOfLines={1}>
                    {place.subtitle ||
                      [place.barangay, place.city, place.province].filter(Boolean).join(', ') ||
                      place.plusCode}
                  </Text>
                </View>
                {place.distanceMeters != null && (
                  <Text style={[styles.distanceText, { color: palette.textSecondary }]}>
                    {formatDistance(place.distanceMeters)}
                  </Text>
                )}
              </Pressable>
            ))
          )}
        </View>
      ) : (
        /* Recent Searches */
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
              Recent Searches
            </Text>
            {recentSearches.length > 0 && (
              <Pressable onPress={onClearRecentSearches} hitSlop={8}>
                <Text style={[styles.clearText, { color: palette.accent }]}>Clear</Text>
              </Pressable>
            )}
          </View>

          {recentSearches.length === 0 ? (
            <Text style={[styles.hintText, { color: palette.textSecondary }]}>
              Tap any category above, search a place, or long-press the map to drop a pin.
            </Text>
          ) : (
            recentSearches.slice(0, 8).map((item) => (
              <Pressable
                key={item.id}
                onPress={() =>
                  item.place ? onSelectPlace(item.place) : onSelectRecentQuery(item.query)
                }
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.resultRow,
                  { borderBottomColor: palette.border },
                  pressed && styles.pressed,
                ]}>
                <View style={[styles.resultIcon, { backgroundColor: palette.surfaceMuted }]}>
                  <SymbolView
                    name={{ ios: 'clock.arrow.circlepath', android: 'history', web: 'history' }}
                    size={17}
                    tintColor={palette.textSecondary}
                  />
                </View>
                <View style={styles.resultCopy}>
                  <Text style={[styles.resultName, { color: palette.text }]} numberOfLines={1}>
                    {item.place ? item.place.name : item.query}
                  </Text>
                  {item.place?.subtitle ? (
                    <Text
                      style={[styles.resultSub, { color: palette.textSecondary }]}
                      numberOfLines={1}>
                      {item.place.subtitle}
                    </Text>
                  ) : null}
                </View>
              </Pressable>
            ))
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  packBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  packIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  packCopy: {
    flex: 1,
    gap: 2,
  },
  packTitle: {
    fontSize: 14,
    fontWeight: '700',
  },
  packSubtitle: {
    fontSize: 12,
  },
  shortcutsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  shortcutCard: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    gap: 3,
    minHeight: 68,
    justifyContent: 'center',
  },
  shortcutLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  shortcutSub: {
    fontSize: 11,
  },
  section: {
    gap: 4,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  clearText: {
    fontSize: 13,
    fontWeight: '600',
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 11,
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 56,
  },
  resultIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultCopy: {
    flex: 1,
    gap: 2,
  },
  resultName: {
    fontSize: 15,
    fontWeight: '600',
  },
  resultSub: {
    fontSize: 13,
  },
  distanceText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyCard: {
    padding: 20,
    borderRadius: 16,
    alignItems: 'center',
    gap: 6,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
  hintText: {
    fontSize: 13,
    lineHeight: 19,
    paddingVertical: 6,
  },
  pressed: {
    opacity: 0.72,
  },
});
