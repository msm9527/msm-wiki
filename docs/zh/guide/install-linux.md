# Linux 安装

适用于常见 Linux 发行版（Debian / Ubuntu / CentOS / Rocky / Fedora / Arch / Alpine 等）。一键脚本会自动识别 CPU 架构与 `glibc` / `musl` 类型，并校验发布包 `SHA256SUMS`。

## 适用范围

- **支持架构**：`amd64`、`amd64-v3`（支持 AVX2 的现代 x86_64 CPU）、`arm64`、`armv7`（3.x 内置 Rust `mdns` 不再支持 ARMv6/ARMv5，老旧 ARMv6 设备请使用 2.x 历史版本）
- **C 运行库**：自动识别 `glibc` 与 `musl`；当系统 `glibc < 2.34`（如 Debian 11 / Ubuntu 20.04 / CentOS 7）时自动切换为静态 `musl` 版本（也支持 `MSM_FORCE_LIBC=musl` 手动指定）
- **服务管理**：自动支持 `systemd`，OpenRC / procd / launchd 环境请参考 [Alpine 安装](/zh/guide/install-alpine)、[OpenWrt 安装](/zh/guide/install-openwrt) 或 [macOS 安装](/zh/guide/install-macos)

## 一键安装（推荐）

### 稳定版（GitHub 官方源）

::: tip 中国大陆用户建议
如访问 GitHub 较慢或超时，请直接使用下方「稳定版（国内镜像加速）」命令。
:::

```bash
# sudo 用户
curl -fsSL https://raw.githubusercontent.com/msm9527/msm-wiki/main/install.sh | sudo bash

# root 用户
curl -fsSL https://raw.githubusercontent.com/msm9527/msm-wiki/main/install.sh | bash
```

也可以使用 `wget`：

```bash
wget -qO- https://raw.githubusercontent.com/msm9527/msm-wiki/main/install.sh | sudo bash
```

### 稳定版（国内镜像加速）

`https://msm.19930520.xyz/dl/install.sh` 与仓库中的 `install_cn.sh` 同步，适合国内服务器或家庭软路由：

```bash
# sudo 用户
curl -fsSL https://msm.19930520.xyz/dl/install.sh | sudo bash

# root 用户
curl -fsSL https://msm.19930520.xyz/dl/install.sh | bash
```

### Beta 体验版

如需体验最新功能（如 OpenWrt 集成改进、新模块预览）：

```bash
# GitHub 官方源（Beta）
curl -fsSL https://raw.githubusercontent.com/msm9527/msm-wiki/main/install_beta.sh | sudo bash

# 国内镜像源（Beta，与 install_beta_cn.sh 同步）
curl -fsSL https://msm.19930520.xyz/dl/beta/install.sh | sudo bash
```

### 指定版本或自定义配置目录

可通过环境变量固定版本或更改默认数据目录（默认配置目录为 `/root/.msm` 或当前用户 `~/.msm`，系统服务安装时按提示写入）：

```bash
# 安装指定版本（示例：2.11.10）
curl -fsSL https://raw.githubusercontent.com/msm9527/msm-wiki/main/install.sh | sudo MSM_VERSION=2.11.10 bash

# 自定义配置与数据目录
curl -fsSL https://msm.19930520.xyz/dl/install.sh | sudo MSM_CONFIG_DIR=/opt/msm bash
```

> 环境变量必须写在管道右侧的 `sudo ... bash` 之前（`sudo` 默认会重置环境变量，且写在 `curl` 左侧仅对 `curl` 进程生效，不会传给执行安装脚本的 `bash`）。

## 脚本会做什么

1. 检测操作系统、CPU 架构与 `glibc` / `musl`
2. 下载目标发布包并强制核对 `SHA256SUMS`（校验清单缺失或不匹配时会中止安装）
3. 安装二进制到 `/usr/local/bin/msm`（Linux 3.0+ 为单二进制发行，已内置 `mdns` 运行时并在启动时按需解压至私有缓存目录；macOS 及早期 3.0 双二进制包仍会同时安装伴生 `mdns` 及其 `mdns.sha256`、`mdns.manifest` 校验文件）
4. 检测 `53` 端口占用（如 `systemd-resolved`）并按交互或非交互策略安全处理（重装/升级时若占用者为 MSM 自身的 `mdns`/`mosdns`，会自动保留以实现零中断接管）
5. 在支持 `systemd` 的系统上自动注册并启动 `msm.service`
6. 输出本机管理访问地址

## 验证安装

```bash
sudo msm status
sudo msm doctor
sudo msm logs
```

如自定义了配置目录且未通过已安装的 systemd/OpenRC 服务自动识别，可在命令中追加 `-c <配置目录>`（例如 `sudo msm status -c /opt/msm`）。

打开浏览器访问 `http://<MSM-IP>:7777` 进入初始化向导。

## 常见问题

- **非 `systemd` 系统**：安装完成后可执行 `msm service install --manager openrc`（Alpine）或使用 `msm serve` 前台启动。
- **53 端口冲突**：交互终端会提示确认后再处理；管道非交互安装（`curl | bash`）会在提示后自动处理常见 `systemd-resolved` 占用（设置 `MSM_AUTO_FIX_PORT_CONFLICTS=0` 可禁止自动处理）。注意 `msm service recover-dns` 仅适用于 **OpenWrt**；若在 Linux 上需恢复 `systemd-resolved`，请先还原 `/etc/resolv.conf`（例如执行 `sudo ln -sf /run/systemd/resolve/stub-resolv.conf /etc/resolv.conf`，或从 `/etc/resolv.conf.msm-backup.*` 恢复），再执行 `sudo systemctl enable --now systemd-resolved`。
- **升级或卸载**：日常升级可在 Web 后台 **系统更新** 或运行 `sudo msm update check && sudo msm update download && sudo msm update install`（从 2.x 跨主版本升级到 3.x 需追加 `--allow-major-upgrade`）；卸载可在 Web 后台 **系统设置** 或执行 `sudo msm service uninstall`。

## 下一步

- [首次使用](/zh/guide/first-use)
- [路由器接入总览](/zh/guide/router-integration)
- [CLI 命令参考](/zh/guide/cli)
