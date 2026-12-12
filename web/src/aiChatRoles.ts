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
