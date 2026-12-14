import * as Speech from 'expo-speech';
import { Platform } from 'react-native';
import type { VoiceLanguage } from '@/types/map';

const cachedVoiceId: Partial<Record<VoiceLanguage, string | null>> = {};
let hasSpoken = false;

function hasWebSpeechSupport(): boolean {
  if (Platform.OS !== 'web') return true;
  return typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis;
}

function getSpeechLanguageTag(language: VoiceLanguage): string {
  // On Android, expo-speech uses `Locale.Builder().setLanguage(it)`, which rejects
  // region-qualified BCP-47 tags like `en-PH`/`fil-PH` with `IllformedLocaleException`.
  if (Platform.OS === 'android') {
    return language === 'tl' ? 'fil' : 'en';
  }
  return language === 'tl' ? 'fil-PH' : 'en-PH';
}

async function resolveVoiceIdentifier(language: VoiceLanguage): Promise<string | undefined> {
  // On Android, passing `options.voice` makes expo-speech dereference `textToSpeech.voices`,
  // which can throw a native `NullPointerException: getVoices(...) must not be null` on
  // Android 17 / unbound TTS engines inside an unawaited `ExponentSpeech.speak` promise.
  if (Platform.OS === 'android') {
    return undefined;
  }
  if (language in cachedVoiceId) {
    return cachedVoiceId[language] ?? undefined;
  }
  if (!hasWebSpeechSupport()) {
    cachedVoiceId[language] = null;
    return undefined;
  }

  try {
    const voices = await Speech.getAvailableVoicesAsync();
    if (!Array.isArray(voices)) {
      cachedVoiceId[language] = null;
      return undefined;
    }
    const preferredTags =
      language === 'tl'
        ? ['fil-ph', 'tl-ph', 'fil', 'tl', 'en-ph']
        : ['en-ph', 'en-us', 'en-gb', 'en'];

    for (const tag of preferredTags) {
      const match = voices.find((v) => v.language?.toLowerCase().startsWith(tag));
      if (match?.identifier) {
        cachedVoiceId[language] = match.identifier;
        return match.identifier;
      }
    }
  } catch {
    // Some browsers/devices throw before voices hydrate; fall back to language tag
  }

  cachedVoiceId[language] = null;
  return undefined;
}

async function safeStopSpeech(): Promise<void> {
  try {
    await Speech.stop();
  } catch {
    // Ignore when TTS engine is not bound yet or unavailable
  }
}

export interface SpeakGuidanceOptions {
  enabled: boolean;
  language: VoiceLanguage;
  urgent?: boolean;
}

/**
 * Speaks a turn-by-turn guidance cue using `expo-speech`.
 * - Respects mute (`enabled === false`)
 * - Interrupts stale speech before urgent cues (`urgent: true`)
 * - Safe no-op on Web browsers without `speechSynthesis` and degrades silently if Android TTS is unbound
 */
export async function speakGuidance(
  text: string,
  options: SpeakGuidanceOptions
): Promise<void> {
  const trimmed = text.trim();
  if (!options.enabled || !trimmed || !hasWebSpeechSupport()) {
    return;
  }

  try {
    if (hasSpoken) {
      if (options.urgent) {
        await safeStopSpeech();
      } else {
        let speaking = false;
        try {
          speaking = await Speech.isSpeakingAsync();
        } catch {
          speaking = false;
        }
        if (speaking) {
          await safeStopSpeech();
        }
      }
    }

    const voice = await resolveVoiceIdentifier(options.language);
    const languageTag = getSpeechLanguageTag(options.language);

    const speechOptions: Speech.SpeechOptions = {
      language: languageTag,
      rate: options.language === 'tl' ? 0.96 : 1.0,
      pitch: 1.0,
      onError: () => {},
    };
    if (voice) {
      speechOptions.voice = voice;
    }

    hasSpoken = true;
    const maybePromise = Speech.speak(trimmed, speechOptions) as unknown;
    if (
      maybePromise != null &&
      typeof (maybePromise as Promise<unknown>).catch === 'function'
    ) {
      void (maybePromise as Promise<unknown>).catch(() => {});
    }
  } catch {
    // Never crash active navigation if TTS is temporarily busy/unavailable
  }
}

export async function stopGuidance(): Promise<void> {
  if (!hasWebSpeechSupport() || !hasSpoken) return;
  hasSpoken = false;
  await safeStopSpeech();
}
