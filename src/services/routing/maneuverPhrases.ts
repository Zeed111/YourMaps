import type { ManeuverStep, ManeuverType, VoiceLanguage } from '@/types/map';

const TL_ORDINALS = [
  '',
  'unang',
  'pangalawang',
  'pangatlong',
  'pang-apat na',
  'panlimang',
  'pang-anim na',
];

const EN_ORDINALS = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];

function ordinal(n: number, language: VoiceLanguage): string {
  if (language === 'tl') {
    return TL_ORDINALS[n] ?? `ika-${n} na`;
  }
  return EN_ORDINALS[n] ?? `${n}th`;
}

export function formatDistanceShort(meters: number, language: VoiceLanguage = 'en'): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe < 1000) {
    const rounded = safe < 50 ? Math.max(5, Math.round(safe / 5) * 5) : Math.round(safe / 10) * 10;
    return `${rounded} m`;
  }
  const km = safe / 1000;
  const formatted = km >= 10 ? km.toFixed(0) : km.toFixed(1);
  return language === 'tl' ? `${formatted} km` : `${formatted} km`;
}

export function formatDistanceSpoken(meters: number, language: VoiceLanguage): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe < 1000) {
    const rounded = safe < 50 ? Math.max(10, Math.round(safe / 10) * 10) : Math.round(safe / 50) * 50;
    return language === 'tl' ? `${rounded} metro` : `${rounded} meters`;
  }
  const km = safe / 1000;
  const formatted = km >= 10 ? km.toFixed(0) : km.toFixed(1);
  return language === 'tl' ? `${formatted} kilometro` : `${formatted} kilometers`;
}

function primaryStreet(step: ManeuverStep): string {
  return step.streetNames.find((s) => s.trim().length > 0)?.trim() ?? '';
}

function actionPhrase(type: ManeuverType, street: string, exitCount: number | undefined, language: VoiceLanguage): string {
  const ontoEn = street ? ` onto ${street}` : '';
  const saTl = street ? ` sa ${street}` : '';
  const exitNum = exitCount && exitCount > 0 ? exitCount : 1;

  if (language === 'tl') {
    switch (type) {
      case 1:
      case 2:
      case 3:
        return `Magsimula${saTl}`;
      case 4:
      case 5:
      case 6:
        return 'Dumating ka na sa destinasyon';
      case 7:
      case 8:
        return `Dumiretso${saTl}`;
      case 9:
        return `Lumiko nang bahagya pakanan${saTl}`;
      case 10:
        return `Lumiko pakanan${saTl}`;
      case 11:
        return `Lumiko nang matalim pakanan${saTl}`;
      case 12:
        return `Mag-U-turn pakanan${saTl}`;
      case 13:
        return `Mag-U-turn pakaliwa${saTl}`;
      case 14:
        return `Lumiko nang matalim pakaliwa${saTl}`;
      case 15:
        return `Lumiko pakaliwa${saTl}`;
      case 16:
        return `Lumiko nang bahagya pakaliwa${saTl}`;
      case 17:
        return `Sumakay sa ramp${saTl}`;
      case 18:
        return `Kumuha ng kanang ramp${saTl}`;
      case 19:
        return `Kumuha ng kaliwang ramp${saTl}`;
      case 20:
        return `Lumabas sa kanan${saTl}`;
      case 21:
        return `Lumabas sa kaliwa${saTl}`;
      case 22:
        return `Magpatuloy nang diretso${saTl}`;
      case 23:
        return `Manatili sa kanan${saTl}`;
      case 24:
        return `Manatili sa kaliwa${saTl}`;
      case 25:
        return `Mag-merge${saTl}`;
      case 26:
        return `Pumasok sa rotonda at lumabas sa ${ordinal(exitNum, 'tl')} labasan${saTl}`;
      case 27:
        return `Lumabas sa rotonda${saTl}`;
      case 28:
        return `Sumakay sa ferry${saTl}`;
      case 29:
        return `Bumaba sa ferry${saTl}`;
      case 37:
        return `Mag-merge sa kanan${saTl}`;
      case 38:
        return `Mag-merge sa kaliwa${saTl}`;
      default:
        return `Magpatuloy${saTl}`;
    }
  }

  // English (`en`)
  switch (type) {
    case 1:
    case 2:
    case 3:
      return street ? `Head out on ${street}` : 'Start your route';
    case 4:
      return 'You have arrived at your destination';
    case 5:
      return 'Your destination is on the right';
    case 6:
      return 'Your destination is on the left';
    case 7:
    case 8:
      return `Continue${ontoEn}`;
    case 9:
      return `Bear right${ontoEn}`;
    case 10:
      return `Turn right${ontoEn}`;
    case 11:
      return `Make a sharp right${ontoEn}`;
    case 12:
      return `Make a right U-turn${ontoEn}`;
    case 13:
      return `Make a left U-turn${ontoEn}`;
    case 14:
      return `Make a sharp left${ontoEn}`;
    case 15:
      return `Turn left${ontoEn}`;
    case 16:
      return `Bear left${ontoEn}`;
    case 17:
      return `Take the ramp${ontoEn}`;
    case 18:
      return `Take the ramp on the right${ontoEn}`;
    case 19:
      return `Take the ramp on the left${ontoEn}`;
    case 20:
      return `Take the exit on the right${ontoEn}`;
    case 21:
      return `Take the exit on the left${ontoEn}`;
    case 22:
      return `Stay straight${ontoEn}`;
    case 23:
      return `Keep right${ontoEn}`;
    case 24:
      return `Keep left${ontoEn}`;
    case 25:
      return `Merge${ontoEn}`;
    case 26:
      return `Enter the roundabout and take the ${ordinal(exitNum, 'en')} exit${ontoEn}`;
    case 27:
      return `Exit the roundabout${ontoEn}`;
    case 28:
      return `Board the ferry${ontoEn}`;
    case 29:
      return `Exit the ferry${ontoEn}`;
    case 37:
      return `Merge right${ontoEn}`;
    case 38:
      return `Merge left${ontoEn}`;
    default:
      return `Continue${ontoEn}`;
  }
}

/**
 * Formats a concise visual banner instruction for the active maneuver card.
 */
export function formatManeuverBanner(step: ManeuverStep, language: VoiceLanguage): string {
  const street = primaryStreet(step);
  if (language === 'en' && step.instruction.trim()) {
    return step.instruction.trim();
  }
  return actionPhrase(step.type, street, step.roundaboutExitCount, language);
}

/**
 * Formats a natural spoken voice cue ahead of a maneuver.
 * - `distanceMeters <= 35`: Immediate ("Now, turn right..." / "Ngayon, lumiko pakanan...")
 * - `distanceMeters > 35`: Prepended with spoken distance ("In 200 meters, ..." / "Sa 200 metro, ...")
 */
export function formatSpokenManeuver(
  step: ManeuverStep,
  distanceMeters: number,
  language: VoiceLanguage
): string {
  const street = primaryStreet(step);
  const isArrival = step.type === 4 || step.type === 5 || step.type === 6;

  if (isArrival && distanceMeters <= 40) {
    return actionPhrase(step.type, street, step.roundaboutExitCount, language);
  }

  const baseAction =
    language === 'en' && step.verbalPreTransition.trim()
      ? step.verbalPreTransition.trim()
      : actionPhrase(step.type, street, step.roundaboutExitCount, language);

  if (distanceMeters <= 35) {
    return language === 'tl' ? `Ngayon, ${lowerFirst(baseAction)}` : baseAction;
  }

  const distText = formatDistanceSpoken(distanceMeters, language);
  return language === 'tl'
    ? `Sa ${distText}, ${lowerFirst(baseAction)}`
    : `In ${distText}, ${lowerFirst(baseAction)}`;
}

/**
 * Formats a brief post-turn reassurance cue (e.g., "Continue for 1.2 kilometers").
 */
export function formatPostTurnCue(step: ManeuverStep, language: VoiceLanguage): string {
  if (step.lengthMeters < 400) return '';
  const dist = formatDistanceSpoken(step.lengthMeters, language);
  const street = primaryStreet(step);
  if (language === 'tl') {
    return street ? `Magpatuloy sa ${street} nang ${dist}` : `Magpatuloy nang ${dist}`;
  }
  return street ? `Continue on ${street} for ${dist}` : `Continue for ${dist}`;
}

export function formatReroutingCue(language: VoiceLanguage): string {
  return language === 'tl' ? 'Naghahanap ng bagong ruta' : 'Rerouting';
}

function lowerFirst(str: string): string {
  if (!str) return str;
  // Preserve uppercase acronyms like EDSA, NLEX, SLEX, BGC
  if (str.length >= 2 && str[0] === str[0].toUpperCase() && str[1] === str[1].toUpperCase()) {
    return str;
  }
  return str[0].toLowerCase() + str.slice(1);
}
