# 光波互联账号页面

- 官网提供 `/login`、`/register`，账号菜单入口站内导航。沿用官网页头、配色和移动端设计，页面不参与索引。
- API 域静态表单由光波互联维护，分别位于 `/guangbo-auth/login/` 和 `/guangbo-auth/register/`，通过 iframe 在官网就地显示。表单同源向 New API 已有接口提交。只向官网父窗口发送尺寸和状态信息，账号凭据、流程令牌及会话凭据全部保留在 API 域。
- 表单先读取 New API 状态，支持当前已开的密码登录注册、原生 OTP 二次验证和可选注册邮箱验证。对当前未实现且由后台检测到的强制认证策略提供安全提示，不跳过验证。注册成功进入官网登录，登录成功回官网首页。账号菜单继续走已验证的会话读取和退出逻辑。
- API 表单与既有会话桥使用独立代理路径和 CSP。通过单元测试和浏览器验证后切换生产官网入口，保留原镜像和反代备份。

## iframe 契约

- 帧从 `https://api.lightwavetech.cn/guangbo-auth/{login|register}/` 加载，父窗口只能是 `https://lightwavetech.cn`，sandbox 仅允许 scripts、same-origin、forms。
- 帧发送给精确官网 origin 的消息为 `{type: "guangbo:auth-form-size", height: number}`，或者 `{type: "guangbo:auth-form-signed-in"}`、`{type: "guangbo:auth-form-registered"}`。父窗口校验 origin 和 `event.source === iframe.contentWindow`，尺寸限制在合理范围。登录后父窗口整页导航 `/`，注册后导航 `/login?registered=1`。凭据从不进入消息。
- iframe 可作为独立页面访问，成功时以相同语义返回固定官网地址。iframe 登录可以读取父页提示对应的查询参数，参数只允许 `registered=1`。
