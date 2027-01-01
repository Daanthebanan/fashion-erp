"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/ui/page-header";
import type { SyncResult } from "@/lib/shopify/sync";

type Status = {
  configured: boolean;
  missing: string[];
  apiVersion: string | null;
  connection: {
    ok: boolean;
    shopName?: string;
    domain?: string;
    currency?: string;
    taxesIncluded?: boolean;
    location?: string;
    locations?: string[];
    error?: string;
  };
  runs: Array<{
    id: string;
    kind: "products" | "inventory";
    dry_run: boolean;
    status: string;
    summary: Record<string, number | string | null>;
    started_at: string;
  }>;
  runsError: string | null;
};

const actionLabels: Record<string, string> = {
  create: "Nieuw (concept)",
  update: "Bijwerken",
  draft: "Op concept zetten",
  skip: "Overgeslagen",
};

const statusLabels: Record<string, string> = {
  running: "Bezig",
  success: "Gelukt",
  partial: "Deels gelukt",
  failed: "Mislukt",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("nl-NL", { dateStyle: "short", timeStyle: "short" }).format(
    new Date(value),
  );
}

function summaryText(kind: string, summary: Record<string, number | string | null>) {
  if (kind === "products") {
    return `${summary.create ?? 0} nieuw, ${summary.update ?? 0} bijwerken, ${summary.reactivate ? `${summary.reactivate} weer actief, ` : ""}${summary.draft ?? 0} naar concept, ${summary.skip ?? 0} overgeslagen${summary.errors ? `, ${summary.errors} fouten` : ""}`;
  }
  return `${summary.variants ?? 0} varianten, ${summary.changes ?? 0} wijzigingen, ${summary.forSale ?? 0} te koop${summary.errors ? `, ${summary.errors} fouten` : ""}`;
}

async function fetchStatus(): Promise<Status> {
  const response = await fetch("/api/shopify/status", { cache: "no-store" });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? "Status ophalen mislukt.");
  return body;
}

export default function ShopifySettingsPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<SyncResult | null>(null);
  // Een echte run vraagt eerst om bevestiging in de pagina zelf (geen
  // browser-pop-up, die werkt niet overal).
  const [confirming, setConfirming] = useState<"products" | "inventory" | null>(null);

  const loadStatus = useCallback(async () => {
    setStatus(await fetchStatus());
  }, []);

  useEffect(() => {
    let active = true;
    fetchStatus()
      .then((body) => {
        if (active) setStatus(body);
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : String(cause));
      });
    return () => {
      active = false;
    };
  }, []);

  async function run(kind: "products" | "inventory", dryRun: boolean) {
    setConfirming(null);
    setBusy(`${kind}-${dryRun ? "dry" : "live"}`);
    setError("");
    try {
      const response = await fetch("/api/shopify/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, dryRun }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "Synchroniseren mislukt.");
      setResult(body);
      await loadStatus();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy("");
    }
  }

  const connected = Boolean(status?.connection.ok);

  return (
    <div>
      <PageHeader
        eyebrow="Instellingen"
        title="Shopify"
        description="Artikelen, prijzen, foto's en voorraad van STiTch naar de webshop. STiTch is de bron."
      />

      {error ? (
        <div className="content-card" style={{ borderColor: "var(--danger)", color: "var(--danger)", padding: 14, marginBottom: 14 }}>
          {error}
        </div>
      ) : null}

      <section className="content-card" style={{ padding: 16, marginBottom: 14 }}>
        <h2 style={{ margin: "0 0 10px", fontSize: 14 }}>Verbinding</h2>
        {!status ? (
          <p>Laden…</p>
        ) : !status.configured ? (
          <p>
            Nog niet ingesteld. Ontbrekend in <code>.env.local</code>: {status.missing.join(", ")}.
          </p>
        ) : connected ? (
          <div style={{ display: "grid", gap: 4, fontSize: 12 }}>
            <div>
              Winkel: <strong>{status.connection.shopName}</strong> ({status.connection.domain})
            </div>
            <div>Voorraadlocatie: {status.connection.location}</div>
            <div>
              Valuta: {status.connection.currency} · API-versie {status.apiVersion}
            </div>
            {status.connection.taxesIncluded === false ? (
              <div style={{ color: "var(--warning)" }}>
                Let op: in Shopify staat &quot;Prijzen zijn inclusief btw&quot; uit. De CAP uit
                STiTch is inclusief btw; zet dit aan bij Instellingen &gt; Belastingen en heffingen.
              </div>
            ) : null}
          </div>
        ) : (
          <p style={{ color: "var(--danger)" }}>{status.connection.error}</p>
        )}
      </section>

      <section className="content-card" style={{ padding: 16, marginBottom: 14 }}>
        <h2 style={{ margin: "0 0 6px", fontSize: 14 }}>Synchroniseren</h2>
        <p style={{ margin: "0 0 12px", fontSize: 12, color: "var(--text-secondary)" }}>
          Een proefrun leest Shopify maar verandert niets. Nieuwe producten komen in Shopify als
          concept; je zet ze daar zelf op actief. Webshopvoorraad per variant is het laagste van
          Open-to-buy vrij en de vrije voorraad in het magazijn.
        </p>
        <div className="button-group">
          <button
            className="button button-secondary"
            disabled={!connected || Boolean(busy)}
            onClick={() => run("products", true)}
          >
            {busy === "products-dry" ? "Bezig…" : "Proefrun artikelen"}
          </button>
          <button
            className="button button-primary"
            disabled={!connected || Boolean(busy)}
            onClick={() => setConfirming("products")}
          >
            {busy === "products-live" ? "Bezig…" : "Artikelen synchroniseren"}
          </button>
          <button
            className="button button-secondary"
            disabled={!connected || Boolean(busy)}
            onClick={() => run("inventory", true)}
          >
            {busy === "inventory-dry" ? "Bezig…" : "Proefrun voorraad"}
          </button>
          <button
            className="button button-primary"
            disabled={!connected || Boolean(busy)}
            onClick={() => setConfirming("inventory")}
          >
            {busy === "inventory-live" ? "Bezig…" : "Voorraad synchroniseren"}
          </button>
        </div>
        {confirming ? (
          <div
            style={{
              marginTop: 12,
              padding: 12,
              border: "1px solid var(--warning)",
              background: "var(--warning-light)",
              borderRadius: 4,
              fontSize: 12,
            }}
          >
            <p style={{ margin: "0 0 10px" }}>
              {confirming === "products"
                ? "Artikelen nu echt naar Shopify schrijven? Nieuwe producten komen als concept; bestaande producten worden bijgewerkt."
                : "Voorraad nu echt in Shopify bijwerken?"}
            </p>
            <div className="button-group">
              <button className="button button-primary" onClick={() => run(confirming, false)}>
                Ja, synchroniseren
              </button>
              <button className="button button-secondary" onClick={() => setConfirming(null)}>
                Annuleren
              </button>
            </div>
          </div>
        ) : null}
      </section>

      {result ? (
        <section className="content-card" style={{ padding: 16, marginBottom: 14 }}>
          <h2 style={{ margin: "0 0 6px", fontSize: 14 }}>
            {result.dryRun ? "Proefrun" : "Resultaat"}{" "}
            {result.kind === "products" ? "artikelen" : "voorraad"}:{" "}
            {statusLabels[result.status] ?? result.status}
          </h2>
          <p style={{ margin: "0 0 10px", fontSize: 12 }}>
            {summaryText(result.kind, result.summary)}
          </p>

          {result.log.length ? (
            <ul style={{ fontSize: 12, margin: "0 0 12px", paddingLeft: 18 }}>
              {result.log.map((entry, index) => (
                <li
                  key={index}
                  style={{ color: entry.level === "error" ? "var(--danger)" : entry.level === "warn" ? "var(--warning)" : undefined }}
                >
                  {entry.productCode ?? entry.sku ? `${entry.productCode ?? entry.sku}: ` : ""}
                  {entry.message}
                </li>
              ))}
            </ul>
          ) : null}

          {result.products?.length ? (
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Artikel</th>
                    <th>Naam</th>
                    <th>Actie</th>
                    <th className="table-number">Varianten</th>
                    <th className="table-number">Nieuwe foto&apos;s</th>
                    <th className="table-number">Prijs (CAP)</th>
                    <th>Opmerking</th>
                  </tr>
                </thead>
                <tbody>
                  {result.products.map((item) => (
                    <tr key={item.productId}>
                      <td className="table-primary">{item.code}</td>
                      <td>{item.name}</td>
                      <td>{actionLabels[item.action]}</td>
                      <td className="table-number">
                        {item.variants}
                        {item.variantsRemoved ? ` (−${item.variantsRemoved})` : ""}
                      </td>
                      <td className="table-number">{item.newImages}</td>
                      <td className="table-number">{item.priceRange}</td>
                      <td style={{ color: item.result === "error" ? "var(--danger)" : undefined }}>
                        {item.error ?? item.reason ?? (item.result === "ok" ? "Gelukt" : "")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {result.inventory?.length ? (
            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th className="table-number">Ingekocht</th>
                    <th className="table-number">Verkocht</th>
                    <th className="table-number">Aanwezig</th>
                    <th className="table-number">Gereserveerd</th>
                    <th className="table-number">Nu in Shopify</th>
                    <th className="table-number">Nieuw</th>
                  </tr>
                </thead>
                <tbody>
                  {result.inventory.map((item) => (
                    <tr key={item.sku}>
                      <td className="table-primary">{item.sku}</td>
                      <td className="table-number">{item.purchased}</td>
                      <td className="table-number">{item.sold}</td>
                      <td className="table-number">{item.onHand}</td>
                      <td className="table-number">{item.reserved}</td>
                      <td className="table-number">{item.current ?? "–"}</td>
                      <td
                        className="table-number"
                        style={{ fontWeight: item.current !== item.target ? 700 : undefined }}
                      >
                        {item.target}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      ) : null}

      <section className="content-card" style={{ padding: 16 }}>
        <h2 style={{ margin: "0 0 10px", fontSize: 14 }}>Logboek</h2>
        {status?.runsError ? (
          <p style={{ color: "var(--warning)" }}>{status.runsError}</p>
        ) : status?.runs.length ? (
          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Moment</th>
                  <th>Soort</th>
                  <th>Proefrun</th>
                  <th>Status</th>
                  <th>Samenvatting</th>
                </tr>
              </thead>
              <tbody>
                {status.runs.map((runItem) => (
                  <tr key={runItem.id}>
                    <td>{formatDate(runItem.started_at)}</td>
                    <td>{runItem.kind === "products" ? "Artikelen" : "Voorraad"}</td>
                    <td>{runItem.dry_run ? "Ja" : "Nee"}</td>
                    <td>{statusLabels[runItem.status] ?? runItem.status}</td>
                    <td>{summaryText(runItem.kind, runItem.summary ?? {})}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p style={{ fontSize: 12 }}>Nog geen runs.</p>
        )}
      </section>
    </div>
  );
}
