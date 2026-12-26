import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { CloudOff, Cloud, Cpu, Database, RotateCw } from "lucide-react";
import { ApiError, request } from "./api";
import "./resources.css";

type ResourceUsage = {
  memory: {
    usedBytes: number | null;
    limitBytes?: number;
  };
  storage: { usedBytes: number | null };
  cloudflareConnected: boolean;
};
function bytes(value: number | null | undefined) {
  if (value === null || value === undefined) return "—";
  const units = ["B", "KiB", "MiB", "GiB"];
  const exponent = Math.min(
    3,
    value > 0 ? Math.floor(Math.log(value) / Math.log(1024)) : 0,
  );
  return `${(value / 1024 ** exponent).toFixed(exponent ? 1 : 0)} ${units[exponent]}`;
}

export default function ResourcePanel({
  onUnauthorized,
}: {
  onUnauthorized: () => void;
}) {
  const [usage, setUsage] = useState<ResourceUsage | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">(
    "loading",
  );
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    const load = async () => {
      if (pending || document.hidden) return;
      pending = true;
      setStatus("loading");
      try {
        const result = await request<ResourceUsage>("/api/resources", {
          signal: controller.signal,
          timeoutMs: 8000,
        });
        if (!controller.signal.aborted) {
          setUsage(result);
          setStatus("ready");
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setStatus("failed");
      } finally {
        pending = false;
      }
    };
    void load();
    const interval = window.setInterval(() => void load(), 30000);
    const visible = () => void load();
    document.addEventListener("visibilitychange", visible);
    return () => {
      controller.abort();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [onUnauthorized, refresh]);
  const loading = status === "loading";
  const connected = status === "ready" && usage?.cloudflareConnected;
  return (
    <section className="resource-panel" aria-label="资源用量">
      <header>
        <strong>资源用量</strong>
        <span>Cloudflare</span>
        <Button
          variant="ghost"
          type="button"
          disabled={loading}
          aria-label="刷新资源用量"
          title="刷新资源用量"
          onClick={() => setRefresh((value) => value + 1)}
        >
          <RotateCw size={12} className={loading ? "spin" : undefined} />
        </Button>
      </header>
      <dl>
        <div title="Workers 无法直接读取当前内存占用；显示未知值。128 MiB 是实例上限，不是已用量。">
          <dt>
            <Cpu size={13} />
            运行内存
          </dt>
          <dd>{bytes(usage?.memory.usedBytes)}</dd>
          <small>Workers · 已用内存不可读取</small>
          {usage?.memory.limitBytes && (
            <small>实例上限 {bytes(usage.memory.limitBytes)}</small>
          )}
        </div>
        <div title="当前 Cloudflare D1 数据库实际大小，包含回收站和已分配的数据页。">
          <dt>
            <Database size={13} />
            数据库存储
          </dt>
          <dd>{bytes(usage?.storage.usedBytes)}</dd>
          <small>Cloudflare D1</small>
        </div>
      </dl>
      <p className="resource-cloud-status">
        {connected ? <Cloud size={12} /> : <CloudOff size={12} />}
        {loading
          ? "正在读取连接状态"
          : connected
            ? "Workers + D1 已连接"
            : "暂时无法确认连接"}
      </p>
      <p className="resource-update" role="status">
        {loading
          ? "正在读取…"
          : status === "failed"
            ? "读取失败，可点击刷新"
            : "每 30 秒更新"}
      </p>
    </section>
  );
}
