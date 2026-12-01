# 审查与上线

- Chrome 在原线上版本复现点击余额时 `focusout` 的 `relatedTarget` 为 `null`，导致误收起。新增回归测试先复现失败，再通过。点击静态内容、外部点击、焦点移出、Tab 和 Escape 已验证。
- CCG 外部调用程序缺失，使用两个独立 Codex 子代理审查焦点处理、响应式布局及 New API 路由。无阻塞项。Safari 未验证。
- `pnpm verify` 通过 250 项测试、类型检查、ESLint 和生产构建。新版 `a782a78c4d7f691b52e675837fa9fed382f3eba7` 已推送并部署。
- 官网容器健康、零重启。首页、登录、注册、会话桥和控制台返回 HTTP 200。Chrome 用模拟账号在公网验证 1440px、320px 鼠标和 390px 触控操作，点控制台成功打开 API 域的新标签页。
- 上一版镜像仍可用，配置备份为 `/opt/guangbo/compose.production.yml.bak.6b44eb0-before-a782a78`。
