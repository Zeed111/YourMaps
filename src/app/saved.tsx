import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { formatDistance, getCategoryIconName, getMapUiPalette } from '@/components/map-ui';
import { useResolvedMapTheme } from '@/hooks/use-resolved-map-theme';
import { deleteSavedPlace } from '@/services/storage';
import { useMapStore } from '@/store/useMapStore';
import type { PlaceResult, SavedPlace } from '@/types/map';

function listTitle(listId: string): string {
  if (listId === 'home') return 'Home';
  if (listId === 'work') return 'Work';
  if (listId === 'favorites') return 'Favorites';
  return listId;
}

export default function SavedPlacesScreen() {
  const theme = useResolvedMapTheme();
  const palette = getMapUiPalette(theme);
  const savedPlaces = useMapStore((state) => state.savedPlaces);

  const groups: { id: string; title: string; places: SavedPlace[] }[] = [];
  for (const listId of ['home', 'work', 'favorites']) {
    groups.push({
      id: listId,
      title: listTitle(listId),
      places: savedPlaces.filter((p) => p.listId === listId),
    });
  }
  const customIds = Array.from(
    new Set(
      savedPlaces
        .map((p) => p.listId)
        .filter((id) => id !== 'home' && id !== 'work' && id !== 'favorites')
    )
  );
  for (const listId of customIds) {
    groups.push({
      id: listId,
      title: listTitle(listId),
      places: savedPlaces.filter((p) => p.listId === listId),
    });
  }

  function openPlace(saved: SavedPlace) {
    const prefix = `${saved.listId}:`;
    const original: PlaceResult = {
      ...saved,
      id: saved.listId !== 'favorites' && saved.id.startsWith(prefix)
        ? saved.id.slice(prefix.length)
        : saved.id,
    };
    useMapStore.getState().selectPlace(original);
    router.back();
  }

  async function removePlace(saved: SavedPlace) {
    try {
      const next = await deleteSavedPlace(saved.id);
      useMapStore.getState().setSavedPlaces(next);
    } catch (error) {
      console.warn('[YourMaps] Failed to delete saved place', error);
    }
  }

  const isEmpty = savedPlaces.length === 0;

  return (
    <ScrollView
      style={{ backgroundColor: palette.surface }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}>
      {isEmpty ? (
        <View style={[styles.emptyCard, { backgroundColor: palette.surfaceMuted }]}>
          <SymbolView
            name={{ ios: 'bookmark', android: 'bookmark_border', web: 'bookmark_border' }}
            size={30}
            tintColor={palette.textSecondary}
          />
          <Text style={[styles.emptyTitle, { color: palette.text }]}>No saved places yet</Text>
          <Text style={[styles.emptySub, { color: palette.textSecondary }]}>
            Search for a place or long-press the map to drop a pin, then tap Save, Set as Home, or
            Set as Work.
          </Text>
        </View>
      ) : null}

      {groups.map((group) => {
        const isShortcut = group.id === 'home' || group.id === 'work';
        if (group.places.length === 0 && !isShortcut) return null;
        return (
          <View key={group.id} style={styles.section}>
            <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
              {group.title}
            </Text>

            {group.places.length === 0 ? (
              <Text style={[styles.hint, { color: palette.textSecondary }]}>
                Not set — open any place and tap &ldquo;Set as {group.title}&rdquo;.
              </Text>
            ) : (
              group.places.map((place) => (
                <View key={place.id} style={[styles.row, { borderBottomColor: palette.border }]}>
                  <Pressable
                    onPress={() => openPlace(place)}
                    accessibilityRole="button"
                    style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
                    <View style={[styles.icon, { backgroundColor: palette.surfaceMuted }]}>
                      <SymbolView
                        name={
                          group.id === 'home'
                            ? { ios: 'house.fill', android: 'home', web: 'home' }
                            : group.id === 'work'
                              ? { ios: 'briefcase.fill', android: 'work', web: 'work' }
                              : getCategoryIconName(place.category)
                        }
                        size={18}
                        tintColor={palette.accent}
                      />
                    </View>
                    <View style={styles.copy}>
                      <Text style={[styles.name, { color: palette.text }]} numberOfLines={1}>
                        {place.name}
                      </Text>
                      <Text style={[styles.sub, { color: palette.textSecondary }]} numberOfLines={1}>
                        {place.subtitle ||
                          [place.barangay, place.city, place.province].filter(Boolean).join(', ') ||
                          place.plusCode}
                      </Text>
                    </View>
                    {place.distanceMeters != null ? (
                      <Text style={[styles.sub, { color: palette.textSecondary }]}>
                        {formatDistance(place.distanceMeters)}
                      </Text>
                    ) : null}
                  </Pressable>

                  <Pressable
                    onPress={() => void removePlace(place)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${place.name}`}
                    hitSlop={8}
                    style={[styles.deleteBtn, { backgroundColor: palette.dangerSoft }]}>
                    <SymbolView
                      name={{ ios: 'trash', android: 'delete', web: 'delete' }}
                      size={16}
                      tintColor={palette.danger}
                    />
                  </Pressable>
                </View>
              ))
            )}
          </View>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 18,
    paddingBottom: 40,
  },
  emptyCard: {
    borderRadius: 18,
    padding: 22,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  emptySub: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  section: {
    gap: 4,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  hint: {
    fontSize: 13,
    lineHeight: 19,
    paddingVertical: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 58,
  },
  rowMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
  icon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontSize: 15,
    fontWeight: '700',
  },
  sub: {
    fontSize: 12,
  },
  deleteBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.72,
  },
});
