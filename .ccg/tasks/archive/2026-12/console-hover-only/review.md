# 发布验证

- 公网 Chrome 复现旧版控制台入口的默认灰底。移除该属性后，本地及公网均确认展开时底色透明，悬停时高亮，移出后恢复，Tab 保留可见焦点。390px 触控打开菜单同样没有默认底色。
- `pnpm verify` 通过 252 项测试、类型检查、ESLint 和生产构建。提交 `3fb9928d09bc421c002e812147a8096966ef56b4` 已上线，容器健康、零重启，首页返回 HTTP 200。
- 保留上一版镜像及 `/opt/guangbo/compose.production.yml.bak.0f64c5f-before-3fb9928`。
