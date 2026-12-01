import Image from "next/image";
import Link from "next/link";
import {DesktopNavigation} from "./desktop-navigation";
import {MobileNavigation} from "./mobile-navigation";
import {SiteAccountMenu} from "./site-account-menu";

export function SiteHeader() {
  return (
    <header className="site-header">
      <div className="site-header__inner flex min-h-20 items-center justify-between gap-2 xl:gap-4">
        <Link
          aria-label="光波互联，返回首页"
          className="inline-flex shrink-0 items-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          href="/"
        >
          <Image alt="" className="site-header__logo h-auto w-36 max-[359px]:w-28 sm:w-40" height={111} priority src="/brand/guangbo-logo.png" width={407} />
        </Link>
        <div className="ml-auto flex items-center gap-1 sm:gap-2 xl:gap-3">
          <DesktopNavigation />
          <SiteAccountMenu />
          <MobileNavigation />
        </div>
      </div>
    </header>
  );
}
