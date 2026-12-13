import {
  Cloud,
  Coffee,
  Ear,
  Feather,
  Flame,
  Glasses,
  Heart,
  Laugh,
  Leaf,
  MessagesSquare,
  Moon,
  Scale,
  Star,
  Sun,
  Telescope,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  isPersonality,
  isPersonalityIcon,
  personalities,
  personalityIconLabels,
  personalityTuning,
  type PersonalityIcon,
  type PersonalityOverrides,
} from "../../shared/mascotPersonalities.mts";

export const personalityIcons: Record<PersonalityIcon, LucideIcon> = {
  leaf: Leaf,
  messages: MessagesSquare,
  moon: Moon,
  sun: Sun,
  laugh: Laugh,
  telescope: Telescope,
  flame: Flame,
  heart: Heart,
  ear: Ear,
  scale: Scale,
  zap: Zap,
  glasses: Glasses,
  feather: Feather,
  coffee: Coffee,
  star: Star,
  cloud: Cloud,
};

export const iconChoices = Object.keys(personalityIconLabels)
  .filter(isPersonalityIcon)
  .map((value) => ({
    value,
    label: personalityIconLabels[value],
    Icon: personalityIcons[value],
  }));

const ids = Object.keys(personalities).filter(isPersonality);

export function personalityChoices(overrides?: PersonalityOverrides) {
  return ids.map((value) => {
    const { label, icon, voice, proactive } = personalityTuning(
      value,
      overrides,
    );
    return { value, label, Icon: personalityIcons[icon], voice, proactive };
  });
}
