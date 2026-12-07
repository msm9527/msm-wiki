# 路由器集成总览

MSM 默认以旁路由方式工作。对主路由来说，真正需要完成的只有两件事：

1. 把需要分流设备的 DNS 请求交给 MSM 上的 MosDNS
2. 把 FakeIP 以及你希望强制进入代理的目标网段路由到 MSM

## 先确认你的拓扑

MSM 文档默认假设 **MosDNS 与当前活动代理核心（Clash 或 Sing-Box）运行在同一台 MSM 主机**。

- **单机部署**：DHCP DNS 和静态路由都指向同一台 MSM 主机
- **分体部署**：DHCP DNS 指向 MosDNS 所在主机；FakeIP、Telegram、Netflix 等静态路由指向透明代理所在主机

## 变量约定

- `{MSM主机IPv4}`：MSM 在局域网中的 IPv4 地址
- `{MSM主机IPv6}`：MSM 在局域网中的 IPv6 地址，推荐使用 ULA 或 GUA，例如 `fd00::2`
- `{MSM当前FakeIPv4网段}`：MSM 设置页当前显示的 FakeIP IPv4 地址池
- `{MSM当前FakeIPv6网段}`：MSM 设置页当前显示的 FakeIP IPv6 地址池（启用 IPv6 时）

::: tip 重要
FakeIP 地址池必须和 MSM 中 MosDNS / 当前活动代理核心实际启用的地址池一致。主路由只负责把这些网段送到 MSM，不负责还原域名。
:::

> 这些是旧安装的兼容示例，不是每台 MSM 的固定值。保存自定义地址池后，以 MSM 设置页显示的实际 IPv4/IPv6 网段为准，并同步修改主路由静态路由。UniFi 的 DHCP/RA、防火墙、IPv6 ICMPv6 和回程边界请继续参阅 [UniFi + MSM FakeIP 配置](/zh/guide/unifi)。真实 LAN 前缀也不能从 FakeIP 前缀推导。

## 必要配置

### 1. DHCP DNS

默认只下发 MSM 的 **一个 IPv4 DNS** 即可。

| 场景 | 建议 |
| --- | --- |
| 标准做法 | DHCP DNS 下发 `{MSM主机IPv4}` |
| 主路由作为 DNS 转发器 | 主路由上游 DNS 指向 MSM，再由 DHCP 下发主路由地址 |

> IPv4/IPv6 共存指的是 **FakeIP 路由双栈共存**。DHCP DNS 一般只需要下发 MSM 的 IPv4 地址，不需要额外再下发一个 IPv6 DNS。

### 2. FakeIP 静态路由

| 类型 | 目标地址 | 下一跳 |
| --- | --- | --- |
| FakeIP v4 | `{MSM当前FakeIPv4网段}` | `{MSM主机IPv4}` |
| FakeIP v6 | `{MSM当前FakeIPv6网段}` | `{MSM主机IPv6}` |

### 3. 可选的补充路由

这些网段不是每个网络都必须配置，但在一些 FakeIP 规则集里会一起用到。

#### 公共 DNS

| 目标地址 | 下一跳 |
| --- | --- |
| `8.8.8.8/32` | `{MSM主机IPv4}` |
| `8.8.4.4/32` | `{MSM主机IPv4}` |
| `1.1.1.1/32` | `{MSM主机IPv4}` |
| `1.0.0.1/32` | `{MSM主机IPv4}` |

::: warning 适用条件：Linux TUN 模式与 `nftables`（`TProxy + Redirect`）模式的接管差异
上述四条 `/32` 静态路由把终端发往 Google / Cloudflare 公共 DNS IP 的报文转交给 `{MSM主机IPv4}` 后，MSM 主机侧的实际接管行为取决于当前透明代理模式：

- **Linux TUN 模式（及 macOS TUN）**：MSM 默认在 `tun.route-address`（内核路由表 `2022`）与 `tun.dns-hijack`（Sing-Box 为 `hijack-dns` 路由规则）中同时覆盖 `8.8.8.8/32`、`8.8.4.4/32`、`1.1.1.1/32`、`1.0.0.1/32` 四条目标（自 **MSM `2.10.21`** 起补齐全部四条并对 `dns-hijack` 与 `route-address` 自动做覆盖一致性校验；启动对账、保存设置、模板同步与核心升级均无损保留用户追加的自定义 TUN 网段与 `device`/`mtu` 等参数）。在此模式下，发往这四个 IP 的 **明文 `UDP/TCP 53`**（由 TUN DNS 劫持返回 FakeIP）以及 **DoH `443` / DoT `853`** 都会直接进入 TUN，不会折返主路由。
- **Linux `nftables` 模式（默认 `TProxy + Redirect`）**：MSM 受管 `nftables` 链默认对 `UDP/TCP 53` 放行（`dport 53 return`，避免劫持本机 MosDNS 上游查询），因此这四条 `/32` 静态路由在 `nftables` 模式下**仅接管发往它们的 DoH（`443`）/ DoT（`853`）等非 53 端口流量**。若局域网终端写死了 `8.8.8.8:53` 等明文 DNS 且主路由未做 53 端口重定向，明文 `UDP/TCP 53` 报文到达 MSM 后会按默认网关折返主路由并超时；此时请在主路由配置 **LAN `UDP/TCP 53` DNAT 重定向至 `{MSM主机IPv4}:53`**（由 MosDNS 直接应答并保留真实客户端 IP），或将 MSM 切换为 **TUN 模式**。
:::

#### Telegram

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
| IPv6 | `2001:b28:f23d::/48` | `{MSM主机IPv6}` |
| IPv6 | `2001:b28:f23f::/48` | `{MSM主机IPv6}` |
| IPv6 | `2001:b28:f23c::/48` | `{MSM主机IPv6}` |
| IPv6 | `2001:67c:4e8::/48` | `{MSM主机IPv6}` |
| IPv6 | `2a0a:f280::/32` | `{MSM主机IPv6}` |

#### Netflix

| 目标地址 | 下一跳 |
| --- | --- |
| `23.246.0.0/18` | `{MSM主机IPv4}` |
| `37.77.184.0/21` | `{MSM主机IPv4}` |
| `45.57.0.0/17` | `{MSM主机IPv4}` |
| `64.120.128.0/17` | `{MSM主机IPv4}` |
| `66.197.128.0/17` | `{MSM主机IPv4}` |
| `69.53.224.0/19` | `{MSM主机IPv4}` |
| `103.87.204.0/22` | `{MSM主机IPv4}` |
| `108.175.32.0/20` | `{MSM主机IPv4}` |
| `185.2.220.0/22` | `{MSM主机IPv4}` |
| `185.9.188.0/22` | `{MSM主机IPv4}` |
| `192.173.64.0/18` | `{MSM主机IPv4}` |
| `198.38.96.0/19` | `{MSM主机IPv4}` |
| `198.45.48.0/20` | `{MSM主机IPv4}` |
| `207.45.72.0/22` | `{MSM主机IPv4}` |
| `208.75.76.0/22` | `{MSM主机IPv4}` |
| `210.0.153.0/24` | `{MSM主机IPv4}` |
| `185.76.151.0/24` | `{MSM主机IPv4}` |

## 路由策略约定

MSM 文档统一按“主路由直接添加静态路由”来写：

- IPv4 网段直接指向 `{MSM主机IPv4}`
- IPv6 网段直接指向 `{MSM主机IPv6}`
- 不把 `mangle`、`routing rule`、策略路由当作 MSM 的标准接入方式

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

1. **Linux Clash TUN 模式运行在 MSM `2.10.21` 之前版本**：旧版默认 `tun.route-address` 仅写入了 `8.8.8.8/32` 和 `1.1.1.1/32`，漏掉了 `8.8.4.4/32` 与 `1.0.0.1/32`（且重启对账时可能覆盖手工追加的 TUN 网段），导致缺失的两条目标未进入路由表 `2022` 而按默认网关退回主路由。升级至 **MSM `2.10.21` 及以上版本**后会自动补齐四条 `/32`、校验 `dns-hijack` 与 `route-address` 一致性，并无损保留自定义 TUN 网段。
2. **MSM 运行在 Linux `nftables`（`TProxy + Redirect`）模式**：`nftables` 模式默认对 `UDP/TCP 53` 放行，四条 `/32` 静态路由只接管 DoH `443` / DoT `853`。如需接管硬编码明文 `:53` 请求，请在主路由将 LAN `UDP/TCP 53` DNAT 重定向到 `{MSM主机IPv4}:53`，或将 MSM 切换为 TUN 模式。

### 为什么开了 IPv6 还访问不了 AAAA 目标？

通常是以下几种原因：

- 主路由没有添加 MSM 设置页显示的 FakeIP IPv6 地址池
- MSM 主机没有稳定可达的 IPv6 地址
- 路由器把 FakeIP 地址池指到了 DNS 主机，而不是真正做透明代理的主机
- 当前活动代理核心的 FakeIP v6 网段与路由器配置不一致

## 选择你的路由器系统

- [RouterOS 配置](/zh/guide/routeros)
- [爱快配置](/zh/guide/ikuai)
- [OpenWrt 配置](/zh/guide/openwrt)
- [UniFi 配置](/zh/guide/unifi)
