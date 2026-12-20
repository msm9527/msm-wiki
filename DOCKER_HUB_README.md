# MSM - 家庭网络统一管理平台

MSM 是面向家庭网络与自托管环境的统一管理平台，集成 MosDNS 分流、Clash / Sing-Box 透明代理、域名服务（DDNS / ACME 证书 / 反向代理 / L4 端口转发）、Cloudflare 穿透、自建私网（WireGuard / EasyTier / Tailscale）、Docker Center 与网络诊断工作台。

- **官方文档**: https://doc.msmbox.net/zh/
- **版本发布与下载**: https://github.com/msm9527/msm-wiki/releases
- **问题反馈**: https://github.com/msm9527/msm-wiki/issues

## 支持架构与镜像标签

| 镜像 | 支持平台 | 说明 |
| --- | --- | --- |
| `msmbox/msm` | `linux/amd64`、`linux/arm64` | 主管理平台（Debian 13 运行基线，内置 Docker CLI、Compose 插件、nftables、WireGuard 与网络工具） |
| `msmbox/msm-agent` | `linux/amd64`、`linux/arm64`、`linux/arm/v7` | 独立轻量子节点 Agent（Alpine 3.23 基线，内置 ≤0.5 CPU / 128 MiB 低耗保护与多路复用回连隧道，专用于 Docker Center 远程节点管理） |

- `latest` / `<x.y.z>`：正式稳定版
- `beta-latest` / `beta-<x.y.z>`：Beta 预览版

> MikroTik RouterOS v7 离线容器 `.tar` 包、OpenWrt `.ipk`/`.apk`、PanaBit `.apx` 与老旧 ARMv6（2.x 历史版）请前往 [Releases 页面](https://github.com/msm9527/msm-wiki/releases) 下载。

## 快速开始

### 1. Host 网络模式（推荐，支持透明代理、FakeIP 旁路由与 DNS 53 端口）

> Docker 禁止 `--network host` 与 `--sysctl` 同用；未开启 `--privileged` 时请先在宿主机开启 `net.ipv4.ip_forward=1` 与 `net.ipv6.conf.all.forwarding=1`（或直接添加 `--privileged`）。

```bash
docker run -d \
  --name msm \
  --restart unless-stopped \
  --network host \
  --cap-add NET_ADMIN \
  --cap-add NET_RAW \
  --device /dev/net/tun:/dev/net/tun \
  -e MSM_NETWORK_SCOPE=host \
  -e TZ=Asia/Shanghai \
  -v "$PWD/msm-data:/opt/msm" \
  -v "$PWD/msm-logs:/var/log/msm" \
  msmbox/msm:latest
```

### 2. Macvlan 模式（独立局域网 IP，适合 OpenWrt / NAS 旁路由）

```bash
docker network create -d macvlan \
  --subnet=192.168.1.0/24 --gateway=192.168.1.1 \
  -o parent=br-lan msm-lan

docker run -d \
  --name msm \
  --restart unless-stopped \
  --network msm-lan --ip 192.168.1.250 \
  --cap-add NET_ADMIN \
  --cap-add NET_RAW \
  --device /dev/net/tun:/dev/net/tun \
  --sysctl net.ipv4.ip_forward=1 \
  --sysctl net.ipv6.conf.all.forwarding=1 \
  --sysctl net.ipv6.conf.all.accept_ra=2 \
  --sysctl net.ipv6.conf.default.accept_ra=2 \
  -e TZ=Asia/Shanghai \
  -v "$PWD/msm-data:/opt/msm" \
  -v "$PWD/msm-logs:/var/log/msm" \
  msmbox/msm:latest
```

### 3. Bridge 桥接模式（默认，适合 Web 面板 / 显式代理 / 纯 DNS 映射 / 域名反代 / Docker 管理）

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
  -p 53:53/udp -p 53:53/tcp \
  -p 7890:7890 -p 7891:7891 -p 7892:7892 \
  -p 80:80 -p 443:443 \
  -e TZ=Asia/Shanghai \
  -v "$PWD/msm-data:/opt/msm" \
  -v "$PWD/msm-logs:/var/log/msm" \
  msmbox/msm:latest
```

## 常用端口与环境变量

| 端口 | 用途 |
| --- | --- |
| `7777` | MSM Web 管理界面（支持 HTTP 与 HTTPS） |
| `7778` | 可选 gRPC 接口 |
| `53` / `1053` | MosDNS 解析端口 |
| `7890` / `7891` / `7892` | 代理核心 HTTP / SOCKS5 / Mixed 端口 |
| `80` / `443` | Edge 内置网关 HTTP / HTTPS 入口 |

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MSM_PORT` | `7777` | 管理面板监听端口 |
| `MSM_CONFIG_DIR` | `/opt/msm` | 配置、数据库与受管组件数据目录 |
| `TZ` | `Asia/Shanghai` | 容器时区 |
| `MSM_DOCKER_SELF_UPDATE` | `1`（挂载 `docker.sock` 时自动启用） | 设为 `0` 可禁用面板内 Docker 在线自升级与自动重建 |

> 挂载 `-v /var/run/docker.sock:/var/run/docker.sock:ro` 后，除启用本机 Docker Center 外，还可在 **系统设置 → 系统更新** 中一键在线拉取新版镜像、无损重建容器并在健康检查失败时自动回滚至原容器。

更多 Compose 示例、Docker Socket 挂载权限与子节点 Agent 配置详见 [Docker 部署指南](https://doc.msmbox.net/zh/guide/docker) 与 [Docker 管理文档](https://doc.msmbox.net/zh/guide/docker-center)。
