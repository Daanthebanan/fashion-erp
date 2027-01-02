"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useAccess } from "@/lib/access-client";
import { isViewOnlyPage } from "@/lib/auth/rights";
import { sharedStateRefusedEvent } from "@/lib/shared-state-client";
import styles from "./rights-notice.module.css";

/** Meldt dat iemand hier alleen mag kijken, of dat opslaan is geweigerd. */
export function RightsNotice() {
  const pathname = usePathname();
  const access = useAccess();
  const [refused, setRefused] = useState<{ pathname: string; text: string } | null>(null);
  const [noAccess, setNoAccess] = useState(false);

  useEffect(() => {
    const show = (event: Event) =>
      setRefused({ pathname: window.location.pathname, text: String((event as CustomEvent).detail) });
    window.addEventListener(sharedStateRefusedEvent, show);
    return () => window.removeEventListener(sharedStateRefusedEvent, show);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() =>
      setNoAccess(new URLSearchParams(window.location.search).has("geen-toegang")),
    );
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  if (!access || access.isAgent) return null;

  return (
    <>
      {refused?.pathname === pathname && (
        <div className={`${styles.notice} ${styles.refused}`} role="alert">{refused.text}</div>
      )}
      {noAccess && pathname === "/" && (
        <div className={styles.notice} role="status">
          Je hebt geen toegang tot die pagina. Vraag een eigenaar of administrator om toegang.
        </div>
      )}
      {isViewOnlyPage(access.rights, pathname) && (
        <div className={styles.notice} role="status">
          Je kunt dit onderdeel bekijken, maar niet wijzigen.
        </div>
      )}
    </>
  );
}
