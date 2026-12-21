"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import {
  createInvoiceForDelivery,
  loadDeliveriesToInvoice,
  type DeliveryToInvoice,
} from "@/lib/sales";
import styles from "./new-invoice.module.css";

function formatCurrency(value: number) {
  return new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: "EUR",
  }).format(value);
}

function formatDate(value: string) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("nl-NL").format(new Date(`${value}T12:00:00`));
}

/**
 * Ophea factureert per verzending: kies de levering (pakbon) waarvoor je een
 * factuur wilt maken. De factuur bevat alleen wat met die zending is
 * verstuurd.
 */
export default function NewInvoicePage() {
  const router = useRouter();
  const [deliveries, setDeliveries] = useState<DeliveryToInvoice[] | null>(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  useEffect(() => {
    loadDeliveriesToInvoice()
      .then(setDeliveries)
      .catch((caught) => {
        setDeliveries([]);
        setError(caught instanceof Error ? caught.message : "Leveringen laden mislukt.");
      });
  }, []);

  async function createInvoice(deliveryId: string) {
    setError("");
    setBusyId(deliveryId);
    try {
      const invoice = await createInvoiceForDelivery(deliveryId);
      router.push(`/facturen/${invoice.id}`);
    } catch (caught) {
      setBusyId("");
      setError(caught instanceof Error ? caught.message : "De factuur kon niet worden gemaakt.");
    }
  }

  return (
    <div>
      <div className={styles.breadcrumb}>
        <Link href="/facturen">Facturen</Link>
        <span>›</span>
        <span>Nieuwe factuur</span>
      </div>

      <PageHeader
        eyebrow="Financieel"
        title="Nieuwe factuur"
        description="Kies een verzending (pakbon). De factuur bevat alleen de artikelen en aantallen van die zending."
      />

      {error && <div className={styles.error}>{error}</div>}

      <section className="content-card">
        <div className="content-card-header">
          <div>
            <h2 className="content-card-title">Verzendingen zonder factuur</h2>
            <p className="content-card-description">
              Na het maken controleer je de conceptfactuur, maak je hem definitief en mail je hem naar de klant.
            </p>
          </div>
        </div>

        <div className="table-wrapper">
          <table className="data-table">
            <thead>
              <tr>
                <th>Pakbon</th>
                <th>Verzonden</th>
                <th>Order</th>
                <th>Klant</th>
                <th className="table-number">Stuks</th>
                <th className="table-number">Excl. btw</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(deliveries ?? []).map((delivery) => (
                <tr key={delivery.id}>
                  <td className="table-primary">{delivery.deliveryNumber}</td>
                  <td>{formatDate(delivery.deliveryDate)}</td>
                  <td>
                    <Link href={`/verkoop/${delivery.orderId}`} className="table-link">
                      {delivery.orderNumber}
                    </Link>
                  </td>
                  <td>{delivery.customerName}</td>
                  <td className="table-number">{delivery.quantity}</td>
                  <td className="table-number">{formatCurrency(delivery.subtotal)}</td>
                  <td className="table-number">
                    <button
                      className="button button-primary"
                      type="button"
                      disabled={busyId === delivery.id}
                      onClick={() => void createInvoice(delivery.id)}
                    >
                      {busyId === delivery.id ? "Factuur maken..." : "Factuur maken"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {deliveries === null && (
          <div className="article-empty-state">
            <p>Verzendingen laden…</p>
          </div>
        )}

        {deliveries !== null && deliveries.length === 0 && (
          <div className="article-empty-state">
            <h2>Geen verzendingen zonder factuur</h2>
            <p>
              Een verzending verschijnt hier zodra je bij een verkooporder op Leveren klikt en de levering
              bevestigt.
            </p>
            <Link href="/verkoop" className="button button-secondary">
              Naar verkooporders
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}
