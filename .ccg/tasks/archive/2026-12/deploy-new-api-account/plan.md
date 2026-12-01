# New API 部署与官网账号集成

1. 使用官方 QuantumNous/New API 发布版 v1.0.0-rc.52。Compose 内部独立 PostgreSQL 和 Redis，只有应用发布到宿主机 `127.0.0.1:3030`。本机生成持久秘密文件，以启动脚本读取 `.env` 的非秘密设置并装入容器环境。在公网启用前从回环地址完成初始管理员配置。
2. 保留现有 1Panel 站点和证书。API vhost 支持 SSE 流式输出和 WebSocket，HTTPS 转发且覆盖客户端地址转发头。先备份再校验配置和重载。
3. 官网在桌面和手机均提供 New API 原生 `/sign-in`、`/sign-up`。登录后展开账号面板展示用户名、余额、分组和用户 ID，链接 `/profile`、`/security`，提供原生退出操作。
4. 将受 CSP 限制的无界面会话桥部署在 `https://api.lightwavetech.cn/guangbo-account-bridge/`。仅接受 `https://lightwavetech.cn` 父窗口，双向校验消息来源。桥通过 New API 刷新 Cookie 获取公开给该用户的摘要，凭据留在 API 域内。个人敏感详情不跨域。用浏览器会话锁和去重处理更新与退出。
5. 定向测试、全量测试、独立审查、精确提交。公网健康检查、无会话/登录/账号展开/退出和非预期来源检查。保留现官网回滚镜像与反代备份。

## 会话桥消息契约

- 官网到 iframe：`{type: "guangbo:new-api-request", id: string, action: "snapshot" | "logout"}`。退出请求额外指定 `accountId`，绑定触发时看到的用户。
- iframe 到官网：`{type: "guangbo:new-api-result", id: string, status: "authenticated" | "anonymous" | "unavailable", account?: {id: number, username: string, group: string, balance: string}}`。
- iframe 可发送 `{type: "guangbo:new-api-changed"}` 促成主动刷新。只有登录、退出等外部会话变化才发。
- 当最近更新失败时隐藏旧身份并给出可重试提示。退出失败给出提示。菜单只根据验证后的已登录摘要展开。
