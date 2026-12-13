import {
  isPersonality,
  isPersonalityIcon,
  personalityLimits,
  type MascotPersonalityId,
  type PersonalityOverrides,
  type PersonalityTuning,
} from "../../shared/mascotPersonalities.mts";

export type PersonalityEdits = Partial<
  Record<MascotPersonalityId, PersonalityTuning | null>
>;

// The settings API replaces the whole map. A reset removes just that preset.
export function applyPersonalityEdits(
  saved: PersonalityOverrides | undefined,
  edits: PersonalityEdits,
): PersonalityOverrides {
  const overrides = { ...saved };
  for (const [id, tuning] of Object.entries(edits)) {
    if (!isPersonality(id)) continue;
    if (tuning) overrides[id] = tuning;
    else delete overrides[id];
  }
  return overrides;
}

export function seconds(minutes: number) {
  return Math.round(minutes * 60);
}

export function validInterval(tuning: PersonalityTuning) {
  const [min, max] = tuning.pauseMinutes.map(seconds);
  const { minPauseSeconds, maxPauseSeconds } = personalityLimits;
  return min >= minPauseSeconds && max <= maxPauseSeconds && min <= max;
}

export function validCount(value: number, min: number, max: number) {
  return Number.isInteger(value) && value >= min && value <= max;
}

export function validSections(tuning: PersonalityTuning) {
  const { labelLength, maxSmallTalkLength, maxRecentCount } = personalityLimits;
  return {
    basic: Boolean(
      tuning.label.trim() &&
      tuning.label.length <= labelLength &&
      isPersonalityIcon(tuning.icon) &&
      tuning.voice.trim() &&
      tuning.reminder.trim(),
    ),
    social: Boolean(
      validInterval(tuning) && tuning.welcome.trim() && tuning.focus.trim(),
    ),
    rules:
      validCount(tuning.maxChars, 1, maxSmallTalkLength) &&
      validCount(tuning.recentCount, 0, maxRecentCount) &&
      [
        tuning.lengthGuide,
        tuning.repeatGuide,
        ...Object.values(tuning.scenePrompts),
      ].every((value) => value.trim()),
  };
}

export function validTuning(tuning: PersonalityTuning) {
  return Object.values(validSections(tuning)).every(Boolean);
}
