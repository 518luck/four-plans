import archives from "../office/vendor.json";
import { unpackSkill } from "./skillPackage";

export function officePackage(name: string) {
  const { markdown, files } = unpackSkill(
    Uint8Array.fromBase64(archives[name as keyof typeof archives]),
  );
  return { markdown, files };
}
