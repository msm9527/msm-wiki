# OpenWrt 配置指南

本文用于 **OpenWrt / LEDE 主路由接入另一台旁路由 MSM 主机**。

要把 MSM 直接安装到 OpenWrt 路由器本机上，请先阅读 [OpenWrt 原生包与 LuCI 插件安装](/zh/guide/install-openwrt)（MSM 在线接管也会自动检测并阻止对本机主路由发起自环接管）。

## 方式一：MSM 一键在线接管（推荐，免 SSH） {#one-click-takeover}

MSM 已内置 **OpenWrt LuCI uBus（`/ubus` JSON-RPC）** 在线联动能力，只要 OpenWrt 启用了默认 LuCI Web 管理页面即可一键接管，无需登录 SSH：

1. 在 MSM 初始化向导 **「主路由（可选）」**、仪表盘一键接管卡片或 **DNS 服务 → 引擎设置 → 主路由工作台** 输入 OpenWrt 局域网地址与 `root` 密码。
2. 确认推荐的 **Wiki 标准模式（DHCP Option 6 + 持久化双栈 FakeIP 静态路由）**，按需勾选 **Telegram / 公共 DNS / Netflix** 补充路由包，点击 **一键接管**。
3. MSM 会自动完成以下动作并启用 **180 秒 Commit-Confirm 防断网自动回滚**：
   - 通过 uBus `uci.set` / `uci.commit` / `rc.init` 写入 `msm_*` 命名静态路由（IPv4 `route` 标准 `target` + `netmask` 与 IPv6 `route6`），路由器重启后自动持久化生效
   - 配置 `dhcp.lan.dhcp_option="6,<MSM主机IPv4>"` 下发 MSM DNS 并重载 `dnsmasq`，保留终端真实源 IP
   - 自动同步 OpenWrt DHCP 租约设备名到 MSM 客户端列表
4. 在 180 秒倒计时内验证访问正常后点击 **「确认永久保留」**；任意时刻也可点击 **「一键恢复主路由原状」** 无痕清理所有 `msm_*` UCI 静态路由并恢复原始 DHCP Option 6。

::: tip 离线环境可直接用 MSM 离线脚本向导
如果 OpenWrt 精简镜像未安装 `uhttpd`/`rpcd`，或希望离线批量执行，可在 MSM 面板 **「局域网主路由离线脚本向导」** 中选择 **OpenWrt (UCI / fw4) + Wiki 标准 Fake-IP 静态路由**，一键生成带 `msm_*` 命名 section 的持久化 UCI 接入脚本与无痕回滚脚本。
:::

## 方式二：UCI 命令行手动配置

### 示例环境

- OpenWrt 网关 IPv4：`192.168.1.1`
- MSM 主机 IPv4：`192.168.1.2`
- OpenWrt 网关 IPv6：`fd00::1`
- MSM 主机 IPv6：`fd00::2`

下面的 FakeIP 网段和主机地址是示例。请从 MSM 设置页读取当前 FakeIP 地址池和实际 LAN 地址，再替换命令中的值；修改地址池或 IPv6 开关后要同步修改 OpenWrt。

### 步骤一：添加静态路由（IPv4 + IPv6）

```bash
# 从 MSM 设置页填写这些值；IPv4 目标需要拆成网络地址和掩码。
MSM_IPV4='REPLACE_WITH_MSM_LAN_IPV4'
MSM_IPV6='REPLACE_WITH_MSM_LAN_IPV6'
FAKEIP_V4_NETWORK='REPLACE_WITH_MSM_FAKEIP_V4_NETWORK'
FAKEIP_V4_NETMASK='REPLACE_WITH_MSM_FAKEIP_V4_NETMASK'
FAKEIP_V6_CIDR='REPLACE_WITH_MSM_FAKEIP_V6_CIDR'

uci set network.msm_fakeip_v4='route'
uci set network.msm_fakeip_v4.interface='lan'
uci set network.msm_fakeip_v4.target="$FAKEIP_V4_NETWORK"
uci set network.msm_fakeip_v4.netmask="$FAKEIP_V4_NETMASK"
uci set network.msm_fakeip_v4.gateway="$MSM_IPV4"
uci set network.msm_fakeip_v4.metric='1'

uci set network.msm_fakeip_v6='route6'
uci set network.msm_fakeip_v6.interface='lan'
uci set network.msm_fakeip_v6.target="$FAKEIP_V6_CIDR"
uci set network.msm_fakeip_v6.gateway="$MSM_IPV6"

uci commit network
/etc/init.d/network reload
```

如需公共 DNS、Telegram、Netflix 等补充网段，推荐使用上方 **方式一（MSM 一键在线接管）**、MSM 离线脚本向导，或参阅 [OpenWrt 进阶配置](/zh/guide/openwrt-advanced)。

### 步骤二：设置 DHCP DNS

```bash
uci -q del_list dhcp.lan.dhcp_option="6,$MSM_IPV4" || true
uci add_list dhcp.lan.dhcp_option="6,$MSM_IPV4"
uci commit dhcp
/etc/init.d/dnsmasq reload
```

## 验证

```bash
nslookup google.com "$MSM_IPV4"
dig AAAA google.com "@$MSM_IPV4"
```

- `nslookup google.com <MSM_IPV4>` 应返回 MSM 当前 FakeIP v4 网段内的地址
- `dig AAAA google.com @<MSM_IPV4>` 应返回 MSM 当前 FakeIP v6 网段内的地址（启用 IPv6 时）

## 下一步

- [路由器集成总览](/zh/guide/router-integration)
- [OpenWrt 进阶配置](/zh/guide/openwrt-advanced)
- [设备管理](/zh/guide/device-management)
- [DNS 服务管理](/zh/guide/mosdns)
