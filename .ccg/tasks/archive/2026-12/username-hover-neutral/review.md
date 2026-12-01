# 发布验证

- 公网 Chrome 复现旧版用户名悬停为灰底。移除触发器的悬停选择器后，本地和公网均确认用户名悬停透明、无阴影，点击展开、控制台悬停、键盘焦点与窄屏触控操作正常。
- `pnpm verify` 通过 252 项测试、类型检查、ESLint 和生产构建。发布提交 `8ed24aadbab44bb1d71afadf415955e206002a18` 已推送并上线，容器健康、零重启，官网 HTTP 200。
- 保留上一版镜像及 `/opt/guangbo/compose.production.yml.bak.3fb9928-before-8ed24aa`。
