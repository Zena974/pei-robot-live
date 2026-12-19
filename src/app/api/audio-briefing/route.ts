import { getTelemetry } from "@/lib/store";
import {
  buildAllAccountsBriefing,
  buildAllAccountsShortUpdate,
  buildDialogueOnlyScript,
  buildMarketBriefing,
  buildShortMarketUpdate,
  withSharedMarkets,
  type SpeechLang,
} from "@/lib/speech";
import { splitBySpeaker } from "@/lib/alignment";
import { speakersInText, synthesizeFrenchMp3 } from "@/lib/tts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALL = "tous";
const MAX_OVERRIDE = 8000;
type BriefingMode = "full" | "short" | "dialogue";

function parseLang(value: string | null): SpeechLang {
  const v = (value ?? "").toLowerCase();
  return v === "kr" || v === "rcf" || v === "creole" ? "rcf" : "fr";
}

function parseMode(raw: string | null, shortParam: string | null): BriefingMode {
  if (raw === "dialogue") return "dialogue";
  if (raw === "short" || shortParam === "1") return "short";
  return "full";
}

async function briefingScript(accountId: string | null, lang: SpeechLang, mode: BriefingMode): Promise<string> {
  const data = await getTelemetry();
  const list = data.accounts;
  const rcf = lang === "rcf";
  if (list.length === 0) {
    return rcf ? "Mi na pas encore reçu les relevés MT5, attend un ti peu." : "Je n'ai pas encore reçu les relevés MT5, attends un petit peu.";
  }
  if (accountId === ALL && mode !== "dialogue") {
    return mode === "short" ? buildAllAccountsShortUpdate(list, lang) : buildAllAccountsBriefing(list, lang);
  }
  const wanted = accountId?.trim();
  const account =
    (wanted && wanted !== ALL ? list.find((a) => a.meta.id === wanted || a.meta.login === wanted) : undefined) ??
    list.find((a) => a.meta.id === "6736239") ??
    list[0];
  const enriched = withSharedMarkets(account, list);
  if (mode === "dialogue") return buildDialogueOnlyScript(enriched, lang);
  return mode === "short" ? buildShortMarketUpdate(enriched, lang) : buildMarketBriefing(enriched, lang);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const lang = parseLang(url.searchParams.get("lang"));
  const mode = parseMode(url.searchParams.get("mode"), url.searchParams.get("short"));
  const override = url.searchParams.get("text");
  const debug = url.searchParams.get("debug") === "1";

  let text: string;
  try {
    text = override && override.trim() ? override.trim().slice(0, MAX_OVERRIDE) : await briefingScript(url.searchParams.get("account"), lang, mode);
  } catch (error) {
    console.warn("[audio-briefing] lecture des relevés impossible :", error instanceof Error ? error.message : error);
    text =
      lang === "rcf"
        ? "Les relevés MT5 lé pas disponibles pou le moment. Mi réessaie dans un ti moment."
        : "Les relevés MT5 ne sont pas disponibles pour le moment. Je réessaie dans un petit moment.";
  }

  const speakers = speakersInText(text);
  if (debug) {
    const runs = splitBySpeaker(text).map((r) => ({
      speaker: r.speaker,
      chars: r.text.length,
      preview: r.text.slice(0, 120),
    }));
    return Response.json({ text, lang, mode, speakers, totalChars: text.length, runs }, { headers: { "Cache-Control": "no-store" } });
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
        "X-Speakers": speakers,
      },
    });
  } catch (error) {
    console.error("[audio-briefing] synthèse vocale impossible :", error instanceof Error ? error.message : error);
    return Response.json({ erreur: "Synthèse vocale indisponible." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
