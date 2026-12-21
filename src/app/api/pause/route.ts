import { bearerAuthorized } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
import { getTelemetry } from "@/lib/store";
import { getPauseState, setPause, PAUSE_ROBOTS, type PauseRobot } from "@/lib/pause-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// CDC-195 : etat des boutons PAUSE / PLAY (compteur de spikes, PI).
// GET : etat demande + etat reel lu par le pont dans les fichiers de statut des robots (pause_report).
// POST : { robot: "spike" | "pi", paused: true | false }.

type Report = Record<string, unknown>;

async function report(): Promise<Report | null> {
  try {
    const data = await getTelemetry();
    const b = data.accounts.find((a) => a.meta.id === "6736239" || a.meta.login === "6736239");
    const sc = b?.live.spike_counters as unknown as { pause_report?: Report } | null | undefined;
    return sc?.pause_report ?? null;
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const state = await getPauseState();
    return json({ ok: true, requested: state, report: await report() });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { robot?: unknown; paused?: unknown };
    const robot = String(body?.robot ?? "") as PauseRobot;
    if (!PAUSE_ROBOTS.includes(robot)) {
      return json({ erreur: "robot doit etre spike ou pi" }, 400);
    }
    if (typeof body?.paused !== "boolean") {
      return json({ erreur: "paused doit etre true ou false" }, 400);
    }
    const state = await setPause(robot, body.paused);
    return json({ ok: true, requested: state, byBridge: bearerAuthorized(request) });
  } catch (error) {
    return errorResponse(error);
  }
}
