import type {
  ChatCompactionSettings,
  QuitAdviceModelOption,
} from "./contracts";

export function modelWindow(spec?: QuitAdviceModelOption) {
  const contextWindow = spec?.contextWindow ?? spec?.catalogContextWindow;
  return {
    contextWindow,
    catalogWindow: !spec?.contextWindow && !!spec?.catalogContextWindow,
    inputTokenLimit: spec?.inputTokenLimit,
  };
}

export const DEFAULT_COMPACTION_SETTINGS = {
  enabled: true,
  reserveTokens: 16384,
  keepRecentTokens: 20000,
};

// A separate input limit can constrain the request without changing the advertised context window.
export function compactionPlan(
  spec: QuitAdviceModelOption | undefined,
  defaults: ChatCompactionSettings,
) {
  const { contextWindow, inputTokenLimit } = modelWindow(spec);
  const limit = Math.min(
    contextWindow ?? Infinity,
    inputTokenLimit ?? Infinity,
  );
  const custom = spec?.compactionThreshold;
  if (!Number.isFinite(limit)) {
    // An explicit trigger need not imply a known request budget.
    if (custom === undefined) return;
    return { limit: undefined, settings: defaults, threshold: custom };
  }

  // Small windows must also leave space for the request and the summary.
  const settings = {
    ...defaults,
    reserveTokens: Math.min(defaults.reserveTokens, Math.ceil(limit / 4)),
    keepRecentTokens: Math.min(
      defaults.keepRecentTokens,
      Math.floor(limit / 2),
    ),
  };
  return {
    limit,
    settings,
    threshold: Math.min(custom ?? Infinity, limit - settings.reserveTokens),
  };
}
