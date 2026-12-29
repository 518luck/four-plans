import { useEffect, useState, type ReactNode } from "react";
import { errorFields, logger } from "../../shared/logger.ts";

type Source = { language: string; code: string };

export default function ChatCodeTokens({ language, code }: Source) {
  const [result, setResult] = useState<Source & { tokens: ReactNode[] }>();
  useEffect(() => {
    if (!code || /^(text|txt|plaintext)$/i.test(language)) return;
    let active = true;
    void import("./chatHighlight")
      .then(({ highlight }) => highlight(language, code))
      .then(
        (tokens) => {
          if (active && tokens) setResult({ language, code, tokens });
        },
        (error) => {
          if (active)
            logger.warn({
              event: "chat.code_highlight_failed",
              ...errorFields(error, [code, language]),
            });
        },
      );
    return () => {
      active = false;
    };
  }, [language, code]);
  return result?.language === language && result.code === code
    ? result.tokens
    : code;
}
