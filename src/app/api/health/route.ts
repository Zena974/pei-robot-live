import { ingestTokenConfigured } from "@/lib/auth";
import { json } from "@/lib/http";
import { ensureStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await ensureStore();
    return json({
      ok: true,
      stockage: process.env.DATABASE_URL ? "postgres" : "fichier",
      jetonConfigure: ingestTokenConfigured(),
    });
  } catch {
    return json({ ok: false, erreur: "Stockage indisponible." }, 503);
  }
}
