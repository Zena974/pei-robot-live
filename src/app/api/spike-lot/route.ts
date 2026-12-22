import { errorResponse, json } from "@/lib/http";
import { getTelemetry } from "@/lib/store";
import { getLotState, setLot, isLotAccount, parseLot, LOT_ACCOUNTS, LOT_MIN, LOT_MAX } from "@/lib/lot-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// CDC-200 : lot du compteur de spikes par compte.
// GET : lots demandes + etat reel lu par le pont dans les fichiers de statut SpikeCounter (lot_report).
// POST : { account: "6695631", lot: 0.5 }  (enregistre seulement la demande ; le pont l'applique dans MT5)

type Report = Record<string, unknown>;

async function report(): Promise<Report | null> {
  try {
    const data = await getTelemetry();
    const b = data.accounts.find((a) => a.meta.id === "6736239" || a.meta.login === "6736239");
    const sc = b?.live.spike_counters as unknown as { lot_report?: Report } | null | undefined;
    return sc?.lot_report ?? null;
  } catch {
    return null;
  }
}

export async function GET() {
  try {
    const requested = await getLotState();
    return json({ ok: true, accounts: LOT_ACCOUNTS, requested, report: await report(), min: LOT_MIN, max: LOT_MAX });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { account?: unknown; lot?: unknown };
    const account = typeof body?.account === "number" ? String(body.account) : body?.account;
    if (!isLotAccount(account)) {
      return json({ erreur: "compte inconnu" }, 400);
    }
    const lot = parseLot(body?.lot);
    if (lot === null) {
      return json({ erreur: `lot invalide (entre ${LOT_MIN} et ${LOT_MAX}, 2 decimales max)` }, 400);
    }
    const requested = await setLot(account, lot);
    return json({ ok: true, account, lot, requested });
  } catch (error) {
    return errorResponse(error);
  }
}
