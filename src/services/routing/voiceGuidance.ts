import * as Speech from 'expo-speech';
import { Platform } from 'react-native';
import type { VoiceLanguage } from '@/types/map';

const cachedVoiceId: Partial<Record<VoiceLanguage, string | null>> = {};

function hasWebSpeechSupport(): boolean {
  if (Platform.OS !== 'web') return true;
  return typeof globalThis !== 'undefined' && 'speechSynthesis' in globalThis;
}

async function resolveVoiceIdentifier(language: VoiceLanguage): Promise<string | undefined> {
  if (language in cachedVoiceId) {
    return cachedVoiceId[language] ?? undefined;
  }
  if (!hasWebSpeechSupport()) {
    cachedVoiceId[language] = null;
    return undefined;
  }

  try {
    const voices = await Speech.getAvailableVoicesAsync();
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
    // Some browsers/devices throw before voices hydrate; fall back to BCP-47 language tag
  }

  cachedVoiceId[language] = null;
  return undefined;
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
 * - Safe no-op on Web browsers without `speechSynthesis`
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
    if (options.urgent) {
      await Speech.stop();
    } else {
      const speaking = await Speech.isSpeakingAsync();
      if (speaking) {
        await Speech.stop();
      }
    }

    const voice = await resolveVoiceIdentifier(options.language);
    const bcp47 = options.language === 'tl' ? 'fil-PH' : 'en-PH';

    Speech.speak(trimmed, {
      language: bcp47,
      voice,
      rate: options.language === 'tl' ? 0.96 : 1.0,
      pitch: 1.0,
    });
  } catch {
    // Never crash active navigation if TTS is temporarily busy/unavailable
  }
}

export async function stopGuidance(): Promise<void> {
  if (!hasWebSpeechSupport()) return;
  try {
    await Speech.stop();
  } catch {
    // ignore
  }
}
