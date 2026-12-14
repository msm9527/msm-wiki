# 爱快（iKuai）配置指南

## 方式一：MSM 一键在线接管（推荐）

MSM 已内置 **爱快 3.x / 4.x Web API** 在线联动能力，无需手工下载修改 CSV 或手动改 DHCP：

1. 在 MSM 初始化向导 **「主路由（可选）」**、仪表盘一键接管卡片或 **DNS 服务 → 引擎设置 → 主路由工作台** 输入爱快局域网管理地址（如 `http://192.168.1.1`）与管理员账号密码。
2. 确认推荐的 **Wiki 标准模式（DHCP DNS + 双栈 FakeIP 静态路由）**，按需勾选 **Telegram / 公共 DNS / Netflix** 补充路由包，点击 **一键接管**。
3. MSM 会自动完成以下动作并启用 **180 秒 Commit-Confirm 防断网自动回滚**：
   - 自动识别爱快 **3.x / 4.x** 版本并兼容 4.x `tagname` 字段，批量同步双栈静态路由（`static_rt`）
   - 将爱快 LAN 地址池 **DHCP 服务端首选 DNS（`dns1`）** 指向 MSM，并自动清空备用 DNS（`dns2`）防止公网 DNS 抢答泄漏
   - 自动同步爱快 DHCP 租约设备名到 MSM 客户端列表
4. 在 180 秒倒计时内验证访问正常后点击 **「确认永久保留」**；任意时刻也可点击 **「一键恢复主路由原状」** 无痕清理所有 `msm_*` 受管路由并还原原始 DHCP DNS。

::: tip 离线环境免手工替换占位符
如果爱快处于离线隔离环境，也可以直接在 MSM 面板 **「局域网主路由离线脚本向导」** 选择 **爱快 iKuai 3.x / 4.x + Wiki 标准 Fake-IP 静态路由**，一键导出已自动填入本机 IP 与当前 FakeIP 池的静态路由 CSV。
:::

## 方式二：离线 CSV 导入与手动配置

### 示例环境

- 爱快网关：`192.168.1.1`
- MSM 主机 IPv4：`192.168.1.2`
- MSM 主机 IPv6：`fe80::a1b2:c3d4:e5f6:7788`

以下地址、CSV 中的网段和下一跳均为示例。导入前请以 MSM 设置页当前 FakeIP 地址池、MSM 实际 LAN 地址和启用的地址族为准，修改或删除不适用的条目；地址池变化后要重新核对静态路由。

### 步骤一：下载并修改静态路由规则

- [下载爱快 3.X 规则](https://raw.githubusercontent.com/msm9527/msm-wiki/main/docs/zh/guide/ikuai_static_route_3.x.csv)
- [下载爱快 4.X (Beta版) 规则](https://raw.githubusercontent.com/msm9527/msm-wiki/main/docs/zh/guide/ikuai_static_route_4.x_beta.csv)
- 使用 Excel、WPS 或 VS Code / 文本编辑器打开对应爱快版本的 `static_route.csv` 文件
- 查找替换，搜索并替换 **`REPLACE_WITH_MSM_LAN_IPV4`** 为 MSM 设置页显示的实际 IPv4 地址
- 查找替换，搜索并替换 **`REPLACE_WITH_MSM_LAN_IPV6_NEXT_HOP`** 为实际的 MSM IPv6 下一跳；若使用链路本地地址，同时确认接口绑定
- 将 FakeIP 行中的 `REPLACE_WITH_MSM_FAKEIP_V4_NETWORK`、`REPLACE_WITH_MSM_FAKEIP_V4_NETMASK` 和 `REPLACE_WITH_MSM_FAKEIP_V6_CIDR` 替换为 MSM 设置页当前值；地址池变化后必须重新导入前核对
- 保存并关闭文件

### 步骤二：导入静态路由（FakeIP）

1. 爱快 3.X 静态路由配置导入
在 **网络设置>静态路由>静态路由** 页面导入刚修改完之后的静态路由：
![爱快 3.X 静态路由配置导入](https://github.com/user-attachments/assets/54d01507-f2f8-4182-8dcc-736b4664c51a)

2. 爱快 4.X 静态路由配置导入
在 **网络配置>静态路由>静态路由** 页面导入刚修改完之后的静态路由：
![爱快 4.X 静态路由配置导入](https://github.com/user-attachments/assets/8fa6470b-a31d-446b-9413-999079fe939c)

### 步骤三：配置 DHCP DNS

在 **DHCP 服务器地址池** 中设置 DNS：

- **DNS 服务器（主 DNS）**：填写 MSM 设置页显示的实际 IPv4 地址
- **备用 DNS**：**建议留空**（不要填写运营商 DNS，否则客户端会并发或轮询请求备用 DNS，导致 DNS 泄漏并绕过 FakeIP 分流）
![配置 DHCP DNS](https://github.com/user-attachments/assets/68fb5a28-8059-47d0-86f5-71c0df55e20b)

## 验证

客户端执行：

```bash
nslookup google.com
```

应返回 MSM 当前 FakeIP v4 网段内的地址；启用 IPv6 时，另行验证 AAAA 查询和 IPv6 静态路由。

## 下一步

- [路由器集成总览](/zh/guide/router-integration)
- [设备管理](/zh/guide/device-management)
- [DNS 服务管理](/zh/guide/mosdns)
