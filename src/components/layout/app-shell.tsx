"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { NewVersionNotice } from "@/components/layout/new-version-notice";
import { RightsNotice } from "@/components/layout/rights-notice";
import { BusinessDataBootstrap } from "@/components/cloud/business-data-bootstrap";

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  if (
    pathname === "/login" ||
    pathname.startsWith("/login/") ||
    pathname.startsWith("/auth/") ||
    // Openbare pagina voor bezoekers zonder account.
    pathname === "/welkom" ||
    pathname.startsWith("/welkom/") ||
    // De klantomgeving en de orderportal hebben een eigen opmaak: geen
    // STiTch-menu en geen bedrijfsdata laden.
    pathname === "/portal" ||
    pathname.startsWith("/portal/")
  ) {
    return <>{children}</>;
  }

  return (
    <BusinessDataBootstrap>
      <div className="app-shell">
      <Sidebar />
      <div className="app-main">
        <Topbar />
        <main className="app-content">
          <RightsNotice />
          {children}
        </main>
      </div>
      </div>
      <NewVersionNotice />
    </BusinessDataBootstrap>
  );
}
