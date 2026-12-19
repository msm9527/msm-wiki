import { defineConfig } from 'vitepress'

const SITE_URL = 'https://doc.msmbox.net'

function canonicalUrl(relativePath: string) {
  const publicPath = relativePath
    .replace(/(^|\/)index\.md$/, '$1')
    .replace(/\.md$/, '.html')

  return new URL(publicPath, `${SITE_URL}/`).toString()
}

// https://vitepress.dev/reference/site-config
export default defineConfig({
  title: "MSM Wiki",
  description: "MSM 自托管网络与系统管理平台官方文档",
  base: '/',
  sitemap: {
    hostname: SITE_URL
  },

  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: '/logo/favicon.svg' }],
    ['meta', { name: 'theme-color', content: '#2563eb' }],
    ['meta', { property: 'og:type', content: 'website' }],
    ['meta', { property: 'og:locale', content: 'zh_CN' }],
    ['meta', { property: 'og:site_name', content: 'MSM Wiki' }],
    ['meta', { property: 'og:image', content: `${SITE_URL}/logo/logo-square.svg` }],
    ['meta', { name: 'twitter:card', content: 'summary' }],
  ],

  transformPageData(pageData) {
    const pageUrl = canonicalUrl(pageData.relativePath)
    pageData.frontmatter.head ??= []
    pageData.frontmatter.head.push(
      ['link', { rel: 'canonical', href: pageUrl }],
      ['meta', { property: 'og:url', content: pageUrl }]
    )
  },

  themeConfig: {
    logo: '/logo/logo-square.svg',
    siteTitle: 'MSM Wiki',

    nav: [
      { text: '快速上手', link: '/zh/guide/install' },
      {
        text: '核心指南',
        items: [
          { text: '路由器接入总览', link: '/zh/guide/router-integration' },
          { text: '使用指南总览', link: '/zh/guide/basic-config' },
          { text: 'DNS 服务（MosDNS）', link: '/zh/guide/mosdns' },
          { text: '代理服务与 Clash', link: '/zh/guide/proxy' },
          { text: '远程回家', link: '/zh/guide/home' },
          { text: 'OpenWrt 进阶', link: '/zh/guide/openwrt-advanced' }
        ]
      },
      {
        text: '扩展能力',
        items: [
          { text: '浏览器助手（MSM Assistant）', link: '/zh/guide/assistant' },
          { text: '域名服务（Edge）', link: '/zh/guide/domain-services' },
          { text: 'Cloudflare 内网穿透', link: '/zh/guide/cloudflare' },
          { text: '自建私网', link: '/zh/guide/networking' },
          { text: 'Docker 管理', link: '/zh/guide/docker-center' },
          { text: '网络工具', link: '/zh/guide/network-tools' }
        ]
      },
      {
        text: '运维参考',
        items: [
          { text: '系统诊断', link: '/zh/guide/diagnostics' },
          { text: '备份恢复', link: '/zh/guide/backup-restore' },
          { text: 'CLI 命令', link: '/zh/guide/cli' },
          { text: 'API 参考', link: '/zh/guide/api' },
          { text: '常见问题', link: '/zh/faq/' },
          { text: '故障排查', link: '/zh/faq/troubleshooting' }
        ]
      },
      {
        text: '更新日志',
        items: [
          { text: '正式版', link: '/zh/guide/releases' },
          { text: 'Beta 版', link: '/zh/guide/releases-beta' },
          { text: '浏览器助手', link: '/zh/guide/releases-assistant' }
        ]
      },
      {
        text: '支持与合规',
        items: [
          { text: '使用与合规中心', link: '/zh/legal/' },
          { text: 'Pro 购买与授权', link: '/zh/legal/pro-and-support' },
          { text: '购买 MSM Pro（爱发电）', link: 'https://ifdian.net/item/1a36bba4913411f19a295254001e7c00' },
          { text: '合规使用规范', link: '/zh/legal/acceptable-use' },
          { text: '隐私与数据安全', link: '/zh/legal/privacy-security' },
          { text: '第三方软件与许可证', link: '/zh/legal/third-party-software' },
          { text: '免责声明', link: '/zh/legal/disclaimer' },
          { text: '知识产权', link: '/zh/legal/intellectual-property' }
        ]
      }
    ],

    sidebar: {
      '/zh/': [
        {
          text: '项目介绍',
          collapsed: true,
          items: [
            { text: '什么是 MSM', link: '/zh/introduction/what-is-msm' },
            { text: '核心功能', link: '/zh/introduction/features' }
          ]
        },
        {
          text: '快速上手',
          items: [
            { text: '安装总览', link: '/zh/guide/install' },
            { text: 'Linux 安装', link: '/zh/guide/install-linux' },
            { text: 'macOS 安装', link: '/zh/guide/install-macos' },
            { text: 'Alpine 安装', link: '/zh/guide/install-alpine' },
            { text: 'OpenWrt 安装', link: '/zh/guide/install-openwrt' },
            { text: 'Docker 安装', link: '/zh/guide/docker' },
            { text: '浏览器助手（MSM Assistant）', link: '/zh/guide/assistant' },
            { text: '首次使用', link: '/zh/guide/first-use' },
            { text: '完整使用流程', link: '/zh/guide/complete-workflow' }
          ]
        },
        {
          text: '路由器接入',
          items: [
            { text: '集成概述', link: '/zh/guide/router-integration' },
            { text: 'RouterOS 配置', link: '/zh/guide/routeros' },
            { text: '爱快配置', link: '/zh/guide/ikuai' },
            { text: 'OpenWrt 配置', link: '/zh/guide/openwrt' },
            { text: 'UniFi 配置', link: '/zh/guide/unifi' }
          ]
        },
        {
          text: '界面功能',
          collapsed: false,
          items: [
            { text: '使用指南总览', link: '/zh/guide/basic-config' },
            { text: '仪表盘', link: '/zh/guide/dashboard' },
            { text: 'DNS 服务（MosDNS）', link: '/zh/guide/mosdns' },
            { text: '代理服务', link: '/zh/guide/proxy' },
            { text: 'Clash 管理', link: '/zh/guide/clash' },
            { text: 'Sing-Box 核心', link: '/zh/guide/singbox' },
            { text: '设备管理', link: '/zh/guide/device-management' },
            { text: '配置管理', link: '/zh/guide/config-editor' },
            { text: '日志查看', link: '/zh/guide/logs' }
          ]
        },
        {
          text: '场景与进阶',
          collapsed: false,
          items: [
            { text: 'OpenWrt 进阶', link: '/zh/guide/openwrt-advanced' },
            { text: '双机主备高可用（HA）', link: '/zh/guide/ha-standby' },
            { text: '远程回家', link: '/zh/guide/home' }
          ]
        },
        {
          text: 'Pro 扩展功能',
          collapsed: false,
          items: [
            { text: '域名服务', link: '/zh/guide/domain-services' },
            { text: 'Cloudflare 内网穿透', link: '/zh/guide/cloudflare' },
            { text: '自建私网', link: '/zh/guide/networking' },
            { text: 'Docker 管理', link: '/zh/guide/docker-center' },
            { text: '网络工具', link: '/zh/guide/network-tools' }
          ]
        },
        {
          text: '系统与维护',
          collapsed: true,
          items: [
            { text: '进程管理', link: '/zh/guide/process' },
            { text: '用户管理', link: '/zh/guide/user-management' },
            { text: '系统诊断', link: '/zh/guide/diagnostics' },
            { text: '系统设置', link: '/zh/guide/settings' },
            { text: '授权管理', link: '/zh/guide/license' },
            { text: '更新升级', link: '/zh/guide/update' },
            { text: '备份恢复', link: '/zh/guide/backup-restore' },
            { text: '版本发布', link: '/zh/guide/releases' },
            { text: 'Beta 版发布', link: '/zh/guide/releases-beta' },
            { text: '浏览器助手发布', link: '/zh/guide/releases-assistant' }
          ]
        },
        {
          text: '运维与参考',
          collapsed: true,
          items: [
            { text: 'CLI 命令参考', link: '/zh/guide/cli' },
            { text: 'API 参考', link: '/zh/guide/api' },
            { text: 'FAQ', link: '/zh/faq/' },
            { text: '故障排查', link: '/zh/faq/troubleshooting' }
          ]
        },
        {
          text: '法律与合规',
          collapsed: true,
          items: [
            { text: '使用与合规中心', link: '/zh/legal/' },
            { text: 'Pro 购买与授权', link: '/zh/legal/pro-and-support' },
            { text: '合规使用规范', link: '/zh/legal/acceptable-use' },
            { text: '隐私与数据安全', link: '/zh/legal/privacy-security' },
            { text: '第三方软件与许可证', link: '/zh/legal/third-party-software' },
            { text: '免责声明', link: '/zh/legal/disclaimer' },
            { text: '知识产权', link: '/zh/legal/intellectual-property' }
          ]
        }
      ]
    },

    socialLinks: [
      { icon: 'github', link: 'https://github.com/msm9527/msm-wiki' },
      {
        icon: {
          svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg>'
        },
        link: 'https://t.me/msm_home',
        ariaLabel: 'Telegram 交流群'
      }
    ],

    footer: {
      message: '<a href="/zh/legal/">使用与合规</a> · <a href="/zh/legal/pro-and-support">Pro 购买</a> · <a href="/zh/legal/privacy-security">隐私与安全</a> · <a href="/zh/legal/third-party-software">第三方软件</a>',
      copyright: 'Copyright © 2026-present MSM Project. All rights reserved.'
    },

    search: {
      provider: 'local',
      options: {
        locales: {
          root: {
            translations: {
              button: {
                buttonText: '搜索文档',
                buttonAriaLabel: '搜索文档'
              },
              modal: {
                displayDetails: '显示详细列表',
                resetButtonTitle: '清除查询条件',
                backButtonTitle: '关闭搜索',
                noResultsText: '无法找到相关结果',
                footer: {
                  selectText: '选择',
                  selectKeyAriaLabel: '回车选择',
                  navigateText: '切换',
                  navigateUpKeyAriaLabel: '向上切换',
                  navigateDownKeyAriaLabel: '向下切换',
                  closeText: '关闭',
                  closeKeyAriaLabel: '按 Esc 关闭'
                }
              }
            }
          }
        }
      }
    },

    editLink: {
      pattern: 'https://github.com/msm9527/msm-wiki/edit/main/docs/:path',
      text: '在 GitHub 上编辑此页'
    },

    lastUpdated: {
      text: '最后更新于',
      formatOptions: {
        dateStyle: 'short',
        timeStyle: 'medium'
      }
    },

    docFooter: {
      prev: '上一页',
      next: '下一页'
    },

    outline: {
      level: [2, 3],
      label: '页面导航'
    },

    returnToTopLabel: '回到顶部',
    sidebarMenuLabel: '菜单',
    darkModeSwitchLabel: '主题',
    lightModeSwitchTitle: '切换到浅色模式',
    darkModeSwitchTitle: '切换到深色模式',

    notFound: {
      code: '404',
      title: '页面走丢了',
      quote:
        '这个链接可能已经调整、或者还没写。回首页从导航重新出发，通常几步就能找到要看的内容。',
      linkLabel: '回到首页',
      linkText: '回到首页'
    }
  },

  locales: {
    root: {
      label: '简体中文',
      lang: 'zh-CN',
      link: '/zh/'
    }
  }
})
