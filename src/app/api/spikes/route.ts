import { errorResponse, json } from "@/lib/http";
import { getTelemetry } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACCOUNT = "6736239";

export async function GET() {
  try {
    const data = await getTelemetry(ACCOUNT);
    const bundle = data.accounts.find((a) => a.meta.id === ACCOUNT || a.meta.login === ACCOUNT);
    return json({
      accountId: ACCOUNT,
      updatedAt: bundle?.live.updatedAt ?? null,
      stale: data.stale,
      spike_counters: bundle?.live.spike_counters ?? null,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
