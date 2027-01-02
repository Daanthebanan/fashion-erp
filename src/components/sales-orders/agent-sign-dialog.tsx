"use client";

import { useEffect, useState } from "react";
import { SignaturePad } from "@/components/signature/signature-pad";
import type { SalesTerms } from "@/lib/legal/sales-terms";
import { fetchSalesTerms } from "@/lib/legal/sales-terms-client";

export type OrderSignature = { signerName: string; signature: string; termsAccepted: true; termsVersionId: string };

/**
 * Venster waarin de klant (winkelier) bij de agent tekent voordat de order
 * wordt geplaatst: naam, handtekening en akkoord met de verkoopvoorwaarden.
 */
export function AgentSignDialog({
  customerName,
  defaultSigner,
  busy,
  onCancel,
  onConfirm,
  confirmLabel = "Tekenen en order plaatsen",
  intro,
}: {
  customerName: string;
  defaultSigner: string;
  busy: boolean;
  confirmLabel?: string;
  intro?: string;
  onCancel: () => void;
  onConfirm: (signature: OrderSignature) => void;
}) {
  const [signerName, setSignerName] = useState(defaultSigner);
  const [signature, setSignature] = useState("");
  const [terms, setTerms] = useState(false);
  const [salesTerms, setSalesTerms] = useState<SalesTerms | null>(null);
  const [showTerms, setShowTerms] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetchSalesTerms()
      .then((loaded) => {
        setSalesTerms(loaded);
        if (!loaded) {
          setError("Er zijn nog geen verkoopvoorwaarden. Een eigenaar of administrator vult ze in bij Instellingen → Verkoopvoorwaarden.");
        }
      })
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "De verkoopvoorwaarden konden niet worden geladen."),
      );
  }, []);

  function confirm() {
    if (!salesTerms) return;
    if (!signerName.trim() || !signature) return setError("Vul de naam in en laat de klant tekenen.");
    if (!terms) return setError("De klant moet akkoord gaan met de verkoopvoorwaarden.");
    onConfirm({ signerName: signerName.trim(), signature, termsAccepted: true, termsVersionId: salesTerms.id });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Order laten ondertekenen"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 1000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        background: "rgba(15, 23, 36, 0.45)",
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 520,
          maxHeight: "92vh",
          overflowY: "auto",
          borderRadius: 10,
          background: "#ffffff",
          padding: 24,
          boxShadow: "0 20px 50px rgba(0,0,0,0.25)",
        }}
      >
        <h2 style={{ margin: "0 0 4px", fontSize: 19 }}>Order laten ondertekenen</h2>
        <p style={{ margin: "0 0 18px", color: "#5f6b7a", fontSize: 14 }}>
          {intro ??
            `Laat ${customerName || "de klant"} hieronder tekenen. Daarna wordt de order geplaatst en krijgen de klant en het bedrijf dezelfde bevestiging met handtekening per mail.`}
        </p>

        <label style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }} htmlFor="sign-name">
          Naam ondertekenaar
        </label>
        <input
          id="sign-name"
          value={signerName}
          maxLength={120}
          onChange={(event) => setSignerName(event.target.value)}
          style={{ width: "100%", padding: "9px 10px", border: "1px solid #c6ccd4", borderRadius: 6, font: "inherit", marginBottom: 14 }}
        />

        <span style={{ display: "block", fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Handtekening</span>
        <SignaturePad onChange={setSignature} clearLabel="Opnieuw" hint="Teken met muis, vinger of pen." />

        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", marginTop: 16, fontSize: 13, color: "#3b4654", cursor: "pointer" }}>
          <input type="checkbox" checked={terms} onChange={(event) => setTerms(event.target.checked)} style={{ marginTop: 2 }} />
          <span>
            De klant gaat akkoord met de{" "}
            <button
              type="button"
              onClick={() => setShowTerms((value) => !value)}
              style={{ border: 0, background: "none", padding: 0, color: "#0875c1", font: "inherit", textDecoration: "underline", cursor: "pointer" }}
            >
              algemene verkoopvoorwaarden
            </button>
            .
          </span>
        </label>
        {showTerms && salesTerms && (
          <div
            style={{
              marginTop: 10,
              maxHeight: 220,
              overflowY: "auto",
              border: "1px solid #e3e8ee",
              borderRadius: 6,
              padding: "10px 12px",
              fontSize: 12,
              lineHeight: 1.5,
              whiteSpace: "pre-line",
              color: "#3b4654",
            }}
          >
            <strong>{salesTerms.title}</strong>
            {"\n\n"}
            {salesTerms.body}
          </div>
        )}

        {error && (
          <p role="alert" style={{ margin: "14px 0 0", color: "#b42318", fontSize: 13 }}>
            {error}
          </p>
        )}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 20 }}>
          <button type="button" className="exact-button-outline" onClick={onCancel} disabled={busy}
            style={{ padding: "9px 16px", border: "1px solid #c6ccd4", borderRadius: 6, background: "#fff", font: "inherit", cursor: "pointer" }}>
            Annuleren
          </button>
          <button type="button" onClick={confirm} disabled={busy || !salesTerms}
            style={{ padding: "9px 16px", border: 0, borderRadius: 6, background: "#0875c1", color: "#fff", font: "inherit", fontWeight: 600, cursor: "pointer" }}>
            {busy ? "Bezig…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
