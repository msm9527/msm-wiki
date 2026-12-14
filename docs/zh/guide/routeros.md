# RouterOS 配置指南

适用于 MikroTik RouterOS v7（WinBox / WebFig / CLI / REST API）。

本文默认 **MosDNS 与当前活动代理核心（Clash 或 Sing-Box）运行在同一台 MSM 主机**。如果你是分体部署，请记住两条原则：

- DHCP DNS 指向 MosDNS 所在主机
- FakeIP、Telegram、Netflix 等静态路由指向透明代理所在主机

## 方式一：MSM 一键在线接管（推荐）

MSM 已内置 **RouterOS v7 REST API** 在线联动能力，无需手写 CLI 命令即可自动完成全部配置：

1. 在 RouterOS 确认已启用 REST API 入口（`/ip/service` 中的 `www` 或 `www-ssl`，RouterOS 版本 ≥ `7.1`）。
2. 在 MSM 初始化向导 **「主路由（可选）」**、仪表盘一键接管卡片或 **DNS 服务 → 引擎设置 → 主路由工作台** 输入 RouterOS 局域网地址及管理员账号密码。
3. 确认推荐的 **Wiki 标准模式（DHCP DNS + 双栈 FakeIP 静态路由）**，按需勾选 **Telegram / 公共 DNS / Netflix** 补充路由包，点击 **一键接管**。
4. MSM 会自动完成以下动作并启用 **180 秒 Commit-Confirm 防断网自动回滚**：
   - 将局域网 DHCP Server Network 的 `dns-server` 指向 MSM
   - 批量同步 IPv4 / IPv6 FakeIP 与所选补充静态路由（若 MSM 本机仅配置 `fe80::` 链路本地 IPv6，自动探测 RouterOS LAN 网桥名并补全 `%bridge` 后缀）
   - 自动在 `forward` 链的 `fasttrack-connection` 与 `drop connection-state=invalid` 之前前置 `msm_allow_asymmetric_reply` 与 `msm_fakeip_accept` 放行规则，防止默认防火墙拦截非对称 TCP 回包
   - 自动同步 RouterOS DHCP 租约设备名到 MSM 客户端列表
5. 在 180 秒倒计时内验证访问正常后点击 **「确认永久保留」**；任意时刻也可点击 **「一键恢复主路由原状」** 无痕清理所有 `msm_*` 受管条目。

::: tip 离线环境可直接用 MSM 离线脚本向导
如果 RouterOS 未开启 REST API 或处于隔离环境，也可以在 MSM 面板 **「局域网主路由离线脚本向导」** 中选择 **MikroTik RouterOS v7 + Wiki 标准 Fake-IP 静态路由**，直接复制已自动填入本机 IP 与 FakeIP 池的完整幂等脚本与回滚脚本。
:::

## 方式二：CLI 手动配置（标准静态路由）

### 变量约定

- `{MSM主机IPv4}`：MSM 主机的 IPv4 地址
- `{MSM主机IPv6}`：MSM 主机的 IPv6 地址，推荐使用 ULA 或 GUA，例如 `fd00:20::2`
- `{MSM当前FakeIPv4网段}`：以 MSM 当前设置页为准（新安装默认规范为 `28.0.0.0/8`）
- `{MSM当前FakeIPv6网段}`：以 MSM 当前设置页为准（启用代理 IPv6 时，新安装默认 `fd42:4242:4242::/48`）

### 示例环境

- RouterOS 网关 IPv4：`192.168.20.1`
- MSM 主机 IPv4：`192.168.20.2`
- RouterOS LAN IPv6：`fd00:20::1/64`
- MSM 主机 IPv6：`fd00:20::2/64`

::: tip 重要
RouterOS 的 IPv6 静态路由下一跳最好使用 ULA 或 GUA。若只能使用 link-local 地址，RouterOS 官方文档要求显式指定接口，例如 `fe80::1234%bridge`，否则路由不会变为 `active`。
:::

下面的网段和地址都是示例。将 FakeIP 地址池替换为 MSM 设置页当前值；修改地址池、MSM 地址或 IPv6 开关后，必须同步修改 RouterOS 路由。

### 配置原则

MSM 在 RouterOS 上对 **FakeIP 模式**只采用一种标准接入方式：**主路由直接添加静态路由 + DHCP DNS**。

- DHCP DNS 指向 MSM（勿填公网备用 DNS）
- IPv4 目标网段直接指向 `{MSM主机IPv4}`
- IPv6 目标网段直接指向 `{MSM主机IPv6}`

`mangle`、`routing rule`、额外路由表等策略路由写法不作为 MSM FakeIP 的 RouterOS 标准配置（仅在停用 FakeIP 的 `real_ip` 全量旁路由策略场景才按需使用）。

### 步骤一：配置 DHCP DNS

#### 推荐方式：客户端直接使用 MSM 作为 DNS

```shell
# 将 192.168.20.0/24 替换为你的实际 LAN 网段（使用 [find address=...] 无需先执行 print）
/ip dhcp-server network set [find address="192.168.20.0/24"] dns-server={MSM主机IPv4}
```

- 优点：链路最短，MosDNS 能直接识别客户端源地址
- 适合：绝大多数家庭网络

### 步骤二：添加 FakeIP 静态路由

```shell
/ip route
add distance=1 dst-address={MSM当前FakeIPv4网段} gateway={MSM主机IPv4} comment="msm_fakeip_route"
add distance=1 dst-address=8.8.8.8/32 gateway={MSM主机IPv4} comment="msm_dns_route"
add distance=1 dst-address=8.8.4.4/32 gateway={MSM主机IPv4} comment="msm_dns_route"
add distance=1 dst-address=1.1.1.1/32 gateway={MSM主机IPv4} comment="msm_dns_route"
add distance=1 dst-address=1.0.0.1/32 gateway={MSM主机IPv4} comment="msm_dns_route"

/ipv6 route
add distance=1 dst-address={MSM当前FakeIPv6网段} gateway={MSM主机IPv6} comment="msm_fakeip_v6_route"
add distance=1 dst-address=2001:4860:4860::8888/128 gateway={MSM主机IPv6} comment="msm_dns_v6_route"
add distance=1 dst-address=2001:4860:4860::8844/128 gateway={MSM主机IPv6} comment="msm_dns_v6_route"
add distance=1 dst-address=2606:4700:4700::1111/128 gateway={MSM主机IPv6} comment="msm_dns_v6_route"
add distance=1 dst-address=2606:4700:4700::1001/128 gateway={MSM主机IPv6} comment="msm_dns_v6_route"
```

上面已经覆盖了 MSM 最常见的 FakeIP v4 / v6 以及公共 DNS 绕行配置（公共 DNS `/32` 在 Linux `nftables` 与 TUN 模式下的 `:53` 差异见 [路由器集成总览](/zh/guide/router-integration#公共-dns)）。

### 步骤三：可选补充网段

如果你的规则里还需要 Telegram、Netflix（含 GoogleVoice）等目的网段，可继续添加（与 MSM 内置一键路由包完全一致）：

```shell
/ip route
# Telegram (10 条 IPv4)
add distance=3 dst-address=149.154.160.0/20 gateway={MSM主机IPv4} comment="msm_telegram_route"
add distance=3 dst-address=91.105.192.0/23 gateway={MSM主机IPv4} comment="msm_telegram_route"
add distance=3 dst-address=91.108.4.0/22 gateway={MSM主机IPv4} comment="msm_telegram_route"
add distance=3 dst-address=91.108.8.0/22 gateway={MSM主机IPv4} comment="msm_telegram_route"
add distance=3 dst-address=91.108.12.0/22 gateway={MSM主机IPv4} comment="msm_telegram_route"
add distance=3 dst-address=91.108.16.0/22 gateway={MSM主机IPv4} comment="msm_telegram_route"
add distance=3 dst-address=91.108.20.0/22 gateway={MSM主机IPv4} comment="msm_telegram_route"
add distance=3 dst-address=91.108.56.0/22 gateway={MSM主机IPv4} comment="msm_telegram_route"
add distance=3 dst-address=95.161.64.0/20 gateway={MSM主机IPv4} comment="msm_telegram_route"
add distance=3 dst-address=185.76.151.0/24 gateway={MSM主机IPv4} comment="msm_telegram_route"
# Netflix & GoogleVoice (28 条 IPv4)
add distance=3 dst-address=23.23.189.144/28 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=23.246.0.0/18 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=34.195.253.0/25 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=37.77.184.0/21 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=38.72.126.0/24 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=45.57.0.0/17 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=52.24.178.0/24 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=52.26.0.0/15 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=52.35.140.0/24 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=54.204.25.0/28 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=54.213.167.0/24 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=64.120.128.0/17 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=66.197.128.0/17 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=69.53.224.0/19 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=103.87.204.0/22 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=108.175.32.0/20 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=185.2.220.0/22 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=185.9.188.0/22 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=192.173.64.0/18 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=198.38.96.0/19 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=198.45.48.0/20 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=203.75.80.0/24 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=203.198.13.0/24 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=203.198.80.0/24 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=207.45.72.0/22 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=208.75.76.0/22 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=210.0.153.0/24 gateway={MSM主机IPv4} comment="msm_netflix_route"
add distance=3 dst-address=216.239.36.0/24 gateway={MSM主机IPv4} comment="msm_netflix_route"

/ipv6 route
# Telegram (5 条 IPv6)
add distance=3 dst-address=2001:b28:f23d::/48 gateway={MSM主机IPv6} comment="msm_telegram_v6_route"
add distance=3 dst-address=2001:b28:f23f::/48 gateway={MSM主机IPv6} comment="msm_telegram_v6_route"
add distance=3 dst-address=2001:b28:f23c::/48 gateway={MSM主机IPv6} comment="msm_telegram_v6_route"
add distance=3 dst-address=2001:67c:4e8::/48 gateway={MSM主机IPv6} comment="msm_telegram_v6_route"
add distance=3 dst-address=2a0a:f280::/32 gateway={MSM主机IPv6} comment="msm_telegram_v6_route"
# Netflix (9 条 IPv6)
add distance=3 dst-address=2607:fb10::/32 gateway={MSM主机IPv6} comment="msm_netflix_v6_route"
add distance=3 dst-address=2620:0:ef0::/48 gateway={MSM主机IPv6} comment="msm_netflix_v6_route"
add distance=3 dst-address=2620:10c:7000::/44 gateway={MSM主机IPv6} comment="msm_netflix_v6_route"
add distance=3 dst-address=2a00:86c0::/32 gateway={MSM主机IPv6} comment="msm_netflix_v6_route"
add distance=3 dst-address=2a00:86c0:3a00::/39 gateway={MSM主机IPv6} comment="msm_netflix_v6_route"
add distance=3 dst-address=2a00:86c0:3c00::/38 gateway={MSM主机IPv6} comment="msm_netflix_v6_route"
add distance=3 dst-address=2a03:5640::/33 gateway={MSM主机IPv6} comment="msm_netflix_v6_route"
add distance=3 dst-address=2406:da00::/32 gateway={MSM主机IPv6} comment="msm_netflix_v6_route"
add distance=3 dst-address=2406:da14::/32 gateway={MSM主机IPv6} comment="msm_netflix_v6_route"
```

### 步骤四：默认防火墙 FastTrack 与 `drop invalid` 放行规则（重要） {#firewall-fasttrack-invalid}

::: warning 实机高频踩坑：RouterOS 默认防火墙会丢弃非对称 FakeIP TCP 连接
旁路由与局域网客户端处于同一子网时，客户端发往 FakeIP 的去程经过 `客户端 → RouterOS → MSM`，但回包默认由 MSM 直接返回客户端，RouterOS 连接跟踪（Conntrack）只看到单向报文，会将后续 TCP ACK/数据包判定为 `connection-state=invalid`。若 RouterOS 的 `forward` 链保留了默认的 `action=fasttrack-connection` 或 `action=drop connection-state=invalid` 规则，**FakeIP 网页与代理连接会在握手后直接卡死或超时**。
:::

使用 **方式一（MSM 一键在线接管）** 或 **MSM 离线脚本向导**时，以下放行规则会自动写入并前置到 `fasttrack-connection` 与 `drop invalid` 之前；手工配置请执行：

```shell
# 放行 MSM 非对称回程与 FakeIP 转发，并自动前置到 fasttrack-connection 与 drop invalid 之前
/ip firewall filter remove [find comment~"^msm_"]
/ip firewall filter add chain=forward src-address={MSM主机IPv4} connection-state=invalid action=accept comment="msm_allow_asymmetric_reply"
/ip firewall filter add chain=forward dst-address={MSM当前FakeIPv4网段} action=accept comment="msm_fakeip_accept"
{ :local msmAnchor ""; :foreach r in=[/ip firewall filter find chain=forward] do={ :if ($msmAnchor = "" && ![/ip firewall filter get $r disabled] && ![/ip firewall filter get $r dynamic]) do={ :local act [/ip firewall filter get $r action]; :local cs [:tostr [/ip firewall filter get $r connection-state]]; :if ($act = "fasttrack-connection" || (($act = "drop" || $act = "reject") && [:typeof [:find $cs "invalid"]] = "num")) do={ :set msmAnchor $r } } }; :if ($msmAnchor != "") do={ /ip firewall filter move [find comment="msm_allow_asymmetric_reply"] destination=$msmAnchor; /ip firewall filter move [find comment="msm_fakeip_accept"] destination=$msmAnchor } }
```

启用 IPv6 时，同理在 `/ipv6 firewall filter` 添加并前置：

```shell
# {MSM主机IPv6纯地址} 不含 %bridge 后缀
/ipv6 firewall filter remove [find comment~"^msm_"]
/ipv6 firewall filter add chain=forward src-address={MSM主机IPv6纯地址} connection-state=invalid action=accept comment="msm_allow_asymmetric_reply_v6"
/ipv6 firewall filter add chain=forward dst-address={MSM当前FakeIPv6网段} action=accept comment="msm_fakeip_accept_v6"
{ :local msmAnchor6 ""; :foreach r in=[/ipv6 firewall filter find chain=forward] do={ :if ($msmAnchor6 = "" && ![/ipv6 firewall filter get $r disabled] && ![/ipv6 firewall filter get $r dynamic]) do={ :local act [/ipv6 firewall filter get $r action]; :local cs [:tostr [/ipv6 firewall filter get $r connection-state]]; :if (($act = "drop" || $act = "reject") && [:typeof [:find $cs "invalid"]] = "num") do={ :set msmAnchor6 $r } } }; :if ($msmAnchor6 != "") do={ /ipv6 firewall filter move [find comment="msm_allow_asymmetric_reply_v6"] destination=$msmAnchor6; /ipv6 firewall filter move [find comment="msm_fakeip_accept_v6"] destination=$msmAnchor6 } }
```

> 此外，Linux `nftables` 模式下的 MSM 也支持在 **系统设置 → 经主路由网关回程（`via_gateway`）** 开启对称回程，让 FakeIP 回包经 RouterOS 返回以保持严格状态对称（同时在 RouterOS 关闭 LAN 接口的 ICMP Redirect 发送）。

## 不要使用的方式

以下做法不作为 MSM FakeIP 模式的 RouterOS 标准文档内容：

- `mangle mark-routing`
- `routing rule`
- 额外 routing table
- 为 FakeIP 单独设计的策略路由

这些做法常见于非 FakeIP 的全量旁路由或复杂 RouterOS 自定义方案，但对 MSM 的标准 FakeIP 接入来说，只会增加 FastTrack、Conntrack、排错路径和配置维护的复杂度。

## 验证

### 客户端验证

```bash
nslookup google.com
dig AAAA google.com
```

- `nslookup google.com` 应返回 MSM 当前 FakeIP v4 网段内的地址
- `dig AAAA google.com` 应返回 MSM 当前 FakeIP v6 网段内的地址（启用 IPv6 时）

### RouterOS 侧验证

```shell
/ip route print detail where dst-address={MSM当前FakeIPv4网段}
/ipv6 route print detail where dst-address={MSM当前FakeIPv6网段}
/ip firewall filter print where chain=forward
```

- 确认 FakeIP v4 / v6 路由都存在且处于 `active` 状态
- 确认下一跳分别指向正确的 MSM IPv4 / IPv6 地址
- 确认 `msm_allow_asymmetric_reply` / `msm_fakeip_accept` 位于 `fasttrack-connection` 与 `drop invalid` 规则之前

## 下一步

- [路由器集成总览](/zh/guide/router-integration)
- [DNS 服务管理](/zh/guide/mosdns)
- [设备管理](/zh/guide/device-management)
