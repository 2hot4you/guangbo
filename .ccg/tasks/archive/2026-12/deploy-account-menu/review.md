# 上线验收

- 已将账户菜单提交 `6b44eb0fcc93c057e2e255ca0fc4e7d7e8bcdd68` 推送至 `feat/frontend-foundation`。定向测试 65 项通过，服务器从校验通过的提交归档构建镜像。
- 官网容器运行新镜像 `sha256:aed5a57f484ed9e3a8e3fa10e6423a723199a83d3f9eacbb40b1434ba1944c06`，健康、零重启，端口仍为 `127.0.0.1:43187`。
- 公网首页、登录、注册和账户会话桥返回 HTTP 200。用模拟会话验证实际线上页面在 1440px 和 320px 下的菜单展示、键盘操作与退出流程。
- 回滚材料为 `/opt/guangbo/compose.production.yml.bak.94f1c7e-before-6b44eb0` 和上一版镜像。默认提交、推送、部署及线上验证的约定已经记录到项目 `AGENTS.md`。
