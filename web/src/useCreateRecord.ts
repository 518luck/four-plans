import { useRef } from "react";
import { ApiError, jsonBody, request } from "./api";

// 响应丢失时保留这次提交的编号。只有确认结果后，下一笔才用新编号。
export function useCreateRecord() {
  const pending = useRef<string | null>(null);
  return async (path: string, fields: object) => {
    const requestId = (pending.current ??= crypto
      .randomUUID()
      .replaceAll("-", ""));
    try {
      await request<void>(path, {
        method: "POST",
        body: jsonBody({ ...fields, requestId }),
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409)
        pending.current = null;
      throw error;
    }
    pending.current = null;
  };
}
