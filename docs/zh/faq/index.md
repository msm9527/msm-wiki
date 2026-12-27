# 常见问题

## 1. 登录页面无法访问

- 确认服务已启动
- 检查端口是否被占用
- 确认防火墙放行 7777

## 2. 配置保存后不生效

- 保存后需重启对应服务
- 查看配置校验结果

## 3. 代理服务无法启动

- 同一时刻只应由 Clash 或 Sing-Box 其中一个本地核心接管代理网络
- 从 **代理服务 → 概览** 使用安全切换，不要手工启停两个核心模拟切换
- 检查切换进度中的失败阶段、配置校验与目标核心日志
- Smart 核心还要检查 Pro 的 `proxy.manage` 能力和功能开关

## 4. 找不到日志

- 默认路径：`/root/.msm/logs`
- 使用 systemd 可通过 `journalctl -u msm` 查看

## 5. 为什么现在文档都按 IPv4 和 IPv6 一起写？

- MSM 当前文档默认按双栈网络梳理
- FakeIP 地址池以 MSM 当前设置页显示的值为准；新安装配置值是 `28.0.0.1/8` 与 `2001:2::/48`，IPv4 路由通常显示为规范网络 `28.0.0.0/8`，`fd42:4242:4242::/48` 与 `f2b0::/18` 仅为历史兼容值
- 启用 IPv6 时，FakeIP v6 网段也必须同步配置到主路由
- 主路由如果已经具备稳定可达的内网 IPv6，就应同时完成 v4 / v6 配置

## 6. 装完以后最容易漏掉什么？

- 只改了 DNS，没有添加静态路由
- 路由器里把 DNS 写成了两个地址，实际却只有 MSM 的 IPv4 DNS 在使用
- 只添加了一个 FakeIP 地址池，漏了另一个已启用的地址族
- 路由器里 DNS 指向了 MosDNS 主机，但 FakeIP 路由指向了别的主机
- MSM 内部 FakeIP 网段与主路由配置不一致

自定义地址池、UniFi 或其他主路由的完整配置步骤见[路由器集成](/zh/guide/router-integration)；不要直接照抄历史示例网段。

## 7. 有哪些推荐的参考项目和教程？

::: tip 推荐按这个顺序阅读
1. [MSSB（逗猫佬）](https://github.com/baozaodetudou/mssb)：先理解旁路由分流整体设计思路
2. [MosDNS 相关实践（PH 佬）](https://github.com/yyysuo/mosdns)：再看 MosDNS 侧配置与实战经验
3. [MetaCubeX 官方核心](https://github.com/MetaCubeX/mihomo)：核对上游内核能力与官方参数说明
4. [FakeIP 分流大法总教程](https://drive.google.com/drive/u/1/folders/1ldD2XqIrREPgr_CKMSgvYomXgwknpApi)：系统化学习 FakeIP 分流
5. [以 FakeIP 分流为基石的网络分流实践](https://blog.847977.xyz/2025/10/30/%E4%BB%A5fakeip%E5%88%86%E6%B5%81%E4%B8%BA%E5%9F%BA%E7%9F%B3%E7%9A%84%E4%B8%80%E5%A5%97%E7%A7%91%E5%AD%A6%E6%96%B9%E6%A1%88/)：结合实际拓扑理解 FakeIP 方案落地
6. [Tom佬的技术博客](https://blog.847977.xyz/)：延伸阅读 RouterOS、FakeIP 与相关折腾实践
7. [原版 MosDNS 知识库](https://irine-sistiana.gitbook.io/mosdns-wiki/) 与 [StoreHouse 脚本合集](https://github.com/herozmy/StoreHouse/tree/latest)：用于进阶查阅与脚本实践
:::

## 8. 为什么有些网站就是不代理？

因为DNS模块解析结果为国内ip，自动分流直连。

若需强制代理，需将域名添加至DNS服务→规则管理→个性化名单→代理
<img width="2504" height="287" alt="image" src="https://github.com/user-attachments/assets/ca03278f-6a97-492b-9360-0cfc9ded3e6d" />
或DNS服务→规则管理→在线分流中添加国外专属域名规则
<img width="2501" height="417" alt="image" src="https://github.com/user-attachments/assets/55832bcd-8d51-475a-9b0d-f0512d507046" /><img width="758" height="788" alt="image" src="https://github.com/user-attachments/assets/7b800fb6-73e1-4dc0-ac01-1c4d6088c6fc" />

## 9. 为什么部分模块或 Pro 功能没有出现在侧边栏？

- 先进入 **应用商店（`/apps`）** 确认对应模块已完成安装
- 检查 **授权管理** 是否具备所需 Pro 能力
- 检查 **系统设置 → 功能开关** 是否已启用该模块
- 确认当前登录账号角色至少具备查看（`viewer`）权限
- 必要时刷新页面或退出重新登录，同步最新授权与模块状态

域名服务、Cloudflare 内网穿透、自建私网、Docker 管理和网络工具会同时检查应用安装状态、功能开关、Pro 授权与用户角色。

## 10. 回家页面本机检查通过，为什么外网仍连不上？

本机检查只验证配置、核心服务和所选协议要求的本地 TCP / UDP 监听，无法证明公网可达。还需从家庭网络外检查公网 IP / CGNAT、对应协议的端口转发、主机防火墙和 Docker 端口映射。详见 [远程回家](/zh/guide/home)。

## 11. Cloudflare Tunnel 和自建私网有什么区别？

- Cloudflare Tunnel 用于通过 HTTPS 域名发布一个或多个 Web 服务，远端浏览器无需安装客户端
- 自建私网用于 SSH、远程桌面、数据库和整个 LAN，远端设备需要加入 EasyTier、Tailscale 或 WireGuard 网络

两者可以同时运行。详见 [Cloudflare 内网穿透](/zh/guide/cloudflare)和[自建私网](/zh/guide/networking)。

## 12. Docker Agent 节点应该用哪种连接方式？

子节点不方便开放入站端口时优先使用 **主动回连（Tunnel）**，无需暴露 `7788` 端口也无需单独配证书；已有可信 HTTPS 地址和明确网络边界时可用 **HTTPS 直连**。生产环境不要启用明文 HTTP 兼容开关。详见 [Docker 管理](/zh/guide/docker-center)。

## 13. 使用域名服务（Edge 网关）还需要单独安装 Caddy 吗？

不需要。MSM 已内置进程内纯 Go Edge 网关引擎，直接承载 DDNS、ACME 证书、L7 反向代理、L4 端口转发与 STUN 穿透，无需用户额外安装或维护外部 Caddy 二进制。详见 [域名服务](/zh/guide/domain-services)。

## 14. macOS 桌面应用或 CLI 提示“文件已损坏 / 无法验证开发者”怎么办？

由于安装包未经过 Apple 公证，macOS Gatekeeper 会拦截下载文件。在终端执行解除隔离命令即可（详见 [macOS 安装](/zh/guide/install-macos)）：

```bash
/usr/bin/xattr -dr com.apple.quarantine "/Applications/msm-desktop.app"
```

## 15. 停用或卸载 MSM 后宿主机无法解析域名怎么办？

若此前 MSM 接管了宿主机 53 端口（如 Linux `systemd-resolved` 或 OpenWrt `dnsmasq`），直接运行以下命令恢复系统 DNS 即可：

```bash
sudo msm service recover-dns
```

## 16. Clash Smart 为什么一直走同一个节点不切换？

先在 **代理节点** 确认策略组未被手动点选锁定——点击 **恢复自动选择** 可同时清除内存与持久化选择；同时确认 `proxy-providers` 自身的 `health-check` 已正确配置 `interval` 与 `expected-status`。详见 [Clash 管理 → Smart 调优](/zh/guide/clash#clash-smart-自动选路与调优)。

## 更多帮助

- [系统诊断](/zh/guide/diagnostics) - 运行 `msm doctor` 自动检测常见问题
- [故障排查](/zh/faq/troubleshooting) - 详细的故障排查步骤
- [CLI 命令参考](/zh/guide/cli) - 命令行工具使用
- [使用指南总览](/zh/guide/basic-config) - 查找新版功能入口
- [Telegram 交流群](https://t.me/msm_home) - 社区互助交流
