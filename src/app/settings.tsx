import type { ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';

import { getMapUiPalette } from '@/components/map-ui';
import { useResolvedMapTheme } from '@/hooks/use-resolved-map-theme';
import { speakGuidance } from '@/services/routing';
import { savePreferences } from '@/services/storage';
import { useMapStore } from '@/store/useMapStore';
import type {
  MapThemePreference,
  TravelMode,
  UserPreferences,
  VoiceLanguage,
} from '@/types/map';

const THEME_OPTIONS: { id: MapThemePreference; label: string }[] = [
  { id: 'auto', label: 'Auto' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
];

const MODE_OPTIONS: { id: TravelMode; label: string }[] = [
  { id: 'car', label: 'Car' },
  { id: 'moto_small', label: 'Moto <400cc' },
  { id: 'moto_big', label: 'Big Bike' },
  { id: 'walk', label: 'Walk' },
  { id: 'bike', label: 'Bike' },
];

const VOICE_OPTIONS: { id: VoiceLanguage; label: string }[] = [
  { id: 'en', label: 'English' },
  { id: 'tl', label: 'Tagalog / Taglish' },
];

const ATTRIBUTIONS: { name: string; detail: string; url: string }[] = [
  {
    name: '© OpenStreetMap contributors',
    detail: 'Map data licensed under the Open Database License (ODbL).',
    url: 'https://www.openstreetmap.org/copyright',
  },
  {
    name: 'Geofabrik',
    detail: 'Daily OpenStreetMap extracts of the Philippines.',
    url: 'https://download.geofabrik.de/asia/philippines.html',
  },
  {
    name: 'Protomaps',
    detail: 'PMTiles format, basemap styles, fonts and sprites.',
    url: 'https://protomaps.com',
  },
  {
    name: 'MapLibre',
    detail: 'Open-source map rendering engine.',
    url: 'https://maplibre.org',
  },
  {
    name: 'Valhalla',
    detail: 'Open-source offline routing engine (via valhalla-mobile).',
    url: 'https://github.com/valhalla/valhalla',
  },
  {
    name: 'Open Location Code',
    detail: 'Plus Codes, encoded and decoded fully offline.',
    url: 'https://github.com/google/open-location-code',
  },
  {
    name: 'TomTom Traffic',
    detail: 'Optional live road traffic flow vector overlay when online.',
    url: 'https://www.tomtom.com',
  },
];

function persist(partial: Partial<UserPreferences>): void {
  void savePreferences(partial).catch(() => {});
}

export default function SettingsScreen() {
  const theme = useResolvedMapTheme();
  const palette = getMapUiPalette(theme);

  const themePreference = useMapStore((state) => state.themePreference);
  const buildings3D = useMapStore((state) => state.buildings3D);
  const trafficEnabled = useMapStore((state) => state.trafficEnabled);
  const voiceEnabled = useMapStore((state) => state.voiceEnabled);
  const voiceLanguage = useMapStore((state) => state.voiceLanguage);
  const routeOptions = useMapStore((state) => state.routeOptions);

  const isSmallMoto = routeOptions.mode === 'moto_small';

  return (
    <ScrollView
      style={{ backgroundColor: palette.surface }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}>
      {/* Map */}
      <Section title="Map" palette={palette}>
        <Text style={[styles.label, { color: palette.text }]}>Theme</Text>
        <Segmented
          palette={palette}
          options={THEME_OPTIONS}
          value={themePreference}
          onChange={(id) => {
            useMapStore.getState().setThemePreference(id);
            persist({ themePreference: id });
          }}
        />

        <SwitchRow
          palette={palette}
          title="3D extruded buildings"
          hint="Show buildings in 3D when zoomed in (uses more GPU)."
          value={buildings3D}
          onChange={(next) => {
            useMapStore.getState().setBuildings3D(next);
            persist({ buildings3D: next });
          }}
        />

        <SwitchRow
          palette={palette}
          title="Real-time traffic"
          hint="Color-code roads by live traffic congestion when online (uses mobile data)."
          value={trafficEnabled}
          onChange={(next) => {
            useMapStore.getState().setTrafficEnabled(next);
            persist({ trafficEnabled: next });
          }}
        />
      </Section>

      {/* Routing */}
      <Section title="Directions" palette={palette}>
        <Text style={[styles.label, { color: palette.text }]}>Default travel mode</Text>
        <Segmented
          palette={palette}
          options={MODE_OPTIONS}
          value={routeOptions.mode}
          onChange={(id) => {
            useMapStore.getState().setTravelMode(id);
            persist({
              defaultTravelMode: id,
              avoidTolls: useMapStore.getState().routeOptions.avoidTolls,
            });
          }}
        />
        {isSmallMoto ? (
          <Text style={[styles.hint, { color: palette.warning }]}>
            Motorcycles under 400cc are not allowed on Philippine expressways, so routes avoid tolls
            and highways automatically.
          </Text>
        ) : null}

        <SwitchRow
          palette={palette}
          title="Avoid tolls"
          hint={isSmallMoto ? 'Always on for Moto <400cc.' : 'Prefer free roads over expressways.'}
          value={isSmallMoto || routeOptions.avoidTolls}
          disabled={isSmallMoto}
          onChange={(next) => {
            useMapStore.getState().setRouteOptions({ avoidTolls: next });
            persist({ avoidTolls: next });
          }}
        />
        <SwitchRow
          palette={palette}
          title="Avoid ferries / RORO"
          hint="Skip sea crossings when a land route exists."
          value={routeOptions.avoidFerries}
          onChange={(next) => {
            useMapStore.getState().setRouteOptions({ avoidFerries: next });
            persist({ avoidFerries: next });
          }}
        />
      </Section>

      {/* Voice */}
      <Section title="Voice guidance" palette={palette}>
        <SwitchRow
          palette={palette}
          title="Spoken turn-by-turn directions"
          hint="Uses your device's offline text-to-speech voice."
          value={voiceEnabled}
          onChange={(next) => {
            useMapStore.getState().setVoiceEnabled(next);
            persist({ voiceEnabled: next });
          }}
        />

        <Text style={[styles.label, { color: palette.text }]}>Language</Text>
        <Segmented
          palette={palette}
          options={VOICE_OPTIONS}
          value={voiceLanguage}
          onChange={(id) => {
            useMapStore.getState().setVoiceLanguage(id);
            persist({ voiceLanguage: id });
          }}
        />

        <Pressable
          onPress={() =>
            void speakGuidance(
              voiceLanguage === 'tl'
                ? 'Sa 200 metro, lumiko pakanan sa EDSA.'
                : 'In 200 meters, turn right onto EDSA.',
              { enabled: true, language: voiceLanguage, urgent: true }
            )
          }
          accessibilityRole="button"
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: palette.accent, opacity: pressed ? 0.8 : 1 },
          ]}>
          <Text style={[styles.buttonText, { color: palette.accentText }]}>Test voice</Text>
        </Pressable>
        <Text style={[styles.hint, { color: palette.textSecondary }]}>
          Filipino voices come from your phone&apos;s text-to-speech settings. If you hear English,
          install a Filipino voice pack in your device&apos;s Text-to-speech options.
        </Text>
      </Section>

      {/* Attribution */}
      <Section title="Open-source attribution" palette={palette}>
        {ATTRIBUTIONS.map((item) => (
          <Pressable
            key={item.name}
            onPress={() => void Linking.openURL(item.url).catch(() => {})}
            accessibilityRole="link"
            style={({ pressed }) => [
              styles.attributionRow,
              { borderBottomColor: palette.border },
              pressed && styles.pressed,
            ]}>
            <Text style={[styles.label, { color: palette.text }]}>{item.name}</Text>
            <Text style={[styles.hint, { color: palette.textSecondary }]}>{item.detail}</Text>
          </Pressable>
        ))}
      </Section>
    </ScrollView>
  );
}

type Palette = ReturnType<typeof getMapUiPalette>;

function Section({
  title,
  palette,
  children,
}: {
  title: string;
  palette: Palette;
  children: ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>{title}</Text>
      <View style={[styles.sectionBody, { backgroundColor: palette.surfaceMuted }]}>{children}</View>
    </View>
  );
}

function SwitchRow({
  palette,
  title,
  hint,
  value,
  onChange,
  disabled,
}: {
  palette: Palette;
  title: string;
  hint?: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.switchRow}>
      <View style={styles.switchCopy}>
        <Text style={[styles.label, { color: palette.text }]}>{title}</Text>
        {hint ? <Text style={[styles.hint, { color: palette.textSecondary }]}>{hint}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ false: palette.border, true: palette.accent }}
      />
    </View>
  );
}

function Segmented<T extends string>({
  palette,
  options,
  value,
  onChange,
}: {
  palette: Palette;
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <View style={styles.segmented}>
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Pressable
            key={option.id}
            onPress={() => onChange(option.id)}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={({ pressed }) => [
              styles.segment,
              {
                backgroundColor: selected ? palette.accent : palette.surface,
                borderColor: selected ? palette.accent : palette.border,
                opacity: pressed ? 0.8 : 1,
              },
            ]}>
            <Text
              style={[
                styles.segmentText,
                { color: selected ? palette.accentText : palette.text },
              ]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 18,
    paddingBottom: 40,
  },
  section: {
    gap: 8,
  },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  sectionBody: {
    borderRadius: 18,
    padding: 14,
    gap: 12,
  },
  label: {
    fontSize: 15,
    fontWeight: '700',
  },
  hint: {
    fontSize: 12,
    lineHeight: 17,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  switchCopy: {
    flex: 1,
    gap: 2,
  },
  segmented: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  segment: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    minHeight: 40,
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: 13,
    fontWeight: '700',
  },
  button: {
    minHeight: 46,
    borderRadius: 23,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  attributionRow: {
    paddingVertical: 8,
    gap: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  pressed: {
    opacity: 0.72,
  },
});
