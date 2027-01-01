"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import styles from "@/components/ui/exact-list/exact-list.module.css";

type PageHeaderProps = {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: ReactNode;
};

/**
 * Kop van een scherm in Exact-stijl: "← Overzicht | Titel", met rechts de
 * knoppen. De korte omschrijving staat klein eronder.
 */
export function PageHeader({ title, description, action }: PageHeaderProps) {
  // Het dashboard is zelf het overzicht: daar geen terugpijl.
  const isHome = usePathname() === "/";

  return (
    <div className={styles.header}>
      <div className={styles.headerRow}>
        <div>
          <h1 className={styles.title}>
            {isHome ? null : (
              <>
                <Link href="/" className={styles.back} aria-label="Terug naar overzicht">
                  ←
                </Link>
                <span>Overzicht</span>
                <span className={styles.titleDivider}>|</span>
              </>
            )}
            <span>{title}</span>
          </h1>
          {description ? (
            <p
              style={{
                margin: isHome ? "4px 0 0" : "4px 0 0 34px",
                color: "var(--text-secondary)",
                fontSize: 12,
              }}
            >
              {description}
            </p>
          ) : null}
        </div>

        {action ? <div className={styles.headerActions}>{action}</div> : null}
      </div>
    </div>
  );
}
