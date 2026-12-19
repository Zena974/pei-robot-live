import { bearerAuthorized, ingestTokenConfigured } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
import { getTelemetry, ingestTelemetry, markVoiceSpoken } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const accountId = url.searchParams.get("accountId") || undefined;
    const data = await getTelemetry(accountId);
    return json(data);
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    if (!ingestTokenConfigured()) {
      return json({ erreur: "Le jeton d'ingestion n'est pas configuré." }, 503);
    }
    if (!bearerAuthorized(request)) {
      return json({ erreur: "Jeton d'ingestion invalide." }, 401);
    }
    const body = (await request.json()) as Record<string, unknown>;
    if (!body || typeof body !== "object") {
      return json({ erreur: "Corps JSON attendu." }, 400);
    }
    const bundle = await ingestTelemetry(body);
    return json({ ok: true, accountId: bundle.meta.id, updatedAt: bundle.live.updatedAt });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(request: Request) {
  try {
    const body = (await request.json()) as { ids?: string[] };
    await markVoiceSpoken(Array.isArray(body.ids) ? body.ids.map(String) : []);
    return json({ ok: true });
  } catch (error) {
    return errorResponse(error);
  }
}
