import type { QuitAdviceModelOption } from "./contracts";

type CatalogProvider = {
  id: string;
  protocol: string;
  baseUrl: string;
  models: readonly QuitAdviceModelOption[];
};
export const DOUBAO_SPEECH_ID = "doubao-voice";
export const DOUBAO_SPEECH_ORIGIN = "https://voice.cn-beijing.volces.com";
export type NativeSpeechApi = "doubao" | "minimax" | "qwen";

export function nativeSpeechApi(
  provider: Pick<CatalogProvider, "id" | "baseUrl">,
): NativeSpeechApi | undefined {
  const origin = URL.parse(provider.baseUrl)?.origin;
  if (provider.id === DOUBAO_SPEECH_ID && origin === DOUBAO_SPEECH_ORIGIN)
    return "doubao";
  if (
    provider.id === "minimax" &&
    [
      "https://api.minimax.cn",
      "https://api.minimaxi.com",
      "https://api.minimax.io",
    ].includes(origin ?? "")
  )
    return "minimax";
  if (provider.id === "qwen" && origin === "https://dashscope.aliyuncs.com")
    return "qwen";
}

const classicVoices = ["alloy", "echo", "fable", "onyx", "nova", "shimmer"];
const cosyVoice = "FunAudioLLM/CosyVoice2-0.5B";
const minimaxVoices = {
  "Chinese (Mandarin)_Warm_Bestie": "温暖闺蜜",
  "Chinese (Mandarin)_Gentleman": "温润男声",
  "female-tianmei": "甜美女声",
  "male-qn-qingse": "青涩青年",
  "female-chengshu": "成熟女声",
  "Chinese (Mandarin)_Male_Announcer": "播报男声",
};

type SpeechPreset = {
  provider: string;
  id: string;
  voices: string[] | Record<string, string>;
  maxCharacters?: number;
  nativeApi?: NativeSpeechApi;
};

const speechPresets: readonly SpeechPreset[] = [
  {
    provider: DOUBAO_SPEECH_ID,
    id: "doubao-seed-tts-3.0",
    nativeApi: "doubao",
    voices: {
      multi_female_tuanzi_v3_uranus_bigtts: "团子 3.0",
      multi_male_taocheng_v3_uranus_bigtts: "小天 3.0",
      multi_male_m191_v3_uranus_bigtts: "云舟 3.0",
      multi_male_jamie_v3_uranus_bigtts: "Jamie 3.0",
    },
  },
  {
    provider: "minimax",
    id: "speech-2.8-turbo",
    nativeApi: "minimax",
    maxCharacters: 3000,
    voices: minimaxVoices,
  },
  {
    provider: "minimax",
    id: "speech-2.8-hd",
    nativeApi: "minimax",
    maxCharacters: 3000,
    voices: minimaxVoices,
  },
  {
    provider: "qwen",
    id: "qwen3-tts-flash",
    nativeApi: "qwen",
    maxCharacters: 600,
    voices: {
      Cherry: "芊悦",
      Serena: "苏瑶",
      Moon: "月白",
      Vivian: "十三",
      Dylan: "北京 · 晓东",
      Rocky: "粤语 · 阿强",
      Kiki: "粤语 · 阿清",
    },
  },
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
    speechPresets.some((preset) => preset.id === model.id) ||
    /^speech-\d[^\s/]*-(hd|turbo)$/i.test(model.id) ||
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

export function speechModels(provider: CatalogProvider) {
  if (provider.protocol !== "openai") return [];
  const models = new Map<string, QuitAdviceModelOption & { builtIn: boolean }>();
  const api = nativeSpeechApi(provider);
  for (const preset of speechPresets) {
    if (
      preset.provider === provider.id &&
      (!preset.nativeApi || preset.nativeApi === api)
    )
      models.set(preset.id, { id: preset.id, kind: "speech", builtIn: true });
  }
  for (const model of provider.models) {
    if (modelKind(model) === "speech")
      models.set(model.id, {
        ...model,
        builtIn: models.get(model.id)?.builtIn ?? false,
      });
  }
  return [...models.values()];
}

export function voicesFor(model: string) {
  const voices = speechPresets.find((preset) => preset.id === model)?.voices;
  if (!voices) return [];
  return Array.isArray(voices)
    ? voices.map((id) => ({
        id,
        label: id.startsWith(model + ":") ? id.slice(model.length + 1) : id,
      }))
    : Object.entries(voices).map(([id, label]) => ({ id, label }));
}

export function speechCharacterLimit(model?: string) {
  return (
    speechPresets.find((preset) => preset.id === model)?.maxCharacters ?? 4096
  );
}
