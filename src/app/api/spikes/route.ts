import { errorResponse, json } from "@/lib/http";
import { loadSpikesPayload } from "@/lib/spikes-payload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return json(await loadSpikesPayload());
  } catch (error) {
    return errorResponse(error);
  }
}
