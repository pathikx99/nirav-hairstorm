import { NextRequest, NextResponse } from "next/server";

const BACKEND_API_URL = (
  process.env.BACKEND_API_URL ||
  process.env.NEXT_PUBLIC_API_URL ||
  "http://127.0.0.1:8000/api/v1"
).replace(/\/$/, "");

const SALON_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function isSameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // non-browser or same-origin tools
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  const salonId = (req.nextUrl.searchParams.get("salon_id") || "default").trim();
  if (!SALON_ID_RE.test(salonId)) {
    return NextResponse.json({ detail: "Invalid salon_id." }, { status: 422 });
  }

  try {
    const upstream = await fetch(
      `${BACKEND_API_URL}/inventory/exclusions?salon_id=${encodeURIComponent(salonId)}`,
      { cache: "no-store" }
    );
    const body = await upstream.text();
    return new NextResponse(body, {
      status: upstream.status,
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Inventory backend unreachable." },
      { status: 502 }
    );
  }
}

export async function PUT(req: NextRequest) {
  if (!isSameOrigin(req)) {
    return NextResponse.json(
      { detail: "Cross-origin inventory updates are not permitted." },
      { status: 403 }
    );
  }

  let payload: string;
  try {
    payload = await req.text();
    JSON.parse(payload);
  } catch {
    return NextResponse.json({ detail: "Invalid JSON body." }, { status: 400 });
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  const serverApiKey = process.env.INVENTORY_API_KEY?.trim();
  if (serverApiKey) {
    headers["X-Inventory-Key"] = serverApiKey;
  }

  try {
    const upstream = await fetch(`${BACKEND_API_URL}/inventory/exclusions`, {
      method: "PUT",
      headers,
      body: payload,
      cache: "no-store",
    });
    const body = await upstream.text();
    return new NextResponse(body, {
      status: upstream.status,
      headers: { "Content-Type": "application/json" },
    });
  } catch {
    return NextResponse.json(
      { detail: "Inventory backend unreachable." },
      { status: 502 }
    );
  }
}
