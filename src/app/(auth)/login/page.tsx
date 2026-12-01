import type {Metadata} from "next";
import {AccountPage} from "@/components/account/account-page";

export const metadata: Metadata = {
  title: "登录 | 光波互联",
  description: "登录光波互联，访问大模型服务并管理用量。",
  robots: {index: false, follow: false},
};

export default async function LoginPage({searchParams}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const {registered} = await searchParams;
  return <AccountPage mode="login" registered={registered === "1"} />;
}
