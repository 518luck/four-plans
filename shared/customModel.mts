import type { QuitAdviceModelOption } from "./contracts";
import { modelKind } from "./modelCatalog.mts";

export const imageDimensions = [2048, 1024, 768] as const;

export function customModelError(
  model: QuitAdviceModelOption,
): { field: keyof QuitAdviceModelOption; message: string } | undefined {
  const {
    id,
    label,
    contextWindow,
    maxOutputTokens,
    maxImageDimension,
    compactionThreshold,
  } = model;
  if (typeof id !== "string" || !id)
    return { field: "id", message: "请填写模型 ID" };
  if (id.length > 256 || /[\s\p{Cc}]/u.test(id))
    return {
      field: "id",
      message: "模型 ID 最多 256 个字符，不能包含空格或控制字符",
    };
  if (modelKind(model) !== "text")
    return { field: "id", message: "请填写文本模型的 ID" };
  if (
    label !== undefined &&
    (typeof label !== "string" || label.length > 256 || /\p{Cc}/u.test(label))
  )
    return {
      field: "label",
      message: "显示名称最多 256 个字符，不能包含控制字符",
    };
  for (const [field, name] of [
    ["contextWindow", "上下文窗口"],
    ["maxOutputTokens", "最大输出"],
    ["maxImages", "每次请求的图片数"],
    ["compactionThreshold", "压缩阈值"],
  ] as const) {
    const value = model[field];
    if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0))
      return { field, message: name + "须为正整数" };
  }
  if (
    maxImageDimension !== undefined &&
    !imageDimensions.includes(maxImageDimension)
  )
    return { field: "maxImageDimension", message: "请选择有效的图片尺寸" };
  if (contextWindow && maxOutputTokens && maxOutputTokens > contextWindow)
    return { field: "maxOutputTokens", message: "最大输出不能超过上下文窗口" };
  if (
    contextWindow &&
    compactionThreshold &&
    compactionThreshold >= contextWindow
  )
    return {
      field: "compactionThreshold",
      message: "压缩阈值须小于上下文窗口",
    };
}
