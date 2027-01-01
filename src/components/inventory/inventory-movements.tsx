"use client";

import { useEffect, useState } from "react";

type Movement = {
  id: string;
  movement_type: string;
  quantity: number;
  reference_type: string | null;
  reference_id: string | null;
  created_at: string;
};

const MOVEMENT_LABELS: Record<string, string> = {
  INITIAL: "Beginvoorraad",
  CORRECTION: "Correctie",
  GOODS_RECEIPT: "Ontvangst",
  SALES_SHIPMENT: "Levering",
  RESERVATION: "Reservering",
  RELEASE: "Reservering vrijgegeven",
};

export function InventoryMovements({
  variantId,
}: {
  variantId: string;
}) {
  const [movements, setMovements] =
    useState<Movement[]>([]);

  useEffect(() => {
    async function load() {
      const response =
        await fetch(
          `/api/inventory/${variantId}/movements`,
        );

      const data =
        await response.json();

      setMovements(
        Array.isArray(data)
          ? data
          : [],
      );
    }

    load();
  }, [variantId]);

  if (movements.length === 0) {
    return (
      <p style={{ margin: 0, padding: "16px 20px", color: "#87919e", fontSize: 14 }}>
        Nog geen voorraadmutaties.
      </p>
    );
  }

  return (
    <div>
      {movements.map((movement) => (
        <div key={movement.id}>
          <div>
            {MOVEMENT_LABELS[movement.movement_type] ?? movement.movement_type}
          </div>

          <div>
            {movement.quantity > 0 ? "+" : ""}
            {movement.quantity}
          </div>

          <div>
            {new Intl.DateTimeFormat(
              "nl-NL",
            ).format(
              new Date(
                movement.created_at,
              ),
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
