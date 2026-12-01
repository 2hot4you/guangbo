import type {Metadata} from "next";
import {AccountPage} from "@/components/account/account-page";

export const metadata: Metadata = {
  title: "注册 | 光波互联",
  description: "注册光波互联账号，在控制台管理 API 访问。",
  robots: {index: false, follow: false},
};

export default function RegisterPage() {
  return <AccountPage mode="register" />;
}
