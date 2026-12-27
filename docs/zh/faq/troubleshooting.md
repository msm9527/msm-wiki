# 故障排查

遇到问题时，推荐先执行一次 `msm doctor` 定位基础环境异常，再按下方常见现象分段排查。

## 1. 服务无法启动或管理页面打不开

```bash
# 查看 MSM 与子服务状态
sudo msm status

# 检查 systemd / OpenRC / procd 状态（按平台选择）
sudo systemctl status msm
# Alpine: rc-service msm status
# OpenWrt: /etc/init.d/msm status

# 查看最近主服务日志
sudo msm logs
sudo journalctl -u msm -n 100 --no-pager
```

排查关键端口是否被其他进程占用：

```bash
sudo ss -lntup | grep -E ':(7777|53|7890)\b'
```

- **`7777` 被占用**：修改启动端口（`msm serve -p <新端口>` 或调整服务单元中的 `MSM_PORT`），并核对防火墙放行规则。
- **启用 HTTPS 后无法打开**：核对协议已切换为 `https://`，确认证书与私钥匹配且未过期。
- **忘记管理员密码**：在 MSM 所在宿主机执行 `sudo msm reset-password`。

## 2. 53 端口冲突或停用后宿主机无法解析 DNS

若 Linux 宿主机（如 `systemd-resolved`）或 OpenWrt（`dnsmasq`）的 53 端口与 MosDNS 冲突，或卸载/停用 MSM 后宿主机自身无法解析域名：

```bash
# 恢复宿主机原有 DNS 配置
sudo msm service recover-dns
```

恢复前也可以先用 `ss -lntup | grep ':53 '` 确认当前持有 53 端口的进程。

## 3. 代理无流量、国外网站不走代理或 IPv6 异常

按「客户端 DNS → FakeIP 返回 → 静态路由 → 代理核心」四步逐段核验：

1. **客户端核验解析**：在局域网客户端分别执行：
   ```bash
   nslookup google.com
   dig AAAA google.com
   ```
   - 确认 DNS 服务器返回的是 MSM 的 LAN IP，且主路由 DHCP **未额外填写运营商备用 DNS**。
   - 确认返回的 `A` / `AAAA` 属于 MSM 当前设置的 FakeIP 地址池。
2. **核对 FakeIP 地址池与静态路由一致**：
   - 新安装默认配置值为 `28.0.0.1/8`（主路由静态路由通常规范为 `28.0.0.0/8`）和 RFC 5180 地址池 `2001:2::/48`；历史安装可能仍使用 `fd42:4242:4242::/48` 或 `f2b0::/18`。
   - 一切以 MSM 设置页中的当前配置为准；修改地址池后必须同步更新主路由静态路由。
3. **核对设备分流名单**：检查 **DNS 服务 → 客户端设置**，确认测试设备处于预期的白名单/策略分组。
4. **查看实时日志与网络诊断**：
   - 前往 Web 端 **系统诊断** 检查本机 FakeIP 与策略路由一致性（如规则漂移可点击恢复）。
   - 检查 `msm logs mosdns` 与 `msm logs mihomo` / `msm logs singbox` 是否存在配置或上游报错。
5. **Clash IPv6 或 DNS AAAA 重启后被重置**：
   - **MSM `2.9.22` 之前版本**：存在历史状态保存缺陷，单独修改「允许 IPv6 流量」或「DNS 返回 IPv6 地址（AAAA）」可能在重启后被还原，请升级至 **`2.9.22` 及以上版本**（升级前可临时在 **系统设置 → 系统管理 → 初始化配置** 保存 IPv6 开关）。
   - **MSM `2.9.22` 及以上版本**：在 **代理服务 → 高级设置 → 配置** 修改的两项开关均独立持久化，重启不会重置；仅在 **系统设置 → 系统管理 → 初始化配置 → IPv6 协议栈与 FakeIP 地址池** 显式保存 IPv6 选项（或调整核心/网络基线）时才会同步覆写两项。详见 [Clash 管理](/zh/guide/clash#重启后-ipv6-自动关闭或-dns-aaaa-状态重置)。
6. **主路由启用公共 DNS `/32` 补充路由后，`8.8.4.4` / `1.0.0.1` 等 `UDP/53` 查询折返超时**：
   - **Linux TUN 模式**：升级至 **MSM `2.11.0` 及以上版本**（自动补齐 `8.8.8.8/32`、`8.8.4.4/32`、`1.1.1.1/32`、`1.0.0.1/32` 至 `tun.route-address`，自动对齐 `dns-hijack` 目标网段，并在重启、模板同步与升级时保留自定义 TUN 路由），随后在 MSM 主机执行 `ip -4 route show table 2022` 核对四条目标均经 TUN 接口转发。
   - **Linux `nftables`（`TProxy + Redirect`）模式**：`nftables` 默认放行 `UDP/TCP 53`，`/32` 静态路由仅接管 DoH `443` / DoT `853`；如需接管终端写死的明文 `:53` 请求，请在主路由配置 LAN `UDP/TCP 53` DNAT 至 `{MSM主机IPv4}:53`，或切换为 TUN 模式。详见 [路由器集成总览](/zh/guide/router-integration#公共-dns)。
7. **RouterOS 静态路由已生效、客户端也拿到了 FakeIP，但访问国外网站 TCP 卡死或超时**：
   - 同网段旁路由默认存在非对称回包，RouterOS 默认防火墙的 `fasttrack-connection` 与 `drop connection-state=invalid` 会丢弃后续 TCP 包。使用 MSM 一键在线接管会自动前置放行规则；手工配置请参考 [RouterOS 默认防火墙放行规则](/zh/guide/routeros#firewall-fasttrack-invalid)（或在 Linux `nftables` 模式下开启 MSM 经主路由网关回程 `via_gateway`）。

## 4. Clash Smart 不自动切换节点

- 在 **代理节点** 检查该 Smart 策略组是否处于手动锁定状态；点击 **恢复自动选择** 同时清除内存与持久化选择。
- 确认规则命中的业务组最终指向 `type: smart` 策略组，且组内至少有两个健康节点。
- 检查订阅集合（`proxy-providers`）自身的 `health-check` 是否启用并匹配 `expected-status`（策略组的 `interval` 不会覆盖集合配置）。
- 针对个别假死连接，可在 **连接管理** 直接点击 **降权切换节点** 触发重新选路。详见 [Clash 管理](/zh/guide/clash#clash-smart-自动选路与调优)。

## 5. Edge 网关（域名服务）HTTPS / 反向代理 / 端口转发异常

进入 **域名服务 → 服务拓扑（`/edge/topology`）** 从左向右核对链路状态：

1. **DDNS 未生效**：查看任务中的「服务商写入状态」与「权威 DNS 核验」是否一致；直连公网 IP 探测异常时切换探测来源或网卡接口。
2. **ACME 证书签发失败**：优先在 Staging 环境核对 DNS-01 凭据最小权限；HTTP-01 / TLS-ALPN-01 需确认公网 80/443 可达。
3. **502 / 无法连接上游**：Docker Bridge 模式下不要填写 `127.0.0.1` 指向宿主机服务；上游若为自签名 HTTPS 请正确配置 SNI / CA。
4. **外网连不上端口**：核对路由器端口映射、宿主机防火墙及 Docker `ports:` 映射与路由监听端口完全一致。

## 6. Docker 管理与独立 Agent 子节点离线

- **本机引擎不可用**：确认已在 **Docker 管理 → 节点** 添加本机入口、`dockerd` 已启动，且运行用户（或容器 `group_add` 组）具备访问 `/var/run/docker.sock` 的权限（Docker 部署建议挂载 `/var/run/docker.sock:/var/run/docker.sock:ro`）。
- **独立 Agent 节点离线**：
  ```bash
  # 检查 Agent 自身健康状态（自动忽略 HTTP_PROXY）
  docker exec msm-docker-agent msm-docker-agent healthcheck

  # 查看重连日志（分享排障信息前请脱敏，切勿泄露 controller.json）
  docker logs --tail=100 msm-docker-agent
  ```
  - 主动回连模式：确认子节点能解析并访问控制端 URL（不能填写 `127.0.0.1` / `localhost`），且证书受系统 CA 或 `MSM_AGENT_CONTROLLER_CA` 信任；局域网使用 HTTP 时需显式开启 `MSM_AGENT_ALLOW_INSECURE_CONTROLLER_HTTP=true`。
  - HTTPS 直连模式：确认控制端可访问子节点 `7788` 端口且 TLS 证书匹配。
- **ARM / LXC 子节点冷启动 CPU 偏高或不支持外部 Compose 更新**：在子节点拉取最新 `msmbox/msm-agent:latest`（`2.4.2+`）重建 Agent 容器，并保持 `--cpus="0.50" --memory="128m" -e GOMAXPROCS=1 -e GOMEMLIMIT=96MiB`。
- **容器化 Agent 上外部 Compose 无法原位写回原文件**：未挂载宿主外部编排目录时，默认支持无文件启停/拉取更新以及自动还原 YAML 后「纳管至 MSM 并应用」；如需原位写回宿主原编排文件，将该宿主机目录按相同绝对路径挂载进 Agent 容器（或改用独立二进制运行）即可。

## 7. macOS 桌面应用或 CLI 被系统拦截

未公证构建首次运行若提示“无法验证开发者”或“文件已损坏”，执行以下命令移除下载隔离属性：

```bash
# 桌面应用
/usr/bin/xattr -dr com.apple.quarantine "/Applications/msm-desktop.app"

# CLI 二进制
/usr/bin/xattr -dr com.apple.quarantine /usr/local/bin/msm
```

## 8. 反馈问题前建议收集的信息

提交 Issue 或社区求助前，请先脱敏移除订阅链接、Token、密钥与公网隐私信息，然后附上：

- MSM 版本与部署平台（`msm --version`、`uname -a`）
- `msm doctor` 诊断摘要
- 相关核心最近 50–100 行报错日志（`msm logs [mosdns|mihomo|singbox]`）
- 复现步骤与预期/实际行为

## 下一步

- [常见问题（FAQ）](/zh/faq/)
- [系统诊断](/zh/guide/diagnostics)
- [CLI 命令参考](/zh/guide/cli)
