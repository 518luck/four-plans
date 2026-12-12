import { NativeSelectOption } from "@/components/ui/native-select";
import type { AiChatRole } from "../../shared/contracts";
import { chatRoleOptions } from "./aiChatRoles";

export default function AiChatRoleOptions({
  roles,
  selected,
}: {
  roles: AiChatRole[] | null;
  selected: string | undefined;
}) {
  return chatRoleOptions(roles ?? [], selected).map(({ id, name, enabled }) => (
    <NativeSelectOption key={id} value={id} disabled={!enabled}>
      {name}
    </NativeSelectOption>
  ));
}
