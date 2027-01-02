import { useSyncExternalStore } from "react";
import { canEdit, resolveRights, type RightArea, type Rights } from "@/lib/auth/rights";

export type ClientAccess = {
  userId: string;
  email: string;
  fullName: string;
  role: string;
  isAgent: boolean;
  isAdmin: boolean;
  agencyId: string | null;
  agencyName: string;
  organizationName: string;
  organizationEmail: string;
  rights: Rights;
};

let access: ClientAccess | null = null;
const listeners = new Set<() => void>();

/** Haalt eenmalig op wie er is ingelogd (rol en agentschap). */
export async function loadAccess(): Promise<ClientAccess | null> {
  const response = await fetch("/api/me", { cache: "no-store" });
  if (!response.ok) return access;
  const body = (await response.json()) as {
    user?: { id?: string; email?: string; fullName?: string };
    access?: Partial<ClientAccess>;
    organization?: { name?: string; email?: string | null };
  };
  access = {
    userId: String(body.user?.id ?? ""),
    email: String(body.user?.email ?? ""),
    fullName: String(body.user?.fullName ?? ""),
    role: String(body.access?.role ?? "read_only"),
    isAgent: Boolean(body.access?.isAgent),
    isAdmin: Boolean(body.access?.isAdmin),
    agencyId: body.access?.agencyId ?? null,
    agencyName: String(body.access?.agencyName ?? ""),
    organizationName: String(body.organization?.name ?? ""),
    organizationEmail: String(body.organization?.email ?? ""),
    rights: body.access?.rights ?? resolveRights(String(body.access?.role ?? "read_only"), null),
  };
  listeners.forEach((listener) => listener());
  return access;
}

export function getAccessSnapshot() {
  return access;
}

export function isAgentUser() {
  return Boolean(access?.isAgent);
}

/** Mag de ingelogde medewerker minstens één van deze onderdelen bewerken? */
export function userCanEdit(...areas: RightArea[]) {
  return Boolean(access && canEdit(access.rights, areas));
}

export function useAccess() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => access,
    () => null,
  );
}
