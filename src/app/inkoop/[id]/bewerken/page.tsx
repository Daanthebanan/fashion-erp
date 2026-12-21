"use client";

import { use } from "react";
import { PurchaseOrderForm } from "@/components/purchasing/PurchaseOrderForm";

export default function EditPurchaseOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <PurchaseOrderForm orderId={id} />;
}
