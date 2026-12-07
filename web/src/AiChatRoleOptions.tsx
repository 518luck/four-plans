import { NativeSelectOption } from "@/components/ui/native-select";
import type { AiChatRole } from "../../shared/contracts";

export default function AiChatRoleOptions({
  roles,
}: {
  roles: AiChatRole[] | null;
}) {
  return roles?.map(({ id, name }) => (
    <NativeSelectOption key={id} value={id}>
      {name}
    </NativeSelectOption>
  ));
}
