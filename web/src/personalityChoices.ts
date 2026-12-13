import {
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
  Sun,
  Telescope,
  Zap,
  type LucideIcon,
} from "lucide-react";
import {
  isPersonality,
  personalities,
  type MascotPersonalityId,
} from "../../shared/mascotPersonalities.mts";

const personalityIcons: Record<MascotPersonalityId, LucideIcon> = {
  easygoing: Leaf,
  chatty: MessagesSquare,
  quiet: Moon,
  cheerful: Sun,
  playful: Laugh,
  curious: Telescope,
  energetic: Flame,
  gentle: Heart,
  listener: Ear,
  rational: Scale,
  direct: Zap,
  dry: Glasses,
  dreamy: Feather,
  shy: Coffee,
};

export const personalityChoices = Object.keys(personalities)
  .filter(isPersonality)
  .map((value) => ({
    value,
    label: personalities[value].label,
    Icon: personalityIcons[value],
  }));
