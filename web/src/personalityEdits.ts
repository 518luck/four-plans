import {
  isPersonality,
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

export function validTuning(tuning: PersonalityTuning) {
  return (
    validInterval(tuning) &&
    [tuning.voice, tuning.welcome, tuning.focus, tuning.reminder].every(
      (value) => value.trim(),
    )
  );
}
