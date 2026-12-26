const hidden = "[REDACTED]";

// 错误响应可以回显原始请求。保留 error、message、type、code、请求编号等诊断字段。
const privateField =
  /^(?:(?:x[-_])?(?:api[-_]?key|authorization|cookie|set[-_]?cookie|password|passphrase|(?:access|refresh|auth|id|session)?[-_]?token|(?:client[-_]?)?secret|private[-_]?key|signature)|headers|webhook(?:[-_]?url)?|session[-_]?id|e[-_]?mail|phone(?:[-_]?number)?|mobile|user[-_]?(?:name|id)|address|latitude|longitude|prompt|messages|content|body|inputs?|attachments?|files?|commands?|log|sql|bindings|audio|reasoning[_-]?content|thinking|image[_-]?url|sign)$/i;

function redactPartialFields(text: string) {
  const fields = /"([\w-]+)"\s*:\s*(?=["[{\d.-])/g;
  // 字符串里的括号不参与配对。末尾可能只收到转义符的一半。
  const tokens =
    /"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)|[[\]{}]|[-\d.]+(?:[eE][+-]?\d+)?/g;
  let safe = "";
  let from = 0;
  for (let field; (field = fields.exec(text));) {
    if (!privateField.test(field[1])) continue;
    safe += text.slice(from, fields.lastIndex) + JSON.stringify(hidden);
    tokens.lastIndex = fields.lastIndex;
    let depth = 0;
    for (let token; (token = tokens.exec(text));) {
      const [part] = token;
      if (part === "{" || part === "[") depth++;
      if (part === "}" || part === "]") depth--;
      if (!depth) break;
    }
    if (depth) return safe;
    from = fields.lastIndex = tokens.lastIndex;
  }
  return safe + text.slice(from);
}

function redactText(text: string, secrets: readonly string[]) {
  for (const secret of secrets) {
    // 一两个字的普通输入不能抹掉单词、状态码或堆栈行号。
    if (text === secret) return hidden;
    if (secret.length > 3) text = text.replaceAll(secret, hidden);
    else
      text = text
        .replaceAll('"' + secret + '"', '"[REDACTED]"')
        .replaceAll("'" + secret + "'", "'[REDACTED]'");
  }
  // D1 异常中 SQL 可能带有插入的数据。保留表名、列名和出错描述。
  if (
    /\b(?:D1_ERROR|SQLITE_\w+|SELECT .+ FROM |INSERT INTO |UPDATE .+ SET )/i.test(
      text,
    )
  )
    text = text.replace(/'(?:''|[^'])*'/g, "'[REDACTED]'");

  return (
    // 截断或拼接的 JSON 无法整体解析。敏感数组和对象遮到配对的括号，未闭合时遮到末尾。
    redactPartialFields(text)
      .replace(
        /((?:Parse|Lexical) error on line \d+[^\n]*\n)[^\n]+(?=\n-*\^)/g,
        "$1[REDACTED]",
      )
      .replace(/\b((?:set-)?cookie\s*:\s*)[^\r\n]+/gi, "$1[REDACTED]")
      .replace(
        /(\bauthorization\s*[:=]\s*(?:basic|bearer)\s+|\bbearer\s+)[\w~+\/=-]+(?:\.[\w~+\/=-]+)*/gi,
        "$1[REDACTED]",
      )
      .replace(
        /(\b(?:authorization|(?:x[-_])?api[ _-]?key|password|(?:access|refresh|auth|session)?[-_]?token|(?:client[-_]?)?secret|signature|cookie)|密码|密钥|验证码)([ \t]*[:=：][ \t]*)(?!(?:basic|bearer) )(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s"',;&}，。]+)/gi,
        "$1$2[REDACTED]",
      )
      .replace(/\b(?:sk-[\w-]{6,}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g, hidden)
      .replace(/(?:https?|wss?):\/\/[^\s"'<>)]*/gi, (url) =>
        url
          .replace(/\/\/[^/]*@/, "//[REDACTED]@")
          .replace(/(\/(?:web)?hooks?\/).*/i, "$1[REDACTED]")
          .replace(/[?#].*/, "?[REDACTED]"),
      )
      .replace(/\b[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b(?!:\d)/gi, hidden)
      .replace(/(?<!\d)(?:\+?86[- ]?)?1[3-9]\d{9}(?!\d)/g, hidden)
      .replace(/(?:\/(?:Users|home)\/|[A-Z]:\\Users\\)[^\s"')]+/gi, hidden)
  );
}

export function redactLogText(
  text: string,
  secrets: readonly string[] = [],
): string {
  const values = [...new Set(secrets.filter(Boolean))].sort(
    (a, b) => b.length - a.length,
  );
  const structured = values.filter((s) => s.length > 3 && /[[{]/.test(s));
  const bodies = new Set(structured.filter((s) => /^[[{]/.test(s)));
  function clean(value: string): string {
    // JSON.parse 有时回显多行原文，需在提取内嵌 JSON 之前遮盖。
    value = value.replace(
      /(Unexpected token )'[^\n]*?'[, ]+[\s\S]*?( is not valid JSON)/gi,
      "$1[REDACTED]$2",
    );
    // SDK 也会把整个错误对象附加在它自己的错误消息后面。
    const start = value.search(/\{|\[\s*["{[]/);
    const end = value.lastIndexOf(value[start] === "{" ? "}" : "]");
    if (start >= 0 && end > start) {
      try {
        const original = value.slice(start, end + 1);
        // 正文可能跨过 JSON 的边界，拆成前后缀后就匹配不到完整原文了。
        if (
          values.includes(original) ||
          structured.some((s) => value.includes(s) && !original.includes(s))
        )
          return redactText(value, values);
        let changed = false;
        const json = JSON.stringify(JSON.parse(original), function (key, item) {
          const safe =
            privateField.test(key) ||
            // 网关可能把提交的 JSON 当作嵌套对象回显，先比对整个请求体。
            (bodies.size > 0 &&
              item !== null &&
              typeof item === "object" &&
              bodies.has(JSON.stringify(item))) ||
            (key === "text" && ("role" in this || "user_id" in this))
              ? hidden
              : typeof item === "string"
                ? clean(item)
                : item;
          if (safe !== item) changed = true;
          return safe;
        });
        return (
          redactText(value.slice(0, start), values) +
          (changed ? json : original) +
          redactText(value.slice(end + 1), values)
        );
      } catch {
        // 响应也可能是纯文本或不完整的 JSON。
      }
    }
    return redactText(value, values);
  }
  return clean(text);
}
