# 路由器集成总览

MSM 默认以旁路由方式工作。对主路由来说，真正需要完成的只有两件事：

1. 把需要分流设备的 DNS 请求交给 MSM 上的 MosDNS
2. 把 FakeIP 以及你希望强制进入代理的目标网段路由到 MSM

## 接入方式选择

### 方式一：MSM 一键在线接管主路由（推荐）

如果你的主路由是 **爱快（iKuai 3.x / 4.x）**、**MikroTik RouterOS v7** 或 **OpenWrt（LuCI uBus）**，可以直接使用 MSM 内置的**主路由在线联动（仅限局域网 API）**，无需手工逐条录入路由或编写脚本：

- **入口位置**：
  - 首次初始化向导独立可选步骤 **「主路由（可选）」**（也可先跳过，后续随时接入）
  - **仪表盘 / DNS 概览 / 超级融合概览** 顶部「一键接管主路由」卡片
  - **DNS 服务 → 引擎设置 → 局域网主路由工作台**（支持「小白一键模式 ⇄ 专家高级模式」双态切换）
- **自动完成内容**：
  - 自动探测主路由型号、本机双栈 LAN 地址（RouterOS `fe80::` 自动识别并补齐 `%bridge`）与 MSM 设置页当前的双栈 FakeIP 地址池
  - 按本页 Wiki 标准下发 **DHCP DNS + 双栈 FakeIP 静态路由**，并可按需勾选一键同步下方 **公共 DNS / Telegram / Netflix** 补充路由包
  - 在 RouterOS 上自动前置非对称回程与 FakeIP 防火墙放行规则（位于 `fasttrack-connection` 与 `drop invalid` 之前）
  - 自动同步主路由 DHCP 租约设备名到 MSM 客户端列表
- **安全护栏**：
  - **仅限局域网访问**：严格拦截公网、回环及云元数据地址（SSRF 防护）
  - **启动就绪硬门控**：必须等待 MSM、MosDNS 与透明代理核心全部就绪后才允许接管，避免未就绪提前切流导致断网
  - **180 秒 Commit-Confirm 自动回滚**：下发后启动 180 秒倒计时，若失联未确认将自动回滚到接管前快照
  - **一键完整还原（RestoreAll）**：任意时刻可一键清理全部 `msm_*` 受管条目并恢复主路由原始 DHCP DNS

### 方式二：手动配置 / 离线脚本生成

适用于 **UniFi**、其他未内置在线 API 的路由器，或处于离线隔离环境的设备：

- 可按本页及下方各品牌指南手动配置
- 对于 OpenWrt / RouterOS v7 / 爱快，也可以在 MSM 面板 **「局域网主路由离线脚本向导」** 中选择 **「Wiki 标准：Fake-IP 精准静态路由 + DHCP DNS」**，自动填入当前 MSM IP、FakeIP 地址池与所选补充路由包，直接复制幂等接入脚本（爱快提供已预填的 CSV）与无痕回滚脚本，无需手工替换占位符

## 先确认你的拓扑

MSM 文档默认假设 **MosDNS 与当前活动代理核心（Clash 或 Sing-Box）运行在同一台 MSM 主机**。

- **单机部署**：DHCP DNS 和静态路由都指向同一台 MSM 主机
- **分体部署**：DHCP DNS 指向 MosDNS 所在主机；FakeIP、Telegram、Netflix 等静态路由指向透明代理所在主机

::: warning Docker 部署网络边界
若 MSM 运行在 Docker 中并作为旁路由承接主路由指向的 **FakeIP 静态路由**，容器必须使用 **`network_mode: host`** 或 **`macvlan`**，使 MSM 拥有与局域网直达的二层网络地址。默认 **`bridge` NAT 隔离网络**无法承接来自主路由的 FakeIP 静态路由，仅适用于非 FakeIP 纯 DNS 端口映射（`:53`）。详见 [Docker 安装 → 网络模式对比](/zh/guide/docker#bridge-macvlan-host)。
:::

## 变量约定

- `{MSM主机IPv4}`：MSM 在局域网中的 IPv4 地址
- `{MSM主机IPv6}`：MSM 在局域网中的 IPv6 地址，推荐使用 ULA 或 GUA，例如 `fd00::2`
- `{MSM当前FakeIPv4网段}`：MSM 设置页当前显示的 FakeIP IPv4 地址池（新安装默认 `28.0.0.1/8`，写入静态路由时规范为 `28.0.0.0/8`）
- `{MSM当前FakeIPv6网段}`：MSM 设置页当前显示的 FakeIP IPv6 地址池（启用代理 IPv6 时，新安装默认 `fd42:4242:4242::/48`）

::: tip 重要
FakeIP 地址池必须和 MSM 中 MosDNS / 当前活动代理核心实际启用的地址池一致。主路由只负责把这些网段送到 MSM，不负责还原域名。
:::

> 历史安装可能仍沿用兼容值 `f2b0::/18`，MSM 不会自动迁移已有地址池。保存自定义地址池后，以 MSM 设置页显示的实际 IPv4/IPv6 网段为准，并同步更新主路由静态路由。UniFi 的 DHCP/RA、防火墙、IPv6 ICMPv6 和回程边界请参阅 [UniFi + MSM FakeIP 配置](/zh/guide/unifi)。真实 LAN 前缀也不能从 FakeIP 前缀推导。

## 必要配置

### 1. DHCP DNS

默认只下发 MSM 的 **一个 IPv4 DNS** 即可，**备用 DNS 请务必留空**（切勿填写 `114.114.114.114`、`223.5.5.5` 或 `8.8.8.8`，否则终端并发抢答会导致 FakeIP 分流随机失效）。

| 场景 | 建议 |
| --- | --- |
| 标准做法（推荐） | DHCP DNS 仅下发 `{MSM主机IPv4}`，备用 DNS 留空 |
| 双机主备高可用（HA） | 启用 MSM **「双机共用接管地址（VIP）」**，DHCP DNS 与 FakeIP 静态路由统一指向该共用地址（故障 `< 1 秒` 切换、无需续租 DHCP），详见 [双机主备高可用（HA）](/zh/guide/ha-standby) |
| 主路由作为 DNS 转发器 | 主路由上游 DNS 指向 MSM，再由 DHCP 下发主路由地址（但 MosDNS 只能看到主路由 IP，无法按终端分流） |

> IPv4/IPv6 共存指的是 **FakeIP 路由双栈共存**。DHCP DNS 一般只需要下发 MSM 的 IPv4 地址，不需要额外再下发一个 IPv6 DNS；若启用了 IPv6 RA，请确保不要下发绕过 MSM 的运营商 IPv6 DNS。

### 2. FakeIP 静态路由

| 类型 | 目标地址 | 下一跳 |
| --- | --- | --- |
| FakeIP v4 | `{MSM当前FakeIPv4网段}` | `{MSM主机IPv4}` |
| FakeIP v6 | `{MSM当前FakeIPv6网段}` | `{MSM主机IPv6}` |

### 3. 可选的补充路由

以下网段与 MSM 内置一键接管 / 离线脚本向导中的 **官方补充路由包** 以及爱快 CSV 模板保持完全一致，按需启用即可：

#### 公共 DNS

| 类型 | 目标地址 | 下一跳 |
| --- | --- | --- |
| IPv4 | `8.8.8.8/32` | `{MSM主机IPv4}` |
| IPv4 | `8.8.4.4/32` | `{MSM主机IPv4}` |
| IPv4 | `1.1.1.1/32` | `{MSM主机IPv4}` |
| IPv4 | `1.0.0.1/32` | `{MSM主机IPv4}` |
| IPv6 | `2001:4860:4860::8888/128` | `{MSM主机IPv6}` |
| IPv6 | `2001:4860:4860::8844/128` | `{MSM主机IPv6}` |
| IPv6 | `2606:4700:4700::1111/128` | `{MSM主机IPv6}` |
| IPv6 | `2606:4700:4700::1001/128` | `{MSM主机IPv6}` |

::: warning 适用条件：Linux TUN 模式与 `nftables`（`TProxy + Redirect`）模式的接管差异
上述静态路由把终端发往 Google / Cloudflare 公共 DNS IP 的报文转交给 MSM 后，MSM 主机侧的实际接管行为取决于当前透明代理模式：

- **Linux TUN 模式（及 macOS TUN）**：MSM 默认在 `tun.route-address`（内核路由表 `2022`）与 `tun.dns-hijack`（Sing-Box 为 `hijack-dns` 路由规则）中同时覆盖 `8.8.8.8/32`、`8.8.4.4/32`、`1.1.1.1/32`、`1.0.0.1/32` 四条目标（自 **MSM `2.11.0`** 起补齐全部四条并对 `dns-hijack` 与 `route-address` 自动做覆盖一致性校验；启动对账、保存设置、模板同步与核心升级均无损保留用户追加的自定义 TUN 网段与 `device`/`mtu` 等参数）。在此模式下，发往这四个 IP 的 **明文 `UDP/TCP 53`**（由 TUN DNS 劫持返回 FakeIP）以及 **DoH `443` / DoT `853`** 都会直接进入 TUN，不会折返主路由。
- **Linux `nftables` 模式（默认 `TProxy + Redirect`）**：MSM 受管 `nftables` 链默认对 `UDP/TCP 53` 放行（`dport 53 return`，避免劫持本机 MosDNS 上游查询），因此这四条 `/32` 静态路由在 `nftables` 模式下**仅接管发往它们的 DoH（`443`）/ DoT（`853`）等非 53 端口流量**。若局域网终端写死了 `8.8.8.8:53` 等明文 DNS 且主路由未做 53 端口重定向，明文 `UDP/TCP 53` 报文到达 MSM 后会按默认网关折返主路由并超时；此时请在主路由配置 **LAN `UDP/TCP 53` DNAT 重定向至 `{MSM主机IPv4}:53`**（由 MosDNS 直接应答并保留真实客户端 IP），或将 MSM 切换为 **TUN 模式**。
:::

#### Telegram

Telegram 客户端会直接连接内置的数据中心 IP（不走域名解析），开启以下补充路由可确保收发与媒体连接稳定进入代理：

| 类型 | 目标地址 | 下一跳 |
| --- | --- | --- |
| IPv4 | `149.154.160.0/20` | `{MSM主机IPv4}` |
| IPv4 | `91.105.192.0/23` | `{MSM主机IPv4}` |
| IPv4 | `91.108.4.0/22` | `{MSM主机IPv4}` |
| IPv4 | `91.108.8.0/22` | `{MSM主机IPv4}` |
| IPv4 | `91.108.12.0/22` | `{MSM主机IPv4}` |
| IPv4 | `91.108.16.0/22` | `{MSM主机IPv4}` |
| IPv4 | `91.108.20.0/22` | `{MSM主机IPv4}` |
| IPv4 | `91.108.56.0/22` | `{MSM主机IPv4}` |
| IPv4 | `95.161.64.0/20` | `{MSM主机IPv4}` |
| IPv4 | `185.76.151.0/24` | `{MSM主机IPv4}` |
| IPv6 | `2001:b28:f23d::/48` | `{MSM主机IPv6}` |
| IPv6 | `2001:b28:f23f::/48` | `{MSM主机IPv6}` |
| IPv6 | `2001:b28:f23c::/48` | `{MSM主机IPv6}` |
| IPv6 | `2001:67c:4e8::/48` | `{MSM主机IPv6}` |
| IPv6 | `2a0a:f280::/32` | `{MSM主机IPv6}` |

#### Netflix（含 GoogleVoice）

适用于使用 IP 直连校验或特定 CDN 段的流媒体与语音客户端：

| 类型 | 目标地址 | 下一跳 |
| --- | --- | --- |
| IPv4 | `23.23.189.144/28` | `{MSM主机IPv4}` |
| IPv4 | `23.246.0.0/18` | `{MSM主机IPv4}` |
| IPv4 | `34.195.253.0/25` | `{MSM主机IPv4}` |
| IPv4 | `37.77.184.0/21` | `{MSM主机IPv4}` |
| IPv4 | `38.72.126.0/24` | `{MSM主机IPv4}` |
| IPv4 | `45.57.0.0/17` | `{MSM主机IPv4}` |
| IPv4 | `52.24.178.0/24` | `{MSM主机IPv4}` |
| IPv4 | `52.26.0.0/15` | `{MSM主机IPv4}` |
| IPv4 | `52.35.140.0/24` | `{MSM主机IPv4}` |
| IPv4 | `54.204.25.0/28` | `{MSM主机IPv4}` |
| IPv4 | `54.213.167.0/24` | `{MSM主机IPv4}` |
| IPv4 | `64.120.128.0/17` | `{MSM主机IPv4}` |
| IPv4 | `66.197.128.0/17` | `{MSM主机IPv4}` |
| IPv4 | `69.53.224.0/19` | `{MSM主机IPv4}` |
| IPv4 | `103.87.204.0/22` | `{MSM主机IPv4}` |
| IPv4 | `108.175.32.0/20` | `{MSM主机IPv4}` |
| IPv4 | `185.2.220.0/22` | `{MSM主机IPv4}` |
| IPv4 | `185.9.188.0/22` | `{MSM主机IPv4}` |
| IPv4 | `192.173.64.0/18` | `{MSM主机IPv4}` |
| IPv4 | `198.38.96.0/19` | `{MSM主机IPv4}` |
| IPv4 | `198.45.48.0/20` | `{MSM主机IPv4}` |
| IPv4 | `203.75.80.0/24` | `{MSM主机IPv4}` |
| IPv4 | `203.198.13.0/24` | `{MSM主机IPv4}` |
| IPv4 | `203.198.80.0/24` | `{MSM主机IPv4}` |
| IPv4 | `207.45.72.0/22` | `{MSM主机IPv4}` |
| IPv4 | `208.75.76.0/22` | `{MSM主机IPv4}` |
| IPv4 | `210.0.153.0/24` | `{MSM主机IPv4}` |
| IPv4 | `216.239.36.0/24`（GoogleVoice） | `{MSM主机IPv4}` |
| IPv6 | `2607:fb10::/32` | `{MSM主机IPv6}` |
| IPv6 | `2620:0:ef0::/48` | `{MSM主机IPv6}` |
| IPv6 | `2620:10c:7000::/44` | `{MSM主机IPv6}` |
| IPv6 | `2a00:86c0::/32` | `{MSM主机IPv6}` |
| IPv6 | `2a00:86c0:3a00::/39` | `{MSM主机IPv6}` |
| IPv6 | `2a00:86c0:3c00::/38` | `{MSM主机IPv6}` |
| IPv6 | `2a03:5640::/33` | `{MSM主机IPv6}` |
| IPv6 | `2406:da00::/32` | `{MSM主机IPv6}` |
| IPv6 | `2406:da14::/32` | `{MSM主机IPv6}` |

## 路由策略约定

MSM 在 **FakeIP 模式（`hybrid` / `fake_ip`，绝大多数场景默认推荐）**下统一采用 **「主路由 DHCP DNS + 精确静态路由」**（在线 API 对应「Wiki 标准模式 / 仅接管 DNS 与 FakeIP 路由」，离线脚本对应 `fakeip_only`）：

- IPv4 网段直接指向 `{MSM主机IPv4}`
- IPv6 网段直接指向 `{MSM主机IPv6}`
- 国内直连与局域网内网流量 100% 走主路由硬件转发，不经过旁路由，无需配置 `mangle`、`routing rule` 或额外路由表
- 仅在明确停用 FakeIP（如 `real_ip` 模式）且需要将局域网或指定设备的全部外网流量送入 MSM 时，才按需在主路由工作台中选用可选的 **「全量旁路由策略路由」** 模式

## 验证方式

1. 客户端执行 `nslookup google.com` 或 `dig A google.com`，结果应落在 `{MSM当前FakeIPv4网段}`。
2. 启用 IPv6 时，再执行 `dig AAAA google.com`，结果应落在 `{MSM当前FakeIPv6网段}`。
3. 白名单设备可以访问国外站点，非白名单设备保持原有直连策略。
4. 如果是分体部署，确认“DNS 指向 MosDNS 主机，路由指向代理主机”没有配反。
5. **启用了公共 DNS `/32` 补充路由时**：
   - **TUN 模式**：在 MSM 主机执行 `ip -4 route show table 2022`，确认 `8.8.8.8`、`8.8.4.4`、`1.1.1.1`、`1.0.0.1` 与 FakeIP 网段均经 TUN 接口（如 `Meta` 或 `tun-msm`）转发；再从主路由或客户端逐个验证四个目标均返回 FakeIP 且无折返：
     ```sh
     for resolver in 8.8.8.8 8.8.4.4 1.1.1.1 1.0.0.1; do
       nslookup -type=A example.com "$resolver"
     done
     ```
   - **`nftables` 模式**：若已同时在主路由配置 LAN `53` 端口 DNAT 至 `{MSM主机IPv4}:53`，在局域网客户端执行上述循环查询应全部由 MosDNS 返回 FakeIP（注意：主路由本机发起的 `OUTPUT` 查询通常不经过针对 `lan` 入接口的 `PREROUTING` DNAT 规则，请从局域网客户端测试）。

## 常见问题

### 为什么只改 DNS 还不够？

因为 FakeIP 是虚拟地址。没有对应静态路由时，客户端访问当前 FakeIP 地址池会被主路由按默认路由处理，结果要么丢包，要么直接出 WAN，无法回到 MSM 还原域名。

### 为什么启用公共 DNS 补充路由后，部分或全部 `UDP/53` 查询折返并超时？

抓包可见报文在主路由与 MSM 之间出现 `主路由 → MSM → 主路由`（TTL 递减）折返，通常对应以下两种情况：

1. **Linux Clash TUN 模式运行在 MSM `2.11.0` 之前版本**：旧版默认 `tun.route-address` 仅写入了 `8.8.8.8/32` 和 `1.1.1.1/32`，漏掉了 `8.8.4.4/32` 与 `1.0.0.1/32`（且重启对账时可能覆盖手工追加的 TUN 网段），导致缺失的两条目标未进入路由表 `2022` 而按默认网关退回主路由。升级至 **MSM `2.11.0` 及以上版本**后会自动补齐四条 `/32`、校验 `dns-hijack` 与 `route-address` 一致性，并无损保留自定义 TUN 网段。
2. **MSM 运行在 Linux `nftables`（`TProxy + Redirect`）模式**：`nftables` 模式默认对 `UDP/TCP 53` 放行，四条 `/32` 静态路由只接管 DoH `443` / DoT `853`。如需接管硬编码明文 `:53` 请求，请在主路由将 LAN `UDP/TCP 53` DNAT 重定向到 `{MSM主机IPv4}:53`，或将 MSM 切换为 TUN 模式。

### 为什么开了 IPv6 还访问不了 AAAA 目标？

通常是以下几种原因：

- 主路由没有添加 MSM 设置页显示的 FakeIP IPv6 地址池
- MSM 主机没有稳定可达的 IPv6 地址（RouterOS 上使用 `fe80::` 链路本地地址时缺少 `%bridge` 接口后缀）
- 路由器把 FakeIP 地址池指到了 DNS 主机，而不是真正做透明代理的主机
- 当前活动代理核心的 FakeIP v6 网段与路由器配置不一致

## 选择你的路由器系统

- [RouterOS 配置](/zh/guide/routeros)
- [爱快配置](/zh/guide/ikuai)
- [OpenWrt 配置](/zh/guide/openwrt)
- [UniFi 配置](/zh/guide/unifi)
