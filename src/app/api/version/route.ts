import { NextResponse } from "next/server";
import { APP_VERSION } from "@/lib/app-version";

// Vast per deploy, dus dit kost geen serverwerk en geen databasevraag.
export const dynamic = "force-static";

export function GET() {
  return NextResponse.json({ version: APP_VERSION });
}
