# 审查与发布

- 对比 New API `v1.0.0-rc.52` 源码确认全部九项。紧凑布局同时设置折叠模式和侧边栏初始收起。独立审查确认仅修改指定的六个浏览器键与四个同主机外观 Cookie。
- 反代独立评估 URI、方法和 HTML 请求类型，保留网关 API、JSON 兼容端点、静态资源和自定义登录会话的原有处理。含编码冒号的价格详情不受路径分隔影响。安装后通过 `openresty -t`、本地 HTTPS 反代测试和线上 JSON 检查。
- 249 项单测、类型检查、改动范围 ESLint、JavaScript 语法和 diff 检查通过。公网 Chromium 验证系统浅色、深色、原先存有其他外观的客户端、刷新恢复固定初始配置，实际渲染属性符合要求。用拦截的浏览器会话夹具验证原生桌面控制台标准侧边栏与图标折叠布局，未创建生产账号。
- 提交 `5debdad5a650a70c0a043a0f334a48f2426601b8` 已推送，生产仅重载 OpenResty。官网与 New API 容器均健康且重启次数为 0。上一个配置备份为 `/opt/1panel/www/sites/api.lightwavetech.cn/proxy/root.conf.bak.console-appearance-5debdad`。
