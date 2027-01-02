# 京东云精简版 AIO Sandbox

普通聊天的 `run_skill` 把任务和可选技能包交给 `four-plans-skills`。该 [Worker](../cloudflare/src/skillGateway.ts) 关闭公网入口和预览地址，通过 [VPC Service](https://developers.cloudflare.com/workers-vpc/configuration/vpc-services/) 访问 Tunnel 另一端的 `127.0.0.1:18379`。用户登录、模型调用、聊天记录及交付文件仍由四格计划负责。京东云不需要模型密钥、D1 权限、用户 Cookie 或公网入站规则。

[webhook](https://github.com/adnanh/webhook) 只接受通过密钥检查的 POST。它将请求临时写入 `/run/four-plans-skills`，调用固定的 [run.sh](run.sh)，返回后删除该文件。宿主机只解析可选的网页地址，模型命令只在容器内运行。不要启用 webhook 的 verbose、debug 或文件日志，这些选项可能记录任务内容。

- [runner.py](runner.py) 在任务容器内启动官方 [aiod 1.1.0](https://sandbox.agent-infra.com/daemon/start/quick-start)，仅监听容器回环地址。使用 [文件接口](https://sandbox.agent-infra.com/daemon/basic/file) 写入技能包和文本、二进制输入，通过 [Bash 接口](https://sandbox.agent-infra.com/daemon/basic/bash) 执行逐参数转义的命令。每条命令的合并输出重定向到容器内临时文件（每次执行后删除），避免受 aiod 单次响应长度限制。输出文件仍用同一个文件描述符检查普通文件、拒绝符号链接并限量读取。没有公网 MCP 入口，无需给助手添加 MCP 或安装名叫 run_skill 的技能。
- 传入 `webUrl` 时，[web.py](web.py) 只接受公开 HTTPS 域名，解析一次并限制为公网 IPv4 的 443 端口。独立的 Chromium 容器只收到网址，通过 socat 临时 Unix 套接字访问固定目标，保留证书校验。它不接收技能包、脚本或用户账户。页面渲染后先清理浏览容器和通道，再把 `page.html` 和 `page.png` 作为输入交给断网的 AIO 容器。每个输入最多 2 MiB，下载上限仍为 1 MiB。第三方资源、跨域重定向和需登录的网站可能加载不全。仅传公开链接，不传含口令或签名的 URL。
- 2 GB 主机同时只接一个任务，忙时返回提示。网页抓取和技能执行依次运行，每个容器最多使用 2 核 CPU、1,280 MiB 内存和 128 个进程，两个阶段共用 90 秒。
- 两个容器都用 `--network none`、非 root、只读根文件系统，移除全部 capabilities。执行组件和阶段输入只读挂载，工作目录和临时目录使用内存文件系统。Docker 套接字只留在宿主机。
- 每次任务的命令和日志均不限制条数，共用任务时限与响应大小预算（主站读取上限 10 MiB）。单条命令的输出超过 2,000 字节时，只向模型返回前 2,000 字节并标注显示量和总字节数；完整输出由主站保存为会话文件，每次回复最多 8 个、合计 1 MiB，可在后续 `run_skill` 中用 `inputs` 读回。输出超过本次回复的保存额度时只保存前缀并如实标注；保存的会话文件不计入交付文件限制，随回复末尾提供下载链接并参与打包 ZIP。每次回复最多交付 8 个文件，单个最多 1 MiB，合计最多 6 MiB。主站按请求顺序匹配内容与文件名，保留原有的下载鉴权和 ZIP 功能。
- 滚动发布期间，主站未发送顶层 `spill` 参数时 runner 保持旧版行为（64 KiB 输出上限、取前 2,000 个字符、响应不含 `spills`）；新主站发送 `spill`（剩余字节数、文件数和起始编号）后才启用新格式，因此可先发布沙盒脚本再发布主站。
- 使用独立的 Docker 引擎。执行镜像和进程共用宿主机内核，按单用户、可信技能场景维护。定期更新宿主机、Docker 和执行镜像。

## 办公技能与续改

[官方技能包](../cloudflare/office/README.md)随主站发布。运行环境有变化时，按[日常更新](#日常更新)先发布京东云沙盒。旧镜像缺少 Node.js 与部分脚本依赖，旧 runner 不会写入续改所需的二进制文件。新镜像将 Node 模块放在 `/opt/office/node_modules`，运行时不安装依赖。LibreOffice 采用 Debian 标准包并以无界面模式运行。Bookworm 7.4 的 `libreoffice-calc-nogui` 在官方 `recalc.py` 运行 Basic 宏时会崩溃，单纯转换 PDF 或生成 XLSX 无法发现此问题。

Worker 按模型指定的文件名和可选消息 ID 查当前会话，单独把结果编码在任务顶层的 `inputs` 中。runner 写入这些二进制文件时复用 AIO 的文件接口和重名检查。Worker 将 `keep` 和 `outputs` 合成一个返回清单，只发布后者，前者只存活到本轮结束。所有任务仍使用新容器。检查脚本验证 Node/Python 依赖，并把第一次任务的工作簿交给第二次任务修改。

## 日常更新

在仓库根目录运行 `make deploy-sandbox`。构建机需要 Python 3.9+、tar 和已有的 `ssh jd` 权限。仅在远端缺少对应镜像时需要支持 linux/amd64 和 OCI 目录导出的 Docker Buildx。使用 Docker Desktop 时启用 containerd 镜像存储。无需复制密钥、重启 Tunnel 或在主站 GitHub Actions 中配置 SSH。

| 变化 | 本机构建 | SSH 上传 | 线上操作 |
| --- | --- | --- | --- |
| 无变化 | 跳过 | 无文件 | 核对版本，完整自检 |
| runner、web、run 或自检文件 | 跳过 | 变更文件和校验清单 | 复用镜像，成套切换并自检 |
| 镜像输入变化 | 目标标签不存在时运行 BuildKit | 缺失的压缩层、OCI 元数据和变更文件 | Docker 加载，成套切换并自检 |

1. [发布工具](deploy.py)复制快照，用构建上下文的 SHA-256 标记镜像。目前只有 Dockerfile 和 .dockerignore，所有依赖在 Dockerfile 中声明。新增 COPY 输入时，同时加入 `snapshot` 的文件列表并在 .dockerignore 放行。基础镜像远端标签的漂移不会触发发布，升级时显式更改 Dockerfile 中的版本或摘要。
2. 大型系统包在稳定的独立层中，Node 使用单独构建阶段和 [COPY --link](https://docs.docker.com/reference/dockerfile/#copy---link)，pip 与 npm 使用 [BuildKit 缓存](https://docs.docker.com/build/cache/optimize/)。PDF 依赖放在 Python 末层。变更同一层中的包仍会替换整个层，前一层变化也可能使其后继 RUN 重建。
3. BuildKit [导出 OCI 目录](https://docs.docker.com/build/exporters/oci-docker/)，保留分层 gzip 压缩。通过专用引擎附带的 `ctr content ls -q` 只读查询 moby 命名空间，按压缩内容摘要去重。SSH 流式发送 tar，服务器校验后通过 `docker image load` 导入，复用已有层。依赖现场 Docker Engine 29 的 containerd 镜像存储和 [引擎配置](four-plans-engine.service)。升级引擎后先验证缺层导入，禁止直接写入内容存储。缺层或摘要错误会中止发布。
4. 最终版本取决于完整镜像 ID、三个执行脚本、切换脚本、自检及官方技能包。发布锁覆盖上传、切换和自检。临时目录中复用未改动文件，校验完整版本后才运行[切换脚本](activate.sh)。先核对镜像 ID、amd64 平台和构建标签，再持有任务锁备份至 `rollback.*`，在锁内替换文件和镜像 ID。等待正在执行的任务正常结束，超时不强制终止。无变化跳过备份和切换。
5. 释放任务锁后执行 `check.py --office deploy/vendor.json`，运行官方 Word 校验、PPT 标题提取和 PDF 表单检查，跨任务修改工作簿，用官方 Excel 技能验证公式和重算结果。核对 Tunnel、线上镜像 ID 和全部文件。只有出现 `Verified` 才算成功。切换或自检失败时重新取得任务锁，恢复原版。若是首次安装，没有可恢复的旧镜像，修复后重新发布。变更网页抓取逻辑时另做 `--web` 检查。

日志中的 `CACHED` 表示 BuildKit 步骤命中。压缩耗时计入 OCI 导出，无第二次全量压缩。上传大小为交给 SSH 的 tar 字节数，含清单与填充，不含 SSH 协议开销。上传计时包含建立上传连接和等待远端解包确认。完整自检单列。失败后按下节核对服务和 `/etc/four-plans-skills/image`，与日志的 `Previous release` 比对，不手工覆盖单个脚本。

### 为什么使用 SSH

[Registry](https://distribution.github.io/distribution/spec/api/) 也按摘要去重，单机自建需要维护服务、鉴权和存储。[GHCR](https://docs.github.com/en/billing/concepts/product-billing/github-packages) 当前免收容器镜像存储和带宽费，但私有拉取需要凭据和稳定的跨境访问。[京东云镜像仓库](https://www.jdcloud.com/cn/products/container-registry) 可考虑用于多节点分发，需要单独确认地域、网络、配额与价格。当前只有一台主机，复用已有 SSH 和 Docker，不增加常驻服务、仓库账号和额外付费资源。

### 发布实测

旧流程每次都全量传输。上一版镜像压缩层合计 704.13 MiB，再压缩归档约 702 MiB，单上传约 410 秒，冷构建加发布约 15 分钟。以下为同一京东云实例的单次记录，包含 SSH 往返和校验。耗时单位为秒，网络和缓存状态会影响结果。

| 场景 | 构建 | 分层压缩及导出 | 上传量 | 上传 | 加载 | 自检 | 总计 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 首次从旧版升级，已预构建 | 2.20 | 6.20 | 640.36 MiB | 390.98 | 33.87 | 19.43 | 459.18 |
| 仅 run.sh 注释和 check.py 自检增强 | 跳过 | 跳过 | 20 KiB | 0.52 | 跳过 | 19.02 | 20.37 |
| 无变更 | 跳过 | 跳过 | 0 B | 跳过 | 跳过 | 18.39 | 19.50 |
| 仅 pypdf 从 6.12.0 升到 6.12.1 | 8.90 | 6.67 | 17.50 MiB | 11.35 | 3.30 | 19.18 | 50.06 |

首次重排系统层的预构建另耗 432.09 秒，含压缩导出 24.3 秒。线上首次升级复用 4/11 层。空缓存场景在本机隔离目录按 0/11 层命中测试，全量 tar 约 683.55 MiB，实际载入本地 Docker 并启动断网容器，未清空线上缓存。依赖更新复用 9/11 层共 665.30 MiB，变化的两层为 PDF 依赖和 99 字节的工作目录层。最终镜像压缩层合计 682.78 MiB。可运行 `python3 -B -m unittest sandbox.test_deploy` 复查传输范围。

## 检查当前实例

在京东云上运行以下命令。三个服务均应为 active，Tunnel 就绪检查应返回 200。首次运行或更新后，在空闲时从仓库根目录执行 `ssh jd python3 - < sandbox/check.py`，验证错误密钥、AIO 健康检查、断网、文件隔离、技能脚本、命令转义、输出上限和四种办公文件。执行 `ssh jd python3 - --web < sandbox/check.py` 还会抓取中国政府网，检查实际截图、页面内容和执行容器没有抓取套接字。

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

在 Ubuntu 24.04 x86-64 主机上，以 root 安装下列程序。当前使用 [Docker Engine 静态包](https://docs.docker.com/engine/install/binaries/) 29.10.2、[cloudflared](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/) 2026.12.2 和 Ubuntu 的 webhook 2.8.0。核对发行包及校验和后，将 Docker 静态包内的可执行文件放入 `/opt/four-plans-skills/docker/`，把 `cloudflared` 与 `webhook` 放入 `/opt/four-plans-skills/`。将本目录文件复制到京东云的空临时目录，进入该目录。先运行 [prepare-aio.sh](prepare-aio.sh) 校验并解包官方 aiod、Debian socat 和 libwrap，宿主机还需系统自带的 Python 3、libwrap0、OpenSSL 3、util-linux 和 dpkg。首次安装执行以下命令。

```sh
set -eu
bash prepare-aio.sh
install -d -m 0755 /opt/four-plans-skills/aio
install -m 0755 aio/aiod aio/socat /opt/four-plans-skills/aio/
install -m 0644 aio/runner.py aio/web.py aio/libwrap.so.0 /opt/four-plans-skills/aio/
install -m 0755 run.sh /opt/four-plans-skills/
install -m 0644 hooks.yaml /opt/four-plans-skills/
install -m 0644 four-plans-{engine,skills,tunnel}.service /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now four-plans-engine four-plans-tunnel
```

### 首次安装镜像

以下步骤只在尚未安装沙盒时使用。已有服务统一走[日常更新](#日常更新)。

完成上面的引擎、执行组件、鉴权和 Tunnel 配置后，在京东云上执行 `systemctl enable --now four-plans-skills`，先不要接入业务流量。在构建机仓库根目录执行 `make deploy-sandbox`。空引擎会接收所有层。确认 `Verified` 和四种文件自检通过后再绑定私有 Worker。

### 发布私有 Worker

在仓库根目录使用已登录的 Wrangler 或有 Workers 脚本编辑和 VPC 绑定权限的部署令牌，指定项目的 `CLOUDFLARE_ACCOUNT_ID`。第一次发布或轮换时传入与服务器相同的私有文件。

```sh
pnpm --dir cloudflare exec wrangler deploy -c wrangler.skills.jsonc --secrets-file "$PRIVATE_DIR/job.env"
cf workers get four-plans-skills | jq .subdomain
```

检查 `enabled` 和 `previews_enabled` 均为 false。只更新代码时省略 `--secrets-file`。修改 `job.env`、服务单元或 webhook 配置后，空闲时在主机执行 `systemctl daemon-reload` 和 `systemctl restart four-plans-skills`。重新运行自检后清理本次传输的临时副本，保留服务凭据和当前镜像。私有 Worker 就绪后再通过[正常流程](../docs/CLOUDFLARE.md)发布主站。
