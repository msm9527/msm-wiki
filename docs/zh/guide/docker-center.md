# Docker 管理

**Docker 管理**是 MSM 的容器运维工作台，支持统一管理 `1` 个本机 Docker 引擎以及最多 `3` 个独立 **Docker Agent 子节点**。所有资源页面均跟随顶部的「管理目标」切换，不同目标的数据、任务队列与操作彼此隔离。

::: warning 仅管理已授权主机
连接 Docker Socket 或 Agent 往往等同于获得目标主机的高权限控制能力。请仅注册自有或已明确授权的节点，不得将 MSM 用于未授权容器、镜像、数据卷或主机的访问与操作。
:::

该模块属于 Pro 扩展能力，首次使用需在 **应用商店（`/apps`）** 安装并在 **系统设置 → 功能开关 → Docker 管理** 中开启。

页面顶部固定显示当前管理目标、引擎在线 / 离线状态、引擎版本和最近同步时间，并提供手动刷新与连接检测。目标概览与节点状态会自动轮询更新；执行删除、重启或文件修改等写操作前，请务必核对当前选中的管理目标。

当前主要工作区如下：

| 区域 | 路由 | 说明 |
|------|------|------|
| **容器** | `/docker/containers` | 默认入口；支持卡片/表格双视图、自定义图标、配额热调/安全重建、导出为 Compose、一键发布边缘网关、日志、终端、脚本与文件工作区（已停止容器亦支持只读浏览下载） |
| **Compose** | `/docker/stacks` | 管理多文件 Compose 与 `.env`、从模板部署、预检计划（Buildx 检测）、历史版本快照一键回滚及外部 Compose 生命周期操作 |
| **镜像** | `/docker/images` | 拉取、搜索、本地/远程归档导入导出、打标签、查看层详情、远端摘要更新检查与清理未使用镜像 |
| **容器更新** | `/docker/updates` | 仅对比远端仓库摘要（不提前拉层），支持单容器/批量安全升级、定时自动更新策略、管理员审批与执行时间线（本机与子节点通用） |
| **存储卷** | `/docker/volumes` | 创建、查看驱动/挂载点与关联容器、受保护删除与清理未使用卷 |
| **网络** | `/docker/networks` | 管理 `bridge` / `macvlan`（支持独立参数预检）等网络、子网池及容器连接关系 |
| **事件** | `/docker/events` | 按资源类型筛选查看 Docker 实时事件流（支持 WebSocket 实时推送） |
| **操作日志** | `/docker/operations` | 查看异步 `Docker 任务` 队列与容器、Compose、镜像、节点等运维审计记录（操作员/管理员） |
| **节点** | `/docker/nodes` | 管理本机入口与最多 3 个独立 `msm-docker-agent` 子节点，实时展示引擎与 Agent 版本，支持平滑轮换凭据 |
| **系统** | `/docker/system` | 查看 Engine 版本、OS/架构、存储驱动、磁盘空间分布，并支持按时间安全过滤执行系统清理 |

::: danger Docker 权限边界
能够操作 Docker 通常等同于能够控制目标主机上的容器工作负载。只向可信用户分配管理员和操作员角色，并妥善保护 Docker Socket、Agent 数据卷及 MSM 管理入口。
:::

## 用户角色

| 角色 | 能力 |
|------|------|
| **查看者（viewer）** | 查看容器、镜像、网络、存储卷、事件、系统信息与节点状态 |
| **操作员（operator）** | 执行常规容器 / 镜像 / 网络 / 存储 / 应用栈 / 更新操作，查看操作审计 |
| **管理员（admin）** | 节点注册、凭据轮换、删除节点、高风险系统清理等全部管理能力 |

前端会根据角色隐藏无权按钮，后端也会对每一次 HTTP 与 WebSocket 请求独立鉴权。

## 管理目标

### 本机 Docker

MSM 后端需要能够访问本机 Docker Engine（默认 `unix:///var/run/docker.sock` 或自定义 `DOCKER_HOST`）。系统不会在未配置目标时静默探测本机 Docker；首次使用时请前往 **Docker 管理 → 节点 → 添加本机** 显式添加管理入口。

如果提示「引擎不可用」：

- 确认已在 **节点** 页面添加本机目标，且目标主机 `dockerd` 正在运行
- 确认运行 MSM 的用户（或容器进程组 `group_add`）对 `/var/run/docker.sock` 具备 Unix Socket 连接权限
- Docker 部署时确认已按需挂载 `/var/run/docker.sock:/var/run/docker.sock:ro`
- 点击页面顶部的连接检测刷新状态

### 独立 Agent 子节点

每个 MSM 控制端最多可接入 **`3` 个独立子节点**。被管理主机只需运行轻量独立的 **`msm-docker-agent`**，不需要安装完整 MSM，也不会启动 Web、DNS 或代理组件。Agent 采用**独立版本号（`.agent-version`）与独立发布流水线**，并内置严格资源保护机制：

- **Docker 镜像**：
  - 稳定版：`msmbox/msm-agent:latest` 或固定版本 `msmbox/msm-agent:<Agent版本>`（当前最新稳定版为 `2.4.x`）
  - Beta 版：`msmbox/msm-agent:beta-latest` 或 `msmbox/msm-agent:beta-<Agent版本>`
  - 镜像基于 `alpine:3.23.3`，仅内置 `msm-docker-agent`、Docker CLI `29.6.2` 与 Docker Compose 插件 `5.3.1`，支持 `linux/amd64`、`linux/arm64`、`linux/arm/v7`
- **内置低耗资源硬约束**：
  - 容器安装模板默认限制 `--cpus="0.50"`、`--memory="128m"`、`--pids-limit=128`、`--stop-timeout 10` 与只读根文件系统
  - Agent 进程内部默认固定 `GOMAXPROCS=1`、`GOMEMLIMIT=96MiB`、`GOGC=50`、`nice=5` 让路宿主机业务，并每 2 分钟主动归还空闲堆内存，日常常驻内存仅约 `5–10 MiB`，杜绝心跳探测或并发采样拉满宿主机 CPU 与内存
- **独立二进制与元数据清单**：
  - 每次独立发布除推送多架构镜像外，还会交叉编译 `linux-amd64`、`linux-arm64`、`linux-armv7` 静态二进制归档与 `SHA256SUMS`（同步至国内镜像 `docker-agent/` 目录及发布工作流 Artifact），并在 `https://doc.msmbox.net/downloads/docker-agent/latest.json` 提供最新元数据，不污染 MSM 主程序的 GitHub Releases 更新通道
  - 也可在源码目录直接执行 `scripts/package-release-docker-agent.sh` 本地构建静态包，适合直接在宿主机以 systemd / OpenRC 运行

进入 **Docker 管理 → 节点**，支持两种接入模式：

| 方式 | 连接方向 | 适用场景 |
|------|----------|----------|
| **主动回连（Tunnel，推荐）** | Agent 主动向 MSM 建立出站 TLS 隧道 | 子节点位于 NAT / 家庭宽带 / 云主机且不想开放入站端口 |
| **HTTPS 直连（Direct）** | MSM 主动连接 Agent 的 HTTPS 端口 | 同内网或已有固定受信任 HTTPS 地址与清晰防火墙边界 |

#### 方式一：主动回连（推荐）

主动回连模式下，子节点**不需要开放 `7788` 入站端口**，也**不需要单独准备 TLS 证书**。Agent 默认将自身管理端口仅绑定在容器内 `127.0.0.1:7788`，并通过出站连接向控制端建立 **2 条多路复用加密长连接**（`msm-docker-tunnel/2` 协议，单条物理连接可并发复用多个 HTTP 请求与实时日志/终端 WebSocket 流，内置 `25s` 双向保活心跳）。

1. 在 MSM 进入 **Docker 管理 → 节点**，点击 **接入子节点** 并选择 **主动回连**
2. 填写子节点名称（如 `nas-docker`）和子节点可访问的 MSM 控制端地址（不能填写 `127.0.0.1` / `localhost`；生产环境推荐 HTTPS，受信任的隔离局域网若使用 HTTP，需先勾选允许明文回连开关后才能生成命令）
3. 生成一次性接入令牌，页面将给出可直接复制的 `Docker run` 或 `Compose` 部署命令（窗口每 `2.5s` 自动检测节点上线状态）
4. 将令牌写入权限为 `0600` 的本地文件并启动 Agent：

```bash
docker pull msmbox/msm-agent:latest && \
umask 077 && \
install -m 600 /dev/null msm-agent-enrollment-token && \
printf %s '替换为控制端生成的一次性令牌' > msm-agent-enrollment-token && \
docker run -d \
  --name msm-docker-agent \
  --restart unless-stopped \
  --cpus="0.50" \
  --memory="128m" \
  --pids-limit=128 \
  --stop-timeout 10 \
  --read-only \
  --security-opt no-new-privileges:true \
  -e GOMAXPROCS=1 \
  -e GOMEMLIMIT=96MiB \
  -e MSM_AGENT_CONTROLLER_URL='https://msm.example.com' \
  -e MSM_AGENT_NODE_NAME='nas-docker' \
  -e MSM_AGENT_LISTEN=127.0.0.1:7788 \
  -e MSM_AGENT_ENROLLMENT_TOKEN_FILE=/run/secrets/msm-enrollment-token \
  -e MSM_AGENT_TUNNEL_CONNECTIONS=2 \
  -v msm-docker-agent-data:/var/lib/msm-docker-agent \
  -v /var/run/docker.sock:/var/run/docker.sock:ro \
  -v "$PWD/msm-agent-enrollment-token:/run/secrets/msm-enrollment-token:ro" \
  --tmpfs /tmp:size=64m,mode=1777 \
  msmbox/msm-agent:latest
```

使用 Docker Compose（与前端生成的 `compose.yaml` 及源码 `docker-compose.agent-tunnel.yml` 对齐）：

```yaml
services:
  msm-docker-agent:
    image: msmbox/msm-agent:latest
    container_name: msm-docker-agent
    restart: unless-stopped
    cpus: 0.50
    mem_limit: 128m
    pids_limit: 128
    stop_grace_period: 10s
    read_only: true
    security_opt:
      - no-new-privileges:true
    environment:
      GOMAXPROCS: "1"
      GOMEMLIMIT: "96MiB"
      MSM_AGENT_LISTEN: "127.0.0.1:7788"
      MSM_AGENT_CONTROLLER_URL: "https://msm.example.com"
      MSM_AGENT_NODE_NAME: "nas-docker"
      MSM_AGENT_ENROLLMENT_TOKEN_FILE: /run/secrets/msm-enrollment-token
      MSM_AGENT_TUNNEL_CONNECTIONS: "2"
      MSM_AGENT_DATA_DIR: /var/lib/msm-docker-agent
      MSM_DOCKER_STACKS_DIR: /var/lib/msm-docker-agent/stacks
      DOCKER_HOST: unix:///var/run/docker.sock
      # 控制端使用自签名 / 私有 CA 时挂载证书并配置：
      # MSM_AGENT_CONTROLLER_CA: /run/tls/controller-ca.crt
      # 仅限受信任的隔离局域网（禁止用于公网）：
      # MSM_AGENT_ALLOW_INSECURE_CONTROLLER_HTTP: "true"
    secrets:
      - msm-enrollment-token
    volumes:
      - msm-docker-agent-data:/var/lib/msm-docker-agent
      - /var/run/docker.sock:/var/run/docker.sock:ro
    tmpfs:
      - /tmp:size=64m,mode=1777

secrets:
  msm-enrollment-token:
    file: ./msm-agent-enrollment-token

volumes:
  msm-docker-agent-data:
```

准备好同目录下的 `./msm-agent-enrollment-token`（权限 `0600`）后执行 `docker compose up -d` 启动即可。首次注册成功后，Agent 会把长期回连凭据以 `0600` 权限保存在数据卷内的 `controller.json` 中；后续重启即使一次性令牌已过期或删除，也会自动使用长期凭据恢复连接。

#### 方式二：HTTPS 直连

1. 在子节点准备受 MSM 控制端信任的 TLS 证书与私钥（放入 `./tls/agent.crt` 与 `./tls/agent.key`）
2. 启动 Agent 容器并仅向控制端开放 `7788` 端口：

```bash
docker pull msmbox/msm-agent:latest && \
docker run -d \
  --name msm-docker-agent \
  --restart unless-stopped \
  --cpus="0.50" \
  --memory="128m" \
  --pids-limit=128 \
  --stop-timeout 10 \
  --read-only \
  --security-opt no-new-privileges:true \
  -p 7788:7788 \
  -e GOMAXPROCS=1 \
  -e GOMEMLIMIT=96MiB \
  -e MSM_AGENT_LISTEN=0.0.0.0:7788 \
  -e MSM_AGENT_TLS_CERT=/run/tls/agent.crt \
  -e MSM_AGENT_TLS_KEY=/run/tls/agent.key \
  -v msm-docker-agent-data:/var/lib/msm-docker-agent \
  -v /var/run/docker.sock:/var/run/docker.sock:ro \
  -v "$PWD/tls:/run/tls:ro" \
  --tmpfs /tmp:size=64m,mode=1777 \
  msmbox/msm-agent:latest
```

3. 在子节点生成有效期 10 分钟的一次性接入令牌（Agent 启动时不会自动打印令牌）：

```bash
docker exec msm-docker-agent msm-docker-agent token
```

4. 在 MSM 的 **Docker 管理 → 节点** 填写节点名称、HTTPS Endpoint（如 `https://agent.example.com:7788`）和一次性令牌完成登记。

::: info HTTP 测试网络限制
未配置 TLS 时，直连 Agent 默认拒绝监听非回环地址，防止凭据明文暴露。仅在隔离测试网络中，需要在控制端设置 `MSM_DOCKER_ALLOW_INSECURE_NODE_HTTP=true`，并在 Agent 端同时设置 `MSM_AGENT_ALLOW_INSECURE_HTTP=true` 才允许 HTTP 直连。
:::

#### 宿主机直接运行独立二进制（无容器化 Agent）

如需在宿主机直接运行二进制（无需容器套娃）：

```bash
# 查看版本
msm-docker-agent version

# 主动回连模式启动（未指定 -listen 时默认仅监听 127.0.0.1:7788）
msm-docker-agent serve \
  --data-dir /var/lib/msm-docker-agent \
  --controller-url https://msm.example.com \
  --node-name nas-host \
  --enrollment-token-file /etc/msm-docker-agent/enrollment-token

# 直连模式生成一次性令牌
msm-docker-agent token --data-dir /var/lib/msm-docker-agent

# 健康检查（自动忽略 HTTP_PROXY 环境变量）
msm-docker-agent healthcheck
```

#### Agent 常用环境变量一览

| 环境变量 | 默认值 | 说明 |
|----------|--------|------|
| `MSM_AGENT_LISTEN` | 直连 `0.0.0.0:7788` / 回连 `127.0.0.1:7788` | Agent 监听地址 |
| `MSM_AGENT_DATA_DIR` | `/var/lib/msm-docker-agent` | 状态文件（`state.json`）、凭据密钥与托管应用栈数据目录 |
| `MSM_AGENT_TLS_CERT` / `MSM_AGENT_TLS_KEY` | 空 | 直连模式 HTTPS 证书与私钥路径（需成对配置） |
| `MSM_AGENT_ALLOW_INSECURE_HTTP` | `false` | 直连模式显式允许非回环明文 HTTP（仅隔离局域网测试） |
| `MSM_AGENT_CONTROLLER_URL` | 空 | 主动回连目标 MSM 控制端 URL |
| `MSM_AGENT_NODE_NAME` | 空 | 主动回连自动注册的节点名称 |
| `MSM_AGENT_ENROLLMENT_TOKEN_FILE` | 空 | 首次主动回连使用的一次性令牌文件路径（推荐） |
| `MSM_AGENT_ENROLLMENT_TOKEN` | 空 | 首次主动回连使用的一次性令牌字符串 |
| `MSM_AGENT_CONTROLLER_CA` | 系统 CA | 控制端使用私有 CA 时的 PEM 证书路径 |
| `MSM_AGENT_TUNNEL_CONNECTIONS` | `2` | 主动回连多路复用物理连接数（`msm-docker-tunnel/2`，范围 `1–8`） |
| `MSM_AGENT_ALLOW_INSECURE_CONTROLLER_HTTP` | `false` | 主动回连显式允许 HTTP 控制端（仅受信任隔离局域网） |
| `DOCKER_HOST` | `unix:///var/run/docker.sock` | 目标 Docker Engine 地址 |
| `MSM_DOCKER_STACKS_DIR` | `<DATA_DIR>/stacks` | Agent 托管 Compose 应用栈目录 |
| `MSM_AGENT_MAX_PROCS` / `GOMAXPROCS` | `1` | Go 调度器并发核数上限（允许范围 `1–4`），配合 `--cpus="0.50"` 限制 CPU 峰值 |
| `MSM_AGENT_MEMORY_LIMIT_MB` / `GOMEMLIMIT` | `96` (`96MiB`) | Go 运行时软内存上限（MiB），配合 `GOGC=50` 与 `--memory="128m"` 抑制内存膨胀 |
| `MSM_AGENT_DISABLE_NICENESS` | `false` | 默认开启 `nice=5` 低调度优先级让路宿主业务；设为 `true` 关闭 |

## 页面功能说明

### 容器

- 支持搜索、状态筛选、卡片/表格视图切换、自定义容器图标（兼容 Unraid / TrueNAS / OCI 元数据与图标库）及批量操作
- 启动、停止、重启、暂停、重命名、在线配额热调（`docker update` 零停机调整 CPU/内存/重启策略）、克隆/安全重建、导出为 Compose 与一键发布到边缘网关
- 实时 WebSocket 日志流、资源占用统计、进程列表、环境变量、挂载卷和网络详情
- 按角色权限开放交互式终端、脚本执行与容器文件工作区（已停止容器也支持通过归档只读浏览目录与下载文件）
- 支持分步表单创建新容器，或一键导入解析 `docker run` 命令填充参数

终端、脚本执行、文件写入和特权容器属于高风险操作，执行前请确认当前管理目标和容器名称。

### Compose 应用栈

- 支持单文件/多文件 Compose 与 `.env` 敏感变量管理，从 YAML 或内置模板创建应用栈并在保存前校验语法
- 支持部署、拉取策略预检（Plan）、启动、停止、重启、暂停/继续、停止并移除及历史版本快照一键回滚
- 同时发现并展示外部部署的 Compose 项目（保留原 `ConfigFiles` 提供启停与实时日志，YAML 配置保持安全只读）
- 注意：独立 Agent 镜像不包含 Buildx 与 Git，预检计划会自动识别构建能力；包含 `build:` 指令的项目需先在目标主机完成镜像构建

### 镜像、存储卷与网络

- **镜像**：拉取、搜索、本地归档上传或远程 URL 导入、批量导出、打标签、查看层与入口命令、远端摘要更新检查、一键运行容器及清理悬空镜像/构建缓存
- **存储卷**：创建、查看驱动/挂载点及关联容器、区分使用中与未使用卷并保护正在挂载的数据卷
- **网络**：创建 `bridge`、`macvlan`（内置独立参数预检面板）等网络，配置子网/网关/地址池和父接口，动态连接或断开容器；系统网络与仍连接容器的网络受删除保护

### 容器更新、事件、操作日志与系统

- **容器更新**：仅通过镜像仓库元数据核对远端摘要（不下载镜像层、不改动本地标签），支持手动单容器/批量升级、定时自动更新策略（`daily:HH:MM` / `@every` / 五段 cron）、管理员审批开关与运行时间线，支持本机和 Agent 子节点
- **事件**：支持 WebSocket 实时流式追踪与历史筛选 Docker Engine 生命周期事件
- **操作日志**：展示近期异步 `Docker 任务` 进度（支持取消）及容器、Compose、镜像、节点等完整运维审计记录
- **节点**：实时展示本机与远程子节点的在线状态、容器总数、Docker 引擎版本与 Agent 版本，支持编辑名称、手动刷新连接与一键轮换凭据
- **系统**：查看 Engine 版本、OS/架构、存储驱动、磁盘空间分布条，并支持按创建时间过滤（如 24 小时 / 7 天 / 30 天前）安全执行系统清理

## 节点凭据与安全生命周期

- 一次性令牌默认 10 分钟有效且仅可使用一次
- 控制端加密存储访问凭据；直连 Agent 仅保存凭据哈希，回连 Agent 在数据卷内以 `0600` 权限保存长期连接凭据
- 不要把同一份 Agent 数据卷复制到多台机器同时运行，每台主机应拥有独立数据卷与身份
- 怀疑凭据泄露时，管理员可直接在 **节点** 页面的节点操作菜单或节点编辑抽屉中点击 **轮换凭据**（采用两阶段原子提交，新旧凭据平滑过渡，期间隧道不中断，完成后旧凭据立即失效）
- 删除节点仅移除控制关系，不会删除目标主机上的容器和数据

## 常见问题

### 切换管理目标后列表看起来不对

核对页面顶部当前选中的「管理目标」与最近同步时间；切换节点后等待健康检查与资源拉取完成即可。

### 独立 Agent 节点离线或连接失败

按顺序检查以下四项：

1. 在子节点执行 `docker exec msm-docker-agent msm-docker-agent healthcheck` 检查 Agent 自身进程存活
2. 主动回连模式检查子节点能否解析并访问控制端 URL（不能使用 `127.0.0.1` / `localhost`），以及控制端 TLS 证书是否受系统或 `MSM_AGENT_CONTROLLER_CA` 信任；局域网使用 HTTP 时确认已勾选明文回连开关（`MSM_AGENT_ALLOW_INSECURE_CONTROLLER_HTTP=true`）
3. 直连模式检查控制端能否访问目标 `7788` 端口，以及证书域名/IP SAN 是否匹配
4. 查看容器日志 `docker logs --tail=100 msm-docker-agent` 定位重连错误原因（排障分享日志时请勿泄露 `controller.json`），并核对节点页显示的 `Agent` 版本是否为最新稳定版

### Agent 在线但部分操作失败

- 检查当前登录账号角色（查看者无法执行写操作，部分高风险操作需管理员权限）
- 确认 Agent 进程对宿主机 `/var/run/docker.sock` 具备 Unix Socket 访问权限（绑定挂载推荐保留 `:ro` 防止挂载路径被篡改，`:ro` 不会阻止 Socket 通信；若宿主机 Socket 归属特殊用户组或启用了 SELinux/AppArmor，请核对 `group_add` 组 ID 或安全上下文）
- 检查应用栈 YAML 是否包含无法在精简 Agent 容器内构建的 `build:` 路径

## 下一步

- [Docker 安装](/zh/guide/docker) - 部署 MSM 容器本身
- [网络工具](/zh/guide/network-tools) - 排查控制端与子节点网络连通性
- [用户管理](/zh/guide/user-management) - 分配管理员、操作员与查看者权限
