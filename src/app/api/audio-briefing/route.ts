import { getTelemetry } from "@/lib/store";
import {
  buildAllAccountsBriefing,
  buildAllAccountsShortUpdate,
  buildMarketBriefing,
  buildShortMarketUpdate,
  withSharedMarkets,
  type SpeechLang,
} from "@/lib/speech";
import { synthesizeFrenchMp3 } from "@/lib/tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALL = "tous";
const MAX_OVERRIDE = 1500;

function parseLang(value: string | null): SpeechLang {
  const v = (value ?? "").toLowerCase();
  return v === "kr" || v === "rcf" || v === "creole" ? "rcf" : "fr";
}

async function briefingScript(accountId: string | null, lang: SpeechLang, short: boolean): Promise<string> {
  const data = await getTelemetry();
  const list = data.accounts;
  const rcf = lang === "rcf";
  if (list.length === 0) {
    return rcf ? "Mi na pas encore reçu les relevés MT5, attend un ti peu." : "Je n'ai pas encore reçu les relevés MT5, attends un petit peu.";
  }
  if (accountId === ALL) return short ? buildAllAccountsShortUpdate(list, lang) : buildAllAccountsBriefing(list, lang);
  const wanted = accountId?.trim();
  const account =
    (wanted ? list.find((a) => a.meta.id === wanted || a.meta.login === wanted) : undefined) ??
    list.find((a) => a.meta.id === "6736239") ??
    list[0];
  const enriched = withSharedMarkets(account, list);
  return short ? buildShortMarketUpdate(enriched, lang) : buildMarketBriefing(enriched, lang);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const lang = parseLang(url.searchParams.get("lang"));
  const short = url.searchParams.get("mode") === "short";
  const override = url.searchParams.get("text");
  const debug = url.searchParams.get("debug") === "1";

  let text: string;
  try {
    text = override && override.trim() ? override.trim().slice(0, MAX_OVERRIDE) : await briefingScript(url.searchParams.get("account"), lang, short);
  } catch (error) {
    console.warn("[audio-briefing] lecture des relevés impossible :", error instanceof Error ? error.message : error);
    text =
      lang === "rcf"
        ? "Les relevés MT5 lé pas disponibles pou le moment. Mi réessaie dans un ti moment."
        : "Les relevés MT5 ne sont pas disponibles pour le moment. Je réessaie dans un petit moment.";
  }

  if (debug) {
    return Response.json({ text, lang, mode: short ? "short" : "full" }, { headers: { "Cache-Control": "no-store" } });
  }

  try {
    const { audio, engine } = await synthesizeFrenchMp3(text);
    return new Response(new Uint8Array(audio), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": String(audio.length),
        "Cache-Control": "no-store, no-cache, must-revalidate",
        "X-TTS-Engine": engine,
      },
    });
  } catch (error) {
    console.error("[audio-briefing] synthèse vocale impossible :", error instanceof Error ? error.message : error);
    return Response.json({ erreur: "Synthèse vocale indisponible." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
