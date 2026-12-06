import type { AiChatRole } from "../../shared/contracts";

export default function AiChatRoleOptions({
  roles,
}: {
  roles: AiChatRole[] | null;
}) {
  return roles?.map(({ id, name }) => (
    <option key={id} value={id}>
      {name}
    </option>
  ));
}
