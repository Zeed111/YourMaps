import { useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { formatBytes, getMapUiPalette } from '@/components/map-ui';
import { MIN_FREE_DISK_BYTES, PACK_MANIFEST_URL } from '@/constants/config';
import { useResolvedMapTheme } from '@/hooks/use-resolved-map-theme';
import {
  cancelDownload,
  checkForUpdates,
  deletePacks,
  downloadPacks,
  getInstalledPackState,
  pauseDownload,
  resumeDownload,
  setLocalPmtilesFile,
  setRemotePmtilesUrl,
} from '@/services/packs';
import { useMapStore } from '@/store/useMapStore';
import type { PackManifest, PackProgressState } from '@/types/map';

async function confirmAsync(title: string, message: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    return typeof window !== 'undefined' ? window.confirm(`${title}\n\n${message}`) : false;
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: 'Delete', style: 'destructive', onPress: () => resolve(true) },
    ]);
  });
}

function statusLabel(state: PackProgressState): string {
  switch (state.status) {
    case 'not_installed':
      return 'Not installed';
    case 'checking':
      return 'Checking for updates…';
    case 'downloading':
      return `Downloading ${state.currentArtifact ?? 'pack'}…`;
    case 'paused':
      return 'Download paused';
    case 'verifying':
      return 'Verifying checksum…';
    case 'extracting':
      return `Extracting ${state.currentArtifact ?? 'pack'}…`;
    case 'installed':
      return 'Installed & ready offline';
    case 'error':
      return 'Something went wrong';
  }
}

export default function PacksScreen() {
  const theme = useResolvedMapTheme();
  const palette = getMapUiPalette(theme);
  const packState = useMapStore((state) => state.packState);

  const [manifest, setManifest] = useState<PackManifest | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [remoteUrl, setRemoteUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isWeb = Platform.OS === 'web';
  const isBusy =
    packState.status === 'downloading' ||
    packState.status === 'verifying' ||
    packState.status === 'extracting' ||
    packState.status === 'checking';

  const progress =
    packState.status === 'extracting'
      ? packState.extractProgress
      : packState.bytesTotal > 0
        ? Math.min(1, packState.bytesDownloaded / packState.bytesTotal)
        : 0;

  const lowDisk =
    packState.availableDiskBytes != null &&
    packState.availableDiskBytes > 0 &&
    packState.availableDiskBytes < MIN_FREE_DISK_BYTES;

  async function run(action: () => Promise<unknown>) {
    setLocalError(null);
    try {
      await action();
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : 'Operation failed.');
    }
  }

  async function ensureManifest(): Promise<PackManifest> {
    const loaded = manifest ?? (await checkForUpdates());
    setManifest(loaded);
    return loaded;
  }

  const handleCheckUpdates = () =>
    run(async () => {
      setManifest(await checkForUpdates());
    });

  const handleDownload = () =>
    run(async () => {
      const m = await ensureManifest();
      await downloadPacks(m);
    });

  const handleResume = () => run(async () => resumeDownload(manifest ?? undefined));
  const handlePause = () => run(async () => pauseDownload());
  const handleCancel = () => run(async () => cancelDownload());

  const handleDelete = () =>
    run(async () => {
      const ok = await confirmAsync(
        'Delete offline map?',
        'This removes the downloaded Philippines map, routing and search data from this device.'
      );
      if (ok) {
        await deletePacks();
        await getInstalledPackState();
      }
    });

  const handlePickFile = () => fileInputRef.current?.click();

  const handleUseRemoteUrl = () => {
    const trimmed = remoteUrl.trim();
    if (!trimmed) return;
    setLocalError(null);
    setRemotePmtilesUrl(trimmed);
  };

  const artifacts: { key: 'basemap' | 'valhalla' | 'search'; title: string; hint: string }[] = [
    { key: 'basemap', title: 'Basemap tiles', hint: 'Vector map for the whole Philippines' },
    { key: 'valhalla', title: 'Turn-by-turn routing', hint: 'Car · Motorcycle · Walk · Bike' },
    { key: 'search', title: 'Offline search', hint: 'Places, barangays & addresses' },
  ];

  return (
    <ScrollView
      style={{ backgroundColor: palette.surface }}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      showsVerticalScrollIndicator={false}>
      {/* Status card */}
      <View style={[styles.card, { backgroundColor: palette.surfaceMuted }]}>
        <Text style={[styles.cardTitle, { color: palette.text }]}>{statusLabel(packState)}</Text>
        <Text style={[styles.cardSub, { color: palette.textSecondary }]}>
          {packState.installedVersion
            ? `Installed version: ${packState.installedVersion}`
            : 'Free, open data from OpenStreetMap — no account needed.'}
          {packState.availableVersion && packState.availableVersion !== packState.installedVersion
            ? `\nUpdate available: ${packState.availableVersion}`
            : ''}
        </Text>

        {(isBusy || packState.status === 'paused') && packState.status !== 'checking' ? (
          <View style={styles.progressBlock}>
            <View style={[styles.progressTrack, { backgroundColor: palette.border }]}>
              <View
                style={[
                  styles.progressFill,
                  { backgroundColor: palette.accent, width: `${Math.round(progress * 100)}%` },
                ]}
              />
            </View>
            <Text style={[styles.progressText, { color: palette.textSecondary }]}>
              {packState.status === 'extracting'
                ? `${Math.round(progress * 100)}% extracted`
                : `${formatBytes(packState.bytesDownloaded)} of ${formatBytes(packState.bytesTotal)}`}
            </Text>
          </View>
        ) : null}

        {packState.availableDiskBytes != null && packState.availableDiskBytes > 0 ? (
          <Text
            style={[
              styles.diskText,
              { color: lowDisk ? palette.danger : palette.textSecondary },
            ]}>
            Free storage: {formatBytes(packState.availableDiskBytes)}
            {lowDisk
              ? ` — at least ${formatBytes(MIN_FREE_DISK_BYTES)} needed to install`
              : ''}
          </Text>
        ) : null}

        {manifest ? (
          <Text style={[styles.diskText, { color: palette.textSecondary }]}>
            Full pack: {formatBytes(manifest.totalDownloadBytes)} download ·{' '}
            {formatBytes(manifest.totalExtractedBytes)} on device
          </Text>
        ) : null}

        {packState.errorMessage || localError ? (
          <Text style={[styles.errorText, { color: palette.danger }]}>
            {localError ?? packState.errorMessage}
          </Text>
        ) : null}
      </View>

      {/* Artifact status */}
      <View style={styles.section}>
        <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>Included data</Text>
        {artifacts.map((item) => {
          const installed = Boolean(packState.installedPaths[item.key]);
          return (
            <View key={item.key} style={[styles.row, { borderBottomColor: palette.border }]}>
              <View style={styles.rowCopy}>
                <Text style={[styles.rowTitle, { color: palette.text }]}>{item.title}</Text>
                <Text style={[styles.rowHint, { color: palette.textSecondary }]}>{item.hint}</Text>
              </View>
              <View
                style={[
                  styles.badge,
                  { backgroundColor: installed ? palette.successSoft : palette.warningSoft },
                ]}>
                <Text
                  style={[
                    styles.badgeText,
                    { color: installed ? palette.success : palette.warning },
                  ]}>
                  {installed ? 'Ready' : isWeb && item.key !== 'basemap' ? 'Native only' : 'Missing'}
                </Text>
              </View>
            </View>
          );
        })}
      </View>

      {/* Actions */}
      <View style={styles.actions}>
        {!isWeb && (packState.status === 'not_installed' || packState.status === 'error') ? (
          <ActionButton
            label="Download Philippines Offline Map"
            primary
            palette={palette}
            onPress={() => void handleDownload()}
          />
        ) : null}

        {!isWeb && packState.status === 'downloading' ? (
          <View style={styles.rowButtons}>
            <ActionButton label="Pause" palette={palette} onPress={() => void handlePause()} />
            <ActionButton label="Cancel" danger palette={palette} onPress={() => void handleCancel()} />
          </View>
        ) : null}

        {!isWeb && packState.status === 'paused' ? (
          <View style={styles.rowButtons}>
            <ActionButton label="Resume" primary palette={palette} onPress={() => void handleResume()} />
            <ActionButton label="Cancel" danger palette={palette} onPress={() => void handleCancel()} />
          </View>
        ) : null}

        <ActionButton
          label="Check for updates"
          palette={palette}
          disabled={isBusy}
          onPress={() => void handleCheckUpdates()}
        />

        {!isWeb &&
        manifest &&
        packState.availableVersion &&
        packState.installedVersion &&
        packState.availableVersion !== packState.installedVersion &&
        !isBusy ? (
          <ActionButton
            label={`Update to ${packState.availableVersion}`}
            primary
            palette={palette}
            onPress={() => void handleDownload()}
          />
        ) : null}

        {(packState.status === 'installed' ||
          packState.status === 'paused' ||
          Object.keys(packState.installedPaths).length > 0) &&
        !isBusy ? (
          <ActionButton
            label="Delete offline data"
            danger
            palette={palette}
            onPress={() => void handleDelete()}
          />
        ) : null}
      </View>

      {/* Web-only: load local .pmtiles or stream a remote one */}
      {isWeb ? (
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: palette.textSecondary }]}>
            Web preview — load a map
          </Text>
          <Text style={[styles.rowHint, { color: palette.textSecondary }]}>
            Pick any Philippines .pmtiles file from your computer, or stream one from a URL.
            Offline routing and downloads are available in the iOS & Android app.
          </Text>

          {/* Hidden native file input (react-native-web renders to the DOM) */}
          <input
            ref={fileInputRef}
            type="file"
            accept=".pmtiles"
            style={{ display: 'none' }}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) {
                setLocalError(null);
                setLocalPmtilesFile(file);
              }
              event.target.value = '';
            }}
          />
          <ActionButton
            label="Choose local .pmtiles file"
            primary
            palette={palette}
            onPress={handlePickFile}
          />

          <TextInput
            value={remoteUrl}
            onChangeText={setRemoteUrl}
            placeholder={`https://…/ph_basemap.pmtiles`}
            placeholderTextColor={palette.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            style={[
              styles.input,
              { color: palette.text, backgroundColor: palette.surfaceMuted, borderColor: palette.border },
            ]}
          />
          <ActionButton
            label="Stream from URL"
            palette={palette}
            disabled={!remoteUrl.trim()}
            onPress={handleUseRemoteUrl}
          />
          <ActionButton
            label="Use hosted pack manifest"
            palette={palette}
            onPress={() =>
              void run(async () => {
                const m = await ensureManifest();
                await downloadPacks(m);
              })
            }
          />
          <Text style={[styles.rowHint, { color: palette.textSecondary }]}>
            Manifest: {PACK_MANIFEST_URL}
          </Text>
        </View>
      ) : null}
    </ScrollView>
  );
}

interface ActionButtonProps {
  label: string;
  palette: ReturnType<typeof getMapUiPalette>;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
  disabled?: boolean;
}

function ActionButton({ label, palette, onPress, primary, danger, disabled }: ActionButtonProps) {
  const backgroundColor = primary
    ? palette.accent
    : danger
      ? palette.dangerSoft
      : palette.surfaceMuted;
  const color = primary ? palette.accentText : danger ? palette.danger : palette.text;

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [
        styles.button,
        { backgroundColor, opacity: disabled ? 0.45 : pressed ? 0.78 : 1 },
      ]}>
      <Text style={[styles.buttonText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 16,
    paddingBottom: 40,
  },
  card: {
    borderRadius: 18,
    padding: 16,
    gap: 8,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  cardSub: {
    fontSize: 13,
    lineHeight: 19,
  },
  progressBlock: {
    gap: 6,
    marginTop: 4,
  },
  progressTrack: {
    height: 8,
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressFill: {
    height: 8,
    borderRadius: 4,
  },
  progressText: {
    fontSize: 12,
    fontWeight: '600',
  },
  diskText: {
    fontSize: 12,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 13,
    fontWeight: '600',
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 12,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  rowHint: {
    fontSize: 12,
    lineHeight: 17,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  actions: {
    gap: 10,
  },
  rowButtons: {
    flexDirection: 'row',
    gap: 10,
  },
  button: {
    flex: 1,
    minHeight: 48,
    borderRadius: 24,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
  },
  input: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
    fontSize: 14,
  },
});
