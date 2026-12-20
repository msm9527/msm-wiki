# Docker 安装

MSM 提供多架构 Docker 镜像（`msmbox/msm`），完整支持 **Bridge（默认桥接）**、**Macvlan（独立局域网 IP）** 与 **Host（宿主机网络）** 三种部署模式：

- 仅使用 Web 面板、显式代理端口、纯 DNS 端口映射、Edge 反代或 Docker 管理时，推荐 **Bridge + 显式端口映射**。
- 作为旁路由承接全屋 DNS + FakeIP 静态路由时，请使用 **Macvlan**（拥有独立局域网 IP、不占宿主机端口）或 Linux **Host** 模式。

## 部署前准备

- Linux 主机和 Docker Engine / Compose v2
- 可用的 `/dev/net/tun`（需要透明代理或受管隧道时）
- 持久化数据目录（挂载至容器内 `/opt/msm`）
- 至少 32 个随机字符的 `JWT_SECRET`
- 仅开放实际需要的端口

```bash
openssl rand -base64 48
```

不要把生成结果提交到 Compose 文件或公开仓库，建议写入权限为 `0600` 的 `.env` 文件。

## Docker Compose（推荐）

以下为可直接使用的 `docker-compose.yml`（默认 Bridge 网络）：

```yaml
services:
  msm:
    image: ${MSM_IMAGE:-msmbox/msm:latest}
    container_name: msm
    restart: unless-stopped
    cap_add:
      - NET_ADMIN
      - NET_RAW
    devices:
      - /dev/net/tun:/dev/net/tun
    sysctls:
      net.ipv4.ip_forward: "1"
      net.ipv6.conf.all.forwarding: "1"
      net.ipv6.conf.all.accept_ra: "2"
      net.ipv6.conf.default.accept_ra: "2"
    ports:
      - "${MSM_WEB_PORT:-7777}:7777"
      - "53:53/udp"
      - "53:53/tcp"
      - "7890:7890"
      - "7891:7891"
      - "7892:7892"
    environment:
      JWT_SECRET: ${JWT_SECRET:?请先在 .env 中设置至少 32 位随机 JWT_SECRET}
      MSM_CONFIG_DIR: /opt/msm
      TZ: ${TZ:-Asia/Shanghai}
    volumes:
      - ${MSM_DATA_DIR:-./data}:/opt/msm
      # 如需通过本机 Docker 管理宿主机容器或启用面板内一键在线自升级，按需取消下方注释（仅在可信环境使用）：
      # - /var/run/docker.sock:/var/run/docker.sock:ro
```

创建 `.env`（生产环境推荐固定不可变版本标签，如 `msmbox/msm:3.0.2`）：

```dotenv
MSM_IMAGE=msmbox/msm:3.0.2
JWT_SECRET=替换为至少32个随机字符
MSM_DATA_DIR=./data
MSM_WEB_PORT=7777
TZ=Asia/Shanghai
```

启动并确认状态：

```bash
docker compose up -d
docker compose ps
docker compose logs --tail=100 msm
```

访问 `http://<宿主机地址>:7777`。Beta 测试可使用 `msmbox/msm:beta-latest` 或 `msmbox/msm:beta-<版本>`，生产环境建议固定版本号或镜像摘要。

### 最小 Docker Run 示例

```bash
docker run -d \
  --name msm \
  --restart unless-stopped \
  --cap-add NET_ADMIN \
  --cap-add NET_RAW \
  --device /dev/net/tun:/dev/net/tun \
  --sysctl net.ipv4.ip_forward=1 \
  --sysctl net.ipv6.conf.all.forwarding=1 \
  --sysctl net.ipv6.conf.all.accept_ra=2 \
  --sysctl net.ipv6.conf.default.accept_ra=2 \
  -p 7777:7777 \
  -p 53:53/udp \
  -p 53:53/tcp \
  -p 7890:7890 \
  -p 7891:7891 \
  -p 7892:7892 \
  -e JWT_SECRET='替换为至少32个随机字符' \
  -e MSM_CONFIG_DIR=/opt/msm \
  -e TZ=Asia/Shanghai \
  -v /opt/msm:/opt/msm \
  msmbox/msm:latest
```

`NET_ADMIN`、`NET_RAW` 与 `/dev/net/tun` 用于透明代理、网络诊断和受管隧道，仅作用于容器网络命名空间。不要为了省事默认授予 `--privileged`；只有明确知道某项宿主网络能力需要更高权限时再单独评估。

::: tip 远程纳管多台 Docker 主机
如果需要把其他服务器或 NAS 上的 Docker 接入 MSM 统一管理，目标主机无需安装完整 MSM，只需部署轻量独立镜像 **`msmbox/msm-agent`**。详见 [Docker 管理 → 独立 Agent 子节点](/zh/guide/docker-center#独立-agent-子节点)。
:::

## 网络模式对比（Bridge / Macvlan / Host） {#bridge-macvlan-host}

| 网络模式 | 局域网独立 IP | 承接主路由 FakeIP / 旁路由 | 是否支持 `--sysctl` | 典型适用场景 |
| --- | --- | --- | --- | --- |
| **Bridge（默认）** | 否（容器隔离 NAT 网段） | 否（仅支持 Real-IP / 工作流纯 DNS 端口映射） | 支持 | Web 面板、显式代理（`7890-7892`）、Edge 反代、纯 DNS 映射、Docker 管理 |
| **Macvlan** | 是（局域网二层独立 IP） | 支持 | 支持 | OpenWrt / 群晖 / 飞牛 / NAS 独立局域网 IP 旁路由（不与宿主 `53`/`80`/`443` 冲突） |
| **Host（仅 Linux）** | 共用宿主机 IP | 支持 | **不支持**（需宿主预设或 `--privileged`） | OpenWrt / Debian / Linux 软路由旁路由零隔离直通 |

### Bridge（默认）

Bridge 适合大多数非透明旁路由部署，端口暴露清晰，也便于限制访问来源。需要注意：

- 容器中的 `127.0.0.1` 只指向容器自身。
- Edge 反向代理或 Cloudflare Tunnel 发布宿主机 / LAN 服务时，应填写容器实际可达的宿主机地址、LAN IP 或同网络服务名。
- MSM 无法自动读取宿主机 LAN 接口时，可用 `MSM_HOST_LAN_HINTS`、`MSM_HOST_LAN_CIDRS` 和 `MSM_HOST_PUBLIC_IP` 提供只读提示。
- 需要 DNS、代理、远程回家、Edge 反向代理或 L4 端口转发时，必须映射对应 TCP / UDP 端口。
- **非特权只读 `/proc/sys` 与 IPv6**：按上方示例传入 `--sysctl` 参数即可正常运行（MSM 已自动容错只读 `/proc/sys` 下的 `eth0/accept_ra`）。若旧版 Docker 在 IPv4-only 桥接网络下默认将容器内 `disable_ipv6` 设为 `1`，可追加 `--sysctl net.ipv6.conf.all.disable_ipv6=0`，或在初始化「网络」步骤关闭 IPv6。
- **旁路由 FakeIP 限制**：Bridge NAT 隔离网段无法承接主路由指向的 FakeIP 静态路由（仅适合非 FakeIP 纯 DNS 端口映射或显式代理端口访问）；如需作为旁路由对接主路由 FakeIP 静态路由，请改用下方 **Macvlan** 或 **Host** 模式，让容器直接拥有局域网二层可达地址。

### Macvlan（独立局域网 IP，推荐用于 OpenWrt / NAS 旁路由） {#macvlan}

Macvlan 让容器直接拥有一个与家庭局域网同网段的独立 IP，**既不会与宿主机已占用的 `53`/`80`/`443` 端口冲突，又能完整支持主路由一键接管与 FakeIP 静态路由**：

```bash
# 1. 创建 macvlan 网络（将 parent 替换为实际局域网接口，例如 OpenWrt 为 br-lan，Debian/Ubuntu 为 eth0/ens18）
docker network create -d macvlan \
  --subnet=192.168.1.0/24 \
  --gateway=192.168.1.1 \
  -o parent=br-lan \
  msm-lan

# 如需同时承接 IPv6，可创建 IPv4 + IPv6 双栈 macvlan（替换为你的局域网 ULA / IPv6 前缀）：
# docker network create -d macvlan \
#   --subnet=192.168.1.0/24 --gateway=192.168.1.1 \
#   --ipv6 --subnet=fd00:1::/64 --gateway=fd00:1::1 \
#   -o parent=br-lan \
#   msm-lan

# 2. 启动 MSM 容器并固定静态局域网 IP（无需 -p 端口映射）
docker run -d \
  --name msm \
  --restart unless-stopped \
  --network msm-lan \
  --ip 192.168.1.250 \
  --cap-add NET_ADMIN \
  --cap-add NET_RAW \
  --device /dev/net/tun:/dev/net/tun \
  --sysctl net.ipv4.ip_forward=1 \
  --sysctl net.ipv6.conf.all.forwarding=1 \
  --sysctl net.ipv6.conf.all.accept_ra=2 \
  --sysctl net.ipv6.conf.default.accept_ra=2 \
  -e JWT_SECRET='替换为至少32个随机字符' \
  -e MSM_CONFIG_DIR=/opt/msm \
  -e TZ=Asia/Shanghai \
  -v /opt/msm:/opt/msm \
  msmbox/msm:latest
```

或使用 Docker Compose 接入已创建的 `msm-lan`：

```yaml
services:
  msm:
    image: ${MSM_IMAGE:-msmbox/msm:latest}
    container_name: msm
    restart: unless-stopped
    cap_add:
      - NET_ADMIN
      - NET_RAW
    devices:
      - /dev/net/tun:/dev/net/tun
    sysctls:
      net.ipv4.ip_forward: "1"
      net.ipv6.conf.all.forwarding: "1"
      net.ipv6.conf.all.accept_ra: "2"
      net.ipv6.conf.default.accept_ra: "2"
    networks:
      msm-lan:
        ipv4_address: 192.168.1.250
    environment:
      JWT_SECRET: ${JWT_SECRET:?请先在 .env 中设置至少 32 位随机 JWT_SECRET}
      MSM_CONFIG_DIR: /opt/msm
      TZ: ${TZ:-Asia/Shanghai}
    volumes:
      - ${MSM_DATA_DIR:-./data}:/opt/msm

networks:
  msm-lan:
    external: true
```

::: tip OpenWrt / NAS 使用 Macvlan 的两个关键提醒
1. **非特权只读 `/proc/sys` 兼容**：Docker 在未开 `--privileged` 时会把 `/proc/sys` 挂载为只读，MSM 已自动兼容只读容器中的 `eth0/accept_ra=1`，无需强开特权模式。但如果你通过 OpenWrt LuCI Dockerman 等图形界面创建容器、漏填了 `--sysctl net.ipv6.conf.all.forwarding=1`，在开启 IPv6 时会提示只读写入失败——补齐该 sysctl（或开启特权模式），或若仅用 IPv4 可在向导「网络」步骤关闭 IPv6。
2. **Macvlan 容器无法直接访问父宿主机自身 IP**：这是 Linux 内核 Macvlan 隔离特性。若 MSM 容器就部署在**主路由 OpenWrt 本机**上，建议改用下方 **Host 模式**（或在宿主机增加 macvlan shim 桥接接口）；若主路由是另一台独立路由器（例如爱快 / RouterOS / 另一台 OpenWrt），Macvlan 容器与主路由之间二层直通，可直接一键接管。
:::

### Host（宿主机网络，仅 Linux） {#host}

Host 模式直接使用宿主机网络命名空间，适合 OpenWrt / Linux 软路由旁路由 DNS + 透明代理或必须管理宿主机网络的场景：

::: warning Host 模式与 `--sysctl` 的重要区别
Docker 引擎**禁止**将 `network_mode: host` 与 `sysctls:`（`--sysctl`）同时使用；同时在未开启 `privileged: true` 时，容器内 `/proc/sys` 依然是只读的。请按下面任选其一：
- **最小权限方式（推荐）**：容器保持 `cap_add: [NET_ADMIN, NET_RAW]`，并在**宿主机**预先配置并持久化内核转发参数：
  ```bash
  cat <<'EOF' | sudo tee /etc/sysctl.d/99-msm.conf
  net.ipv4.ip_forward = 1
  net.ipv4.conf.all.rp_filter = 2
  net.ipv4.conf.default.rp_filter = 2
  net.ipv4.conf.all.src_valid_mark = 0
  net.ipv6.conf.all.forwarding = 1
  net.ipv6.conf.all.accept_ra = 2
  net.ipv6.conf.default.accept_ra = 2
  EOF
  sudo sysctl --system
  ```
- **一键托管方式（适合 OpenWrt 等未预设内核参数的宿主机）**：在 Compose 中启用 `privileged: true`（或 `docker run` 追加 `--privileged`），由 MSM 自动配置所需 sysctl。
:::

```yaml
services:
  msm:
    image: ${MSM_IMAGE:-msmbox/msm:latest}
    container_name: msm
    restart: unless-stopped
    network_mode: host
    cap_add:
      - NET_ADMIN
      - NET_RAW
    devices:
      - /dev/net/tun:/dev/net/tun
    environment:
      JWT_SECRET: ${JWT_SECRET:?请先在 .env 中设置至少 32 位随机 JWT_SECRET}
      MSM_CONFIG_DIR: /opt/msm
      MSM_NETWORK_SCOPE: host
      TZ: ${TZ:-Asia/Shanghai}
    volumes:
      - ${MSM_DATA_DIR:-./data}:/opt/msm
```

启用 `network_mode: host` 时必须删除 `ports:` 字段，并在宿主机防火墙中限制 `7777` 等管理端口的访问来源。MSM 会自动识别 Host 网络命名空间（不会误判为 Bridge NAT）、在多网卡 OpenWrt 宿主机上按目标主路由自动匹配对应网卡，并在宿主机存在 Docker `DOCKER-USER` 链时自动幂等放行局域网转发流量。

## 端口与监听

| 默认端口 | 协议 | 用途 |
|---------|------|------|
| `7777` | TCP | Web 管理界面（HTTP / 启用 HTTPS 时同时用于 HTTPS） |
| `7778` | TCP | 可选 gRPC 服务端口（`server.port + 1`，仅在 `server.grpc.enabled=true` 时监听） |
| `53` | UDP / TCP | MosDNS（按实际配置映射） |
| `1053` | UDP / TCP | DNS 备用监听端口 |
| `7890` / `7891` / `7892` | TCP | HTTP / SOCKS5 / 混合代理端口 |
| `80` / `443` 或自定义 | TCP | Edge 反向代理与 ACME 验证（仅在启用对应路由后监听） |
| `31303` 起 | TCP / UDP | 远程回家监听器（按所选协议与端口映射） |

映射端口不会让 MSM 自动监听。Edge 默认不主动占用 `80` / `443`；只有创建并启用使用该端口的反向代理路由后，内置网关引擎才监听对应端口。

> 注意：在 Docker 镜像中，环境变量 `MSM_PORT`（默认 `7777`）会覆盖 `app.yaml` 中的 `server.port`。如需修改容器内监听端口，请设置 `MSM_PORT` 并同步调整端口映射，不要仅在 `/setup` 初始化向导里修改 Web 端口。

## 数据持久化

至少持久化 `/opt/msm`，其中包含 SQLite 数据库、核心配置、已安装组件、证书和运行状态：

```bash
-v /path/on/host:/opt/msm
```

不要把 `JWT_SECRET`、DNS 凭据、Cloudflare Token、证书私钥或代理订阅直接写入镜像层。备份前确认后台任务已结束，恢复时使用相同或兼容版本。

## 更新镜像与面板内在线自升级

### 面板内一键在线自升级（需挂载 Docker Socket）

只要 MSM 容器挂载了宿主机 `/var/run/docker.sock`（支持只读挂载 `:ro`）或配置了 `DOCKER_HOST`，即可在 **系统设置 → 系统更新** 中直接点击 **立即更新**（或开启同主版本 **自动安装并重启更新**），无需登录宿主机 SSH：

- 自动拉取匹配架构的新版镜像（保留官方 `msmbox/msm` 与自定义镜像代理/私有仓库前缀）
- 升级前自动创建配置备份，并通过一次性临时升级容器无损重建当前容器（完整保留卷挂载、端口、网络/静态 IP/别名、环境变量、Capabilities 与标签）
- 自动观察新容器健康检查；如启动失败或变为 `unhealthy`，立即自动清理失败容器并恢复重启原容器
- 如需在已挂载 `docker.sock` 时禁用面板自升级，可设置环境变量 `MSM_DOCKER_SELF_UPDATE=0`

> 使用 Docker Compose 启动时，面板在线升级会立即生效；后续如需在宿主机再次执行 `docker compose up -d`，请先同步更新 `.env` 中的 `MSM_IMAGE` 版本标签。

### 宿主机命令行手动更新

未挂载 `/var/run/docker.sock` 或希望直接通过宿主机 Compose 文件升级时，执行：

```bash
docker compose pull
docker compose up -d
docker compose ps
docker compose logs --tail=100 msm
```

如使用固定版本号，先更新 `.env` 中的 `MSM_IMAGE`，再执行上述命令。数据卷已持久化时重建不会丢失配置；MosDNS、Clash、Sing-Box 等组件仍可在 Web 端按需管理。

## 常见问题

### 53 端口被占用

先查明宿主机上的占用者（常见为 `systemd-resolved` 或 `dnsmasq`），不要盲目停用系统 DNS：

```bash
ss -lntup | grep ':53 '
```

可将宿主端口映射为其他值，或确认网络恢复方案后再调整占用服务。

### 容器能启动，但初始化提示 `/proc/sys/...: read-only file system` 或透明代理 / TUN 不工作

非特权容器默认以只读方式挂载 `/proc/sys`：

- **Bridge / Macvlan 模式**：确认容器具有 `NET_ADMIN` / `NET_RAW`、`/dev/net/tun`，并在启动参数中补齐 `--sysctl net.ipv4.ip_forward=1 --sysctl net.ipv6.conf.all.forwarding=1 --sysctl net.ipv6.conf.all.accept_ra=2 --sysctl net.ipv6.conf.default.accept_ra=2`（旧版 Docker IPv4-only 网络如需开启 IPv6 可再补 `--sysctl net.ipv6.conf.all.disable_ipv6=0`，仅使用 IPv4 可直接在初始化「网络」步骤关闭 IPv6）。
- **Host 模式**：Docker 禁止 `--network host` 与 `--sysctl` 同用，请在宿主机执行 `sysctl -w`（并写入 `/etc/sysctl.d/99-msm.conf`）预设转发参数，或为容器开启 `--privileged`。
- 部分受限虚拟化环境（如无特权 LXC）需要在宿主机放行 TUN 与 nftables 能力。

### 反向代理或 Cloudflare 访问不到宿主机服务

在容器内直接测试源站连通性。Bridge 模式不要使用 `127.0.0.1` 指代宿主机，应使用宿主机局域网 IP、Docker 网桥网关或同网络容器名。

### Web 页面提示未检测到 Docker Socket 或暂不支持在线自升级

面板内在线重建容器依赖访问宿主机 Docker Engine API。若容器未挂载 `/var/run/docker.sock`、设置了 `MSM_DOCKER_SELF_UPDATE=0`、使用了退出自动删除（`--rm` / `AutoRemove`）或运行在无仓库标签的本地临时镜像上，系统会自动降级为宿主机手动更新提示。如需启用面板内一键升级，为容器挂载 `-v /var/run/docker.sock:/var/run/docker.sock:ro` 后重建一次即可；否则直接更新 `.env` 镜像标签并执行 `docker compose pull && docker compose up -d`。

## MikroTik RouterOS v7 容器离线包（`.tar`）

除 Docker Hub 多架构镜像外，每个正式版与 Beta 发布页还会随附专为 MikroTik RouterOS v7 `/container` 定制的精简离线包（基于 Alpine + 静态 `musl` 单二进制，采用经典 Docker v1.2 `.tar` 格式，避免 OCI 索引解析失败，且不包含无用的 `docker-cli` 体积）：

| 架构 | 适用 RouterOS 设备 | 文件名 |
| --- | --- | --- |
| `amd64` | CHR / x86_64 软路由 | `msm-<版本>-routeros-amd64.tar` |
| `arm64` | RB5009 / CCR2004 / CCR2116 / hAP ax | `msm-<版本>-routeros-arm64.tar` |

快速导入示例（建议将文件与 `root-dir` 放在外接 `ext4` 磁盘，避免耗尽路由器内置闪存）：

```shell
# 1. 创建容器虚拟网卡并加入容器网桥
/interface/veth add name=veth-msm address=172.17.0.2/24 gateway=172.17.0.1
/interface/bridge add name=dockers
/interface/bridge/port add bridge=dockers interface=veth-msm

# 2. 挂载持久化数据目录
/container/mounts add name=msm-data src=disk1/msm-data dst=/opt/msm

# 3. 导入离线容器包并开机自启
/container/add file=disk1/msm-<版本>-routeros-arm64.tar interface=veth-msm mounts=msm-data root-dir=disk1/msm-root start-on-boot=yes
/container/start 0
```

如 RouterOS 可直连 Docker Hub，也可直接拉取官方多架构镜像 `msmbox/msm:<版本>`（发布流水线已禁用 provenance/SBOM 并使用 gzip 层兼容 RouterOS 拉取）。

## 支持的架构

MSM 3.x 官方主镜像（`msmbox/msm`）当前支持 64 位架构：

- `linux/amd64`
- `linux/arm64`

（独立子节点镜像 `msmbox/msm-agent` 额外兼容 `linux/arm/v7`。）

Docker 会按宿主架构自动选择匹配清单。如需在非容器环境中部署上述架构，也可参考 [Linux 安装](/zh/guide/install-linux) 或 [OpenWrt 安装](/zh/guide/install-openwrt) 获取静态二进制或软件包。

## 下一步

- [首次使用](/zh/guide/first-use)
- [Docker 管理](/zh/guide/docker-center)
- [系统更新](/zh/guide/update)
- [故障排查](/zh/faq/troubleshooting)
