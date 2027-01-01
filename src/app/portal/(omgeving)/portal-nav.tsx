"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "../portal-app.module.css";

type Item = { href: string; label: string; exact?: boolean };

export function PortalNav({ items }: { items: Item[] }) {
  const pathname = usePathname();

  return (
    <nav className={styles.nav}>
      {items.map((item) => {
        const active = item.exact
          ? pathname === item.href
          : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`${styles.navLink} ${active ? styles.navActive : ""}`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Taalknop die na het wisselen op dezelfde pagina terugkomt. */
export function LanguageButton({
  action,
  next,
  label,
  title,
  className,
}: {
  action: (formData: FormData) => Promise<void>;
  next: "nl" | "en";
  label: string;
  title: string;
  className: string;
}) {
  const pathname = usePathname();
  return (
    <form action={action}>
      <input type="hidden" name="language" value={next} />
      <input type="hidden" name="back" value={pathname} />
      <button className={className} type="submit" title={title}>
        {label}
      </button>
    </form>
  );
}
