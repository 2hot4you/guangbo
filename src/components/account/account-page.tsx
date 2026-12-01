import Link from "next/link";
import {AccountFrame, type AccountMode} from "./account-frame";
import styles from "./account-page.module.css";

const pageContent = {
  login: {
    title: "登录光波互联",
    description: "访问大模型服务，在控制台查看和管理用量。",
    switchPrompt: "还没有账号？",
    switchLabel: "立即注册",
    switchHref: "/register",
  },
  register: {
    title: "注册光波互联账号",
    description: "创建账号，在控制台管理 API 访问。",
    switchPrompt: "已有账号？",
    switchLabel: "去登录",
    switchHref: "/login",
  },
} as const;

export function AccountPage({mode, registered = false}: {mode: AccountMode; registered?: boolean}) {
  const content = pageContent[mode];

  return (
    <section aria-labelledby="account-title" className={`${styles.section} site-container`}>
      <div className={styles.brand}>
        <h1 id="account-title">{content.title}</h1>
        <p>{content.description}</p>
      </div>
      <div className={styles.formPanel}>
        <div className={styles.formColumn}>
          {registered && <p className={styles.notice}>注册成功，请登录。</p>}
          <AccountFrame key={`${mode}:${registered}`} mode={mode} registered={registered} />
          <p className={styles.switchLink}>{content.switchPrompt} <Link href={content.switchHref}>{content.switchLabel}</Link></p>
        </div>
      </div>
    </section>
  );
}
