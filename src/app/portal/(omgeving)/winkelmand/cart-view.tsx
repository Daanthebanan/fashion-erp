"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearCart, readCart, subscribeCart, writeCart, type CartLine } from "@/lib/portal/cart";
import { isAllowedDeliveryDate } from "@/lib/portal/delivery-date";
import styles from "../../portal-app.module.css";
import cart from "./cart.module.css";
import { SignaturePad } from "@/components/signature/signature-pad";

export type Suggestion = {
  productId: string;
  collection: string;
  name: string;
  color: string;
  price: number;
  imageUrl: string;
};

type Texts = Record<
  | "empty" | "continueShopping" | "remove" | "color" | "size" | "quantity" | "unitPrice"
  | "total" | "subtotal" | "shipping" | "free" | "freeReached" | "freeProgress" | "vat"
  | "deliveryDate" | "earliest" | "notes" | "place" | "placing" | "exclVat"
  | "errorEmpty" | "errorDate" | "errorNotEnough" | "errorUnavailable" | "errorGeneric"
  | "termsAccept" | "termsLink" | "errorTerms" | "errorTermsChanged" | "errorTermsMissing" | "marketingOptIn"
  | "signature" | "signatureHint" | "signatureClear" | "signerName" | "errorSignature"
  | "completeOrder" | "completeOrderIntro" | "itemsInCart" | "pieces" | "amount"
  | "brand" | "season" | "colorCode" | "salesPrice" | "rrp",
  string
>;

const key = (productId: string, color: string) => `${productId}|${color.trim().toLowerCase()}`;

/**
 * Winkelmand zoals in een webshop: per artikel en kleur een blok met de foto
 * van de voorkant en de maten ernaast, een balk naar gratis verzending en
 * suggesties uit dezelfde collectie.
 */
export function CartView({
  organizationId,
  language,
  earliestDate,
  shippingFreeFrom,
  shippingCosts,
  images,
  sizeOrder,
  details,
  suggestions,
  marketingOptedIn,
  termsVersionId,
  texts,
}: {
  organizationId: string;
  language: "nl" | "en";
  earliestDate: string;
  shippingFreeFrom: number;
  shippingCosts: number;
  images: Record<string, string>;
  sizeOrder: Record<string, string[]>;
  details: Record<string, { brand: string; season: string; rrp: number; colorCode: string }>;
  suggestions: Suggestion[];
  /** Staat de klant al ingeschreven voor mails? Dan geen vinkje tonen. */
  marketingOptedIn: boolean;
  /** De versie van de voorwaarden waar de klant hier mee akkoord gaat. */
  termsVersionId: string;
  texts: Texts;
}) {
  const router = useRouter();
  const [lines, setLines] = useState<CartLine[] | null>(null);
  const [deliveryDate, setDeliveryDate] = useState(earliestDate);
  const [notes, setNotes] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [signature, setSignature] = useState("");
  const [signerName, setSignerName] = useState("");
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState("");
  const [problemIds, setProblemIds] = useState<string[]>([]);

  useEffect(() => {
    const load = () => setLines(readCart(organizationId));
    const frame = window.requestAnimationFrame(load);
    const unsubscribe = subscribeCart(load);
    return () => {
      window.cancelAnimationFrame(frame);
      unsubscribe();
    };
  }, [organizationId]);

  const money = (value: number) =>
    new Intl.NumberFormat(language === "en" ? "en-IE" : "nl-NL", { style: "currency", currency: "EUR" }).format(
      value,
    );

  if (lines === null) return null;

  if (!lines.length) {
    return (
      <>
        <section className={styles.card}>
          <p className={styles.muted}>{texts.empty}</p>
          <Link className={styles.primaryLink} href="/portal/collectie">
            {texts.continueShopping}
          </Link>
        </section>
        <Suggestions items={suggestions.slice(0, 4)} title={texts.completeOrder} money={money} />
      </>
    );
  }

  // Zoals de orderbevestiging: per artikel en kleur een blok met foto, merk
  // en seizoen, en één regel met de maten als kolommen.
  type Group = { id: string; productId: string; code: string; name: string; color: string; lines: CartLine[] };
  const groups: Group[] = [];
  for (const line of lines) {
    const id = key(line.productId, line.color);
    let group = groups.find((item) => item.id === id);
    if (!group) {
      group = { id, productId: line.productId, code: line.code, name: line.name, color: line.color, lines: [] };
      groups.push(group);
    }
    group.lines.push(line);
  }
  const sizesOf = (group: Group) => {
    const present = [...new Set(group.lines.map((line) => line.size))];
    const order = sizeOrder[group.productId] ?? [];
    return [
      ...order.filter((size) => present.includes(size)),
      ...present.filter((size) => !order.includes(size)),
    ];
  };

  const pieces = lines.reduce((sum, line) => sum + line.quantity, 0);
  const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.price, 0);
  const shipping = subtotal >= shippingFreeFrom ? 0 : shippingCosts;
  const vat = (subtotal + shipping) * 0.21;
  const total = subtotal + shipping + vat;
  const progress = Math.min(100, Math.round((subtotal / Math.max(shippingFreeFrom, 1)) * 100));

  // Suggesties: eerst uit dezelfde collectie(s), niet wat al in de mand ligt.
  const inCart = new Set(lines.map((line) => key(line.productId, line.color)));
  const cartProducts = new Set(groups.map((group) => group.productId));
  const collections = new Set(
    suggestions.filter((item) => cartProducts.has(item.productId)).map((item) => item.collection),
  );
  const picks = suggestions
    .filter((item) => !inCart.has(key(item.productId, item.color)))
    .sort(
      (a, b) =>
        Number(collections.has(b.collection)) - Number(collections.has(a.collection)) ||
        Number(cartProducts.has(a.productId)) - Number(cartProducts.has(b.productId)),
    )
    .slice(0, 4);

  function update(variantId: string, quantity: number) {
    writeCart(
      organizationId,
      (lines ?? []).map((line) =>
        line.variantId === variantId ? { ...line, quantity: Math.max(0, Math.floor(quantity) || 0) } : line,
      ),
    );
  }

  function removeColor(productId: string, color: string) {
    writeCart(
      organizationId,
      (lines ?? []).filter((line) => !(line.productId === productId && line.color === color)),
    );
  }

  async function place() {
    setError("");
    setProblemIds([]);
    if (!lines?.length) return setError(texts.errorEmpty);
    if (!isAllowedDeliveryDate(deliveryDate)) return setError(texts.errorDate);
    if (!signerName.trim() || !signature) return setError(texts.errorSignature);
    if (!termsAccepted) return setError(texts.errorTerms);

    setPlacing(true);
    const response = await fetch("/api/portal/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        lines: lines.map((line) => ({ variantId: line.variantId, quantity: line.quantity })),
        deliveryDate,
        notes,
        termsAccepted,
        termsVersionId,
        marketingOptIn: marketing,
        signature,
        signerName: signerName.trim(),
      }),
    }).catch(() => null);
    const body = (await response?.json().catch(() => null)) as
      | { ok?: boolean; orderId?: string; error?: string; variantIds?: string[] }
      | null;
    setPlacing(false);

    if (response?.ok && body?.ok && body.orderId) {
      clearCart(organizationId);
      router.push(`/portal/geschiedenis/order/${body.orderId}?geplaatst=1`);
      return;
    }
    if (body?.error === "unavailable" && body.variantIds?.length) {
      writeCart(organizationId, lines.filter((line) => !body.variantIds!.includes(line.variantId)));
      return setError(texts.errorUnavailable);
    }
    if (body?.error === "notEnough") {
      setProblemIds(body.variantIds ?? []);
      return setError(texts.errorNotEnough);
    }
    if (body?.error === "deliveryDate") return setError(texts.errorDate);
    if (body?.error === "terms") return setError(texts.errorTerms);
    if (body?.error === "termsMissing") return setError(texts.errorTermsMissing);
    if (body?.error === "termsChanged") {
      // Nieuwe versie ophalen; de klant moet opnieuw akkoord gaan.
      setTermsAccepted(false);
      router.refresh();
      return setError(texts.errorTermsChanged);
    }
    if (body?.error === "signature") return setError(texts.errorSignature);
    if (body?.error === "empty") return setError(texts.errorEmpty);
    setError(texts.errorGeneric);
  }

  return (
    <>
      <div className={cart.shippingBar} role="status">
        <div className={cart.shippingBarText}>
          <span>
            {shipping === 0
              ? texts.freeReached
              : texts.freeProgress.replace("{amount}", money(shippingFreeFrom - subtotal))}
          </span>
          <span className={styles.muted}>{texts.itemsInCart.replace("{count}", String(pieces))}</span>
        </div>
        <div className={cart.shippingTrack}>
          <div
            className={`${cart.shippingFill} ${shipping === 0 ? cart.shippingFillDone : ""}`}
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <div className={cart.cartLayout}>
        <div>
          {groups.map((group) => {
            const sizes = sizesOf(group);
            const info = details[group.id];
            const image = images[group.id] ?? "";
            const href = `/portal/artikel/${group.productId}?kleur=${encodeURIComponent(group.color)}`;
            const pieces = group.lines.reduce((sum, line) => sum + line.quantity, 0);
            const amount = group.lines.reduce((sum, line) => sum + line.quantity * line.price, 0);
            const codeWithColor = info?.colorCode ? `${group.code}-${info.colorCode}` : group.code;
            return (
              <article key={group.id} className={cart.cartBlock}>
                <div className={cart.cartBlockHead}>
                  <Link className={cart.cartThumb} href={href}>
                    {image ? (
                      <img
                        src={image}
                        alt={`${group.name} ${group.color}`}
                        width={96}
                        height={96}
                      />
                    ) : (
                      <span>{group.code}</span>
                    )}
                  </Link>
                  <div className={cart.cartBlockTitle}>
                    <Link className={cart.cartName} href={href}>
                      {codeWithColor} — {group.name}
                    </Link>
                    {info?.brand && (
                      <div className={cart.cartMeta}>
                        {texts.brand}: {info.brand}
                      </div>
                    )}
                  </div>
                  <div className={cart.cartBlockAmount}>
                    {money(amount)}
                    <button
                      className={cart.removeButton}
                      type="button"
                      onClick={() => removeColor(group.productId, group.color)}
                    >
                      {texts.remove}
                    </button>
                  </div>
                </div>
                <div className={cart.tableScroll}>
                  <table className={cart.cartTable}>
                    <colgroup>
                      <col className={cart.colColor} />
                      <col className={cart.colCode} />
                      {sizes.map((size) => (
                        <col key={size} />
                      ))}
                      <col className={cart.colTotal} />
                      <col className={cart.colPrice} />
                      <col className={cart.colPrice} />
                    </colgroup>
                    <thead>
                      <tr>
                        <th>{texts.color}</th>
                        <th>{texts.colorCode}</th>
                        {sizes.map((size) => (
                          <th key={size} className={cart.center}>
                            {size}
                          </th>
                        ))}
                        <th className={cart.right}>{texts.total}</th>
                        <th className={cart.right}>{texts.salesPrice}</th>
                        <th className={cart.right}>{texts.rrp}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td>{group.color}</td>
                        <td>{info?.colorCode || "—"}</td>
                        {sizes.map((size) => {
                          const line = group.lines.find((item) => item.size === size);
                          return (
                            <td key={size} className={cart.center}>
                              {line ? (
                                <input
                                  className={`${cart.qtyInput} ${problemIds.includes(line.variantId) ? cart.qtyProblem : ""}`}
                                  type="number"
                                  min={0}
                                  value={line.quantity}
                                  aria-label={`${texts.quantity} ${group.name} ${group.color} ${size}`}
                                  onChange={(event) => update(line.variantId, Number(event.target.value))}
                                />
                              ) : (
                                <span className={styles.muted}>–</span>
                              )}
                            </td>
                          );
                        })}
                        <td className={cart.right}>{pieces}</td>
                        <td className={cart.right}>{money(group.lines[0]?.price ?? 0)}</td>
                        <td className={cart.right}>{info?.rrp ? money(info.rrp) : "—"}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </article>
            );
          })}
          <p style={{ marginTop: 4 }}>
            <Link className={styles.tableLink} href="/portal/collectie">
              ← {texts.continueShopping}
            </Link>
          </p>
        </div>

        <section className={cart.cartSummary}>
          <div className={cart.summaryRow}>
            <span>
              {texts.subtotal} <span className={styles.muted}>{texts.exclVat}</span>
            </span>
            <span>{money(subtotal)}</span>
          </div>
          <div className={cart.summaryRow}>
            <span>{texts.shipping}</span>
            <span className={shipping === 0 ? cart.freeText : undefined}>
              {shipping === 0 ? texts.free : money(shipping)}
            </span>
          </div>
          <div className={cart.summaryRow}>
            <span>{texts.vat} 21%</span>
            <span>{money(vat)}</span>
          </div>
          <div className={`${cart.summaryRow} ${cart.summaryTotal}`}>
            <span>{texts.total}</span>
            <span>{money(total)}</span>
          </div>

          <label className={cart.fieldLabel} htmlFor="delivery-date">
            {texts.deliveryDate}
          </label>
          <input
            id="delivery-date"
            className={cart.field}
            type="date"
            min={earliestDate}
            value={deliveryDate}
            onChange={(event) => setDeliveryDate(event.target.value)}
          />
          <p className={cart.hint}>{texts.earliest}</p>

          <label className={cart.fieldLabel} htmlFor="order-notes">
            {texts.notes}
          </label>
          <textarea
            id="order-notes"
            className={cart.field}
            rows={3}
            value={notes}
            maxLength={1000}
            onChange={(event) => setNotes(event.target.value)}
          />

          <label className={cart.fieldLabel} htmlFor="order-signer">
            {texts.signerName}
          </label>
          <input
            id="order-signer"
            className={cart.field}
            value={signerName}
            maxLength={120}
            autoComplete="name"
            onChange={(event) => setSignerName(event.target.value)}
          />
          <span className={cart.fieldLabel}>{texts.signature}</span>
          <SignaturePad
            onChange={setSignature}
            clearLabel={texts.signatureClear}
            hint={texts.signatureHint}
          />

          <label className={cart.checkRow}>
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(event) => {
                setTermsAccepted(event.target.checked);
                if (event.target.checked && (error === texts.errorTerms || error === texts.errorTermsChanged)) setError("");
              }}
            />
            <span>
              {texts.termsAccept}{" "}
              <a href="/portal/voorwaarden" target="_blank" rel="noopener noreferrer">
                {texts.termsLink}
              </a>
              .
            </span>
          </label>
          {!marketingOptedIn && (
            <label className={cart.checkRow}>
              <input
                type="checkbox"
                checked={marketing}
                onChange={(event) => setMarketing(event.target.checked)}
              />
              <span>{texts.marketingOptIn}</span>
            </label>
          )}

          {error && (
            <div className={cart.error} role="alert">
              {error}
            </div>
          )}

          <button
            className={cart.placeButton}
            type="button"
            disabled={placing}
            onClick={() => void place()}
          >
            {placing ? texts.placing : `${texts.place} · ${money(total)}`}
          </button>
        </section>
      </div>

      <Suggestions
        items={picks}
        title={texts.completeOrder}
        intro={collections.size ? texts.completeOrderIntro : ""}
        money={money}
      />
    </>
  );
}

function Suggestions({
  items,
  title,
  intro,
  money,
}: {
  items: Suggestion[];
  title: string;
  intro?: string;
  money: (value: number) => string;
}) {
  if (!items.length) return null;
  return (
    <section style={{ marginTop: 24 }}>
      <h2 className={styles.cardTitle} style={{ fontSize: 18 }}>
        {title}
      </h2>
      {intro && <p className={styles.pageIntro}>{intro}</p>}
      <div className={styles.grid}>
        {items.map((item) => (
          <Link
            key={`${item.productId}-${item.color}`}
            className={styles.tile}
            href={`/portal/artikel/${item.productId}?kleur=${encodeURIComponent(item.color)}`}
          >
            <div className={styles.tileImage}>
              {item.imageUrl ? (
                <img src={item.imageUrl} alt={`${item.name} ${item.color}`} loading="lazy" />
              ) : (
                <div className={styles.noImage}>{item.name}</div>
              )}
            </div>
            <div className={styles.tileBody}>
              <span className={styles.tileName}>{item.name}</span>
              <span className={styles.tileCode}>{item.color}</span>
              <span className={styles.tilePrice}>{money(item.price)}</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
