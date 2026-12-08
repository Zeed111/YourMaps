import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import { useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';

import { APP_CONFIG } from '@/constants/config';
import type { PlaceResult, ResolvedMapTheme, SavedListId } from '@/types/map';

import {
  formatDistance,
  getCategoryIconName,
  getCategoryLabel,
  getMapUiPalette,
} from './formatters';

export interface PlaceDetailSheetProps {
  theme: ResolvedMapTheme;
  place: PlaceResult;
  isSaved: boolean;
  onDirections: (place: PlaceResult) => void;
  onToggleSave: (place: PlaceResult, listId?: SavedListId) => void;
  onClose: () => void;
}

export function PlaceDetailSheet({
  theme,
  place,
  isSaved,
  onDirections,
  onToggleSave,
  onClose,
}: PlaceDetailSheetProps) {
  const palette = getMapUiPalette(theme);
  const [copiedCode, setCopiedCode] = useState(false);

  const addressLine =
    [place.street, place.barangay, place.city, place.province].filter(Boolean).join(', ') ||
    place.subtitle ||
    `${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}`;

  const handleCopyPlusCode = async () => {
    const textToCopy = place.plusCode || `${place.lat.toFixed(6)}, ${place.lon.toFixed(6)}`;
    await Clipboard.setStringAsync(textToCopy);
    if (Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleShare = async () => {
    const shareUrl = `${APP_CONFIG.webUrl}/?lat=${place.lat.toFixed(6)}&lng=${place.lon.toFixed(6)}&name=${encodeURIComponent(place.name)}`;
    const message = [
      place.name,
      addressLine,
      place.plusCode ? `Plus Code: ${place.plusCode}` : null,
      `Coords: ${place.lat.toFixed(6)}, ${place.lon.toFixed(6)}`,
      shareUrl,
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await Share.share({
        title: place.name,
        message,
        url: shareUrl,
      });
    } catch {
      await Clipboard.setStringAsync(message);
    }
  };

  return (
    <View style={styles.container}>
      {/* Title & Close Row */}
      <View style={styles.headerRow}>
        <View style={styles.titleBlock}>
          <View style={styles.badgeRow}>
            <View style={[styles.categoryPill, { backgroundColor: palette.accentSoft }]}>
              <SymbolView
                name={getCategoryIconName(place.category)}
                size={13}
                tintColor={palette.accent}
              />
              <Text style={[styles.categoryText, { color: palette.accent }]}>
                {place.isDroppedPin ? 'Dropped Pin' : getCategoryLabel(place.category)}
              </Text>
            </View>
            {place.distanceMeters != null && (
              <Text style={[styles.distanceBadge, { color: palette.textSecondary }]}>
                {formatDistance(place.distanceMeters)} away
              </Text>
            )}
          </View>
          <Text style={[styles.title, { color: palette.text }]} numberOfLines={2}>
            {place.name}
          </Text>
          <Text style={[styles.address, { color: palette.textSecondary }]} numberOfLines={2}>
            {addressLine}
          </Text>
        </View>

        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close place details"
          hitSlop={10}
          style={[styles.closeBtn, { backgroundColor: palette.surfaceMuted }]}>
          <SymbolView
            name={{ ios: 'xmark', android: 'close', web: 'close' }}
            size={18}
            tintColor={palette.textSecondary}
          />
        </Pressable>
      </View>

      {/* Primary Action Bar */}
      <View style={styles.actionsRow}>
        <Pressable
          onPress={() => onDirections(place)}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.primaryBtn,
            { backgroundColor: palette.accent },
            pressed && styles.pressed,
          ]}>
          <SymbolView
            name={{
              ios: 'arrow.triangle.turn.up.right.diamond.fill',
              android: 'directions',
              web: 'directions',
            }}
            size={18}
            tintColor={palette.accentText}
          />
          <Text style={[styles.primaryBtnText, { color: palette.accentText }]}>Directions</Text>
        </Pressable>

        <Pressable
          onPress={() => onToggleSave(place, 'favorites')}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.secondaryBtn,
            {
              backgroundColor: isSaved ? palette.accentSoft : palette.surfaceMuted,
              borderColor: isSaved ? palette.accent : 'transparent',
            },
            pressed && styles.pressed,
          ]}>
          <SymbolView
            name={{
              ios: isSaved ? 'bookmark.fill' : 'bookmark',
              android: isSaved ? 'bookmark' : 'bookmark_border',
              web: isSaved ? 'bookmark' : 'bookmark_border',
            }}
            size={18}
            tintColor={isSaved ? palette.accent : palette.text}
          />
          <Text style={[styles.secondaryBtnText, { color: isSaved ? palette.accent : palette.text }]}>
            {isSaved ? 'Saved' : 'Save'}
          </Text>
        </Pressable>

        <Pressable
          onPress={() => void handleShare()}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.secondaryBtn,
            { backgroundColor: palette.surfaceMuted },
            pressed && styles.pressed,
          ]}>
          <SymbolView
            name={{ ios: 'square.and.arrow.up', android: 'share', web: 'share' }}
            size={18}
            tintColor={palette.text}
          />
          <Text style={[styles.secondaryBtnText, { color: palette.text }]}>Share</Text>
        </Pressable>
      </View>

      {/* Plus Code & Coordinates Card */}
      <View style={[styles.metaCard, { backgroundColor: palette.surfaceMuted }]}>
        <Pressable
          onPress={() => void handleCopyPlusCode()}
          accessibilityRole="button"
          style={({ pressed }) => [styles.metaRow, pressed && styles.pressed]}>
          <View style={styles.metaTextWrap}>
            <Text style={[styles.metaLabel, { color: palette.textSecondary }]}>
              Offline Plus Code
            </Text>
            <Text style={[styles.metaValue, { color: palette.text }]}>
              {place.plusCode || '—'}
            </Text>
          </View>
          <View
            style={[
              styles.copyChip,
              { backgroundColor: copiedCode ? palette.successSoft : palette.surface },
            ]}>
            <SymbolView
              name={
                copiedCode
                  ? { ios: 'checkmark', android: 'check', web: 'check' }
                  : { ios: 'doc.on.doc', android: 'content_copy', web: 'content_copy' }
              }
              size={14}
              tintColor={copiedCode ? palette.success : palette.accent}
            />
            <Text
              style={[
                styles.copyChipText,
                { color: copiedCode ? palette.success : palette.accent },
              ]}>
              {copiedCode ? 'Copied' : 'Copy'}
            </Text>
          </View>
        </Pressable>

        <View style={[styles.divider, { backgroundColor: palette.border }]} />

        <View style={styles.metaRow}>
          <View style={styles.metaTextWrap}>
            <Text style={[styles.metaLabel, { color: palette.textSecondary }]}>Coordinates</Text>
            <Text style={[styles.metaCoords, { color: palette.text }]}>
              {place.lat.toFixed(6)}, {place.lon.toFixed(6)}
            </Text>
          </View>
        </View>
      </View>

      {/* Quick Set Home / Work */}
      <View style={styles.quickSaveRow}>
        <Pressable
          onPress={() => onToggleSave(place, 'home')}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.quickSaveBtn,
            { backgroundColor: palette.surfaceMuted },
            pressed && styles.pressed,
          ]}>
          <SymbolView
            name={{ ios: 'house.fill', android: 'home', web: 'home' }}
            size={15}
            tintColor={palette.accent}
          />
          <Text style={[styles.quickSaveText, { color: palette.text }]}>Set as Home</Text>
        </Pressable>

        <Pressable
          onPress={() => onToggleSave(place, 'work')}
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.quickSaveBtn,
            { backgroundColor: palette.surfaceMuted },
            pressed && styles.pressed,
          ]}>
          <SymbolView
            name={{ ios: 'briefcase.fill', android: 'work', web: 'work' }}
            size={15}
            tintColor={palette.accent}
          />
          <Text style={[styles.quickSaveText, { color: palette.text }]}>Set as Work</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  titleBlock: {
    flex: 1,
    gap: 4,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  categoryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  categoryText: {
    fontSize: 12,
    fontWeight: '700',
  },
  distanceBadge: {
    fontSize: 12,
    fontWeight: '600',
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  address: {
    fontSize: 13,
    lineHeight: 18,
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 46,
    borderRadius: 24,
    paddingHorizontal: 16,
  },
  primaryBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  secondaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 46,
    borderRadius: 24,
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  secondaryBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  metaCard: {
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 10,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 38,
  },
  metaTextWrap: {
    gap: 2,
  },
  metaLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  metaValue: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  metaCoords: {
    fontSize: 13,
    fontWeight: '600',
  },
  copyChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 14,
  },
  copyChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
  },
  quickSaveRow: {
    flexDirection: 'row',
    gap: 8,
  },
  quickSaveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    borderRadius: 14,
  },
  quickSaveText: {
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.74,
  },
});
