import type { QuitAdviceModelOption } from "./contracts";

type CatalogProvider = {
  id: string;
  protocol: string;
  models: readonly QuitAdviceModelOption[];
};
const classicVoices = ["alloy", "echo", "fable", "onyx", "nova", "shimmer"];
const cosyVoice = "FunAudioLLM/CosyVoice2-0.5B";

export const speechPresets = [
  {
    provider: "openai",
    id: "gpt-4o-mini-tts",
    voices: [
      ...classicVoices,
      "ash",
      "ballad",
      "coral",
      "sage",
      "verse",
      "marin",
      "cedar",
    ],
  },
  { provider: "openai", id: "tts-1", voices: classicVoices },
  { provider: "openai", id: "tts-1-hd", voices: classicVoices },
  {
    provider: "glm",
    id: "glm-tts",
    maxCharacters: 1024,
    voices: [
      "tongtong",
      "chuichui",
      "xiaochen",
      "jam",
      "kazi",
      "douji",
      "luodo",
    ],
  },
  {
    provider: "stepfun",
    id: "stepaudio-3-tts",
    maxCharacters: 1000,
    voices: ["zixinnansheng"],
  },
  {
    provider: "stepfun",
    id: "step-tts-2",
    maxCharacters: 1000,
    voices: [
      "cixingnansheng",
      "wenrounvsheng",
      "wenrounansheng",
      "yuanqishaonv",
    ],
  },
  {
    provider: "siliconflow",
    id: cosyVoice,
    voices: [
      "alex",
      "anna",
      "bella",
      "benjamin",
      "charles",
      "claire",
      "david",
      "diana",
    ].map((name) => cosyVoice + ":" + name),
  },
];

export function modelKind(model: QuitAdviceModelOption) {
  if (model.kind) return model.kind;
  if (
    /(?:^|[-_/])(ttsd?\d*|indextts\d*|cosyvoice\d*|kokoro|fish-speech|gpt-sovits)(?:$|[./_-])/i.test(
      model.id,
    )
  )
    return "speech";
  if (
    /(?:^|[-_/])(whisper|transcribe|embeddings?|rerank|asr|sensevoicesmall|realtime)(?:$|[-_/])/i.test(
      model.id,
    )
  )
    return "other";
  return "text";
}

export function speechModels(
  provider: CatalogProvider,
): QuitAdviceModelOption[] {
  if (provider.protocol !== "openai") return [];
  const models = new Map<string, QuitAdviceModelOption>();
  for (const preset of speechPresets) {
    if (preset.provider === provider.id)
      models.set(preset.id, { id: preset.id, kind: "speech" });
  }
  for (const model of provider.models) {
    if (modelKind(model) === "speech") models.set(model.id, model);
  }
  return [...models.values()];
}

export function voicesFor(model: string) {
  return speechPresets.find((preset) => preset.id === model)?.voices ?? [];
}

export function speechCharacterLimit(model?: string) {
  return (
    speechPresets.find((preset) => preset.id === model)?.maxCharacters ?? 4096
  );
}
