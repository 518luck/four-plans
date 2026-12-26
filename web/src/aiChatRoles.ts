import type { AiChatRole } from "../../shared/contracts";

export function chatRoleOptions(roles: AiChatRole[], selected?: string) {
  return roles
    .filter(({ id, enabled }) => enabled || id === selected)
    .map(({ id, name, enabled }) => ({
      value: id,
      label: enabled ? name : `${name}（已停用）`,
      disabled: !enabled,
    }));
}

type RoleOption = ReturnType<typeof chatRoleOptions>[number];

export function roleMentionAt(
  text: string,
  end: number,
  options: RoleOption[],
) {
  const query = text
    .slice(0, end)
    .match(/(?:^|[\s，。！？、；：（])[@＠]([^@＠\r\n]*)$/u)?.[1];
  if (query === undefined) return;
  const normalized = query.toLowerCase();
  const matches = options
    .filter(
      ({ label, disabled }) =>
        !disabled && label.toLowerCase().includes(normalized),
    )
    .sort((a, b) => Number(b.label === query) - Number(a.label === query));
  if (matches.length) return { start: end - query.length - 1, end, matches };
}

// A pasted or fully typed prefix can bypass the picker. Only consume a whole
// enabled name, never a substring of the user's question or an email address.
export function leadingRoleMention(text: string, options: RoleOption[]) {
  const prefix = text.trimStart();
  if (!/^[@＠]/u.test(prefix)) return;
  const body = prefix.slice(1);
  const role = options
    .filter(
      ({ label, disabled }) =>
        !disabled &&
        body.startsWith(label) &&
        /^(?:$|[\s，,：:])/u.test(body.slice(label.length)),
    )
    .sort((a, b) => b.label.length - a.label.length)[0];
  if (!role) return;
  return {
    persona: role.value,
    content: body
      .slice(role.label.length)
      .replace(/^[，,：:]/u, "")
      .trim(),
  };
}
