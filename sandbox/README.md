# 京东云技能沙盒

普通聊天的 `run_skill` 把任务和可选技能包交给 `four-plans-skills`。该 [Worker](../cloudflare/src/skillGateway.ts) 关闭公网入口和预览地址，通过 [VPC Service](https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/) 访问 Tunnel 另一端的 `127.0.0.1:18379`。用户登录、模型调用、聊天记录及交付文件仍由四格计划负责。京东云不需要模型密钥、D1 权限、用户 Cookie 或公网入站规则。

[webhook](https://github.com/adnanh/webhook) 只接受通过密钥检查的 POST。它将请求临时写入 `/run/four-plans-skills`，调用固定的 [run.sh](run.sh)，返回后删除该文件。宿主机只运行固定的 Docker 命令。输入从标准输入传入，只有容器内的 [runner.py](runner.py) 解析任务和运行模型指定的命令。不要启用 webhook 的 verbose、debug 或文件日志，这些选项可能记录任务内容。

- 每次一个容器，1 CPU、768 MiB、128 个进程，最长 90 秒。2 GB 主机同时只接一个任务，忙时返回提示。
- 断网、非 root、只读根文件系统、移除全部 capabilities。容器只挂载只读执行脚本，工作目录和临时目录使用内存文件系统。Docker 套接字只留在宿主机。
- 每次任务的命令和日志均不限制条数，共用任务时限与响应大小预算。单个命令最多输出 64 KiB，取前 2,000 个字符。每次回复最多交付 8 个文件，单个最多 1 MiB，合计最多 6 MiB。主站按请求顺序匹配内容与文件名，保留原有的下载鉴权和 ZIP 功能。
- 使用独立的 Docker 引擎。执行镜像和进程共用宿主机内核，按单用户、可信技能场景维护。定期更新宿主机、Docker 和执行镜像。

## 检查当前实例

在京东云上运行以下命令。三个服务均应为 active，Tunnel 就绪检查应返回 200。首次运行或更新后，在空闲时从仓库根目录执行 `ssh jd python3 - < sandbox/check.py`，验证错误密钥、断网、文件隔离、技能脚本和四种办公文件。

```sh
systemctl is-active four-plans-engine four-plans-skills four-plans-tunnel
systemctl is-enabled four-plans-engine four-plans-skills four-plans-tunnel
curl -fsS http://127.0.0.1:18380/ready
export DOCKER_HOST=unix:///run/four-plans-engine/docker.sock
/opt/four-plans-skills/docker/docker ps -a --no-trunc
journalctl -t four-plans-skills -n 5 --no-pager
```

再从四格计划普通聊天请求生成 Word、PPT、带公式的 Excel 和 PDF，刷新后核对各文件和 ZIP。主站健康接口只检查 D1。若本机自检通过而聊天失败，依次检查 Tunnel、VPC 服务目标、私有 Worker 的 `JOB_KEY` 与主站的服务绑定。不要公开 webhook 或 Docker 端口。

## 部署与更新

应用的日常推送只部署主站。下面的步骤用于初始化或变更相应组件。现有环境复用同名 Tunnel、VPC 服务和私有 Worker。密钥保存在仓库外，服务凭据只允许 root 读取。

### 连接 Cloudflare

管理端使用官方 `cf`，选择项目账户。需要 Tunnel 管理和 Connectivity Directory Admin 权限。只绑定已有 VPC 服务时使用 Connectivity Directory Bind。按[官方指引](https://developers.cloudflare.com/workers-vpc/get-started/)建一次远程管理的 Tunnel 和 VPC 服务。下面的命令在权限为 0700 的私有临时目录中执行。

```sh
umask 077
tid=$(cf tunnels create --name four-plans-skills --config-source cloudflare | jq -er .id)
cf tunnels token get "$tid" | jq -er . > tunnel.token
cf workers-vpc services create --name four-plans-skills --type http \
  --host-ipv4 127.0.0.1 --host-network-tunnel-id "$tid" --http-port 18379
printf 'JOB_KEY=%s\n' "$(openssl rand -hex 32)" > job.env
```

把返回的 `service_id` 写入[私有 Worker 配置](../cloudflare/wrangler.skills.jsonc)。通过 SSH 安全传送 `tunnel.token` 和 `job.env` 到服务器的 `/etc/four-plans-skills/`，目录权限 0700、文件权限 0600。隧道需要出站 UDP 7844，使用 QUIC。不要添加公网域名。

### 配置京东云

在 Ubuntu 24.04 x86-64 主机上，以 root 安装下列程序。当前使用 [Docker Engine 静态包](https://docs.docker.com/engine/install/binaries/) 29.10.2、[cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) 2026.12.2 和 Ubuntu 的 webhook 2.8.0。核对发行包及校验和后，将 Docker 静态包内的可执行文件放入 `/opt/four-plans-skills/docker/`，把 `cloudflared` 与 `webhook` 放入 `/opt/four-plans-skills/`。安装本目录中的脚本和服务文件。

```sh
install -m 0755 run.sh /opt/four-plans-skills/
install -m 0644 runner.py hooks.yaml /opt/four-plans-skills/
install -m 0644 four-plans-{engine,skills,tunnel}.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now four-plans-engine four-plans-tunnel
```

镜像复用仓库的 [Dockerfile](../cloudflare/Dockerfile)。在有 Docker 的构建机上从仓库根目录执行，或导出已有的同一版本 linux/amd64 镜像。构建机通过 SSH 传递归档，服务器不需要访问 Docker Hub。

```sh
docker buildx build --platform linux/amd64 --load -t four-plans-skills:office cloudflare
docker image save four-plans-skills:office | zstd -o office.tar.zst
shasum -a 256 office.tar.zst > office.tar.zst.sha256
```

将两个文件传到服务器的私有临时目录。执行下面的命令，使用实际载入的镜像标签，按完整 ID 固定版本。更新时记录原 ID，空闲时切换。有问题时把原 ID 写回 `image`。

```sh
set -eu
sha256sum -c office.tar.zst.sha256
export PATH=/opt/four-plans-skills/docker:$PATH
export DOCKER_HOST=unix:///run/four-plans-engine/docker.sock
zstd -dc office.tar.zst | docker image load
id=$(docker image inspect --format '{{.Id}}' four-plans-skills:office)
printf '%s\n' "$id" > /etc/four-plans-skills/image
systemctl enable --now four-plans-skills
```

### 发布私有 Worker

在仓库根目录使用已登录的 Wrangler 或有 Workers 脚本编辑和 VPC 绑定权限的部署令牌，指定项目的 `CLOUDFLARE_ACCOUNT_ID`。第一次发布或轮换时传入与服务器相同的私有文件。

```sh
pnpm --dir cloudflare exec wrangler deploy -c wrangler.skills.jsonc --secrets-file "$PRIVATE_DIR/job.env"
cf workers get four-plans-skills | jq .subdomain
```

检查 `enabled` 和 `previews_enabled` 均为 false。只更新代码时省略 `--secrets-file`。修改 `job.env`、服务单元或 webhook 配置后，空闲时在主机执行 `systemctl daemon-reload` 和 `systemctl restart four-plans-skills`。重新运行自检后清理本次传输的临时副本，保留服务凭据和当前镜像。私有 Worker 就绪后再通过[正常流程](../docs/CLOUDFLARE.md)发布主站。
