import { spawn } from "node:child_process";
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
import { RADIO_FLOOR_B64, RADIO_START_B64 } from "@/lib/radio-assets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Flux MP3 uniforme : MPEG-2 Layer III, 24 kHz, mono, 48 kb/s → trames de 144 octets = 24 ms, soit 6 000 octets/s.
const FRAME_BYTES = 144;
const FRAME_SECONDS = 0.024;
const BYTES_PER_SECOND = FRAME_BYTES / FRAME_SECONDS;
const LEAD_SECONDS = 3; // avance maximale du flux sur le temps réel
const GAP_SECONDS = 35;
const PREGEN_BEFORE_END = 12;
const ALL = "tous";

const floorAudio = Buffer.from(RADIO_FLOOR_B64, "base64");
const startAudio = Buffer.from(RADIO_START_B64, "base64");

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

function stripId3(buffer: Buffer): Buffer {
  let b = buffer;
  if (b.length > 10 && b.toString("latin1", 0, 3) === "ID3") {
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    b = b.subarray(10 + size);
  }
  return b;
}

function isFrameHeader(b: Buffer, i: number): boolean {
  return i + 4 <= b.length && b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0;
}

/** Vrai si la trame est au format 24 kHz mono 48 kb/s (MPEG-2). */
function isUniformFrame(b: Buffer, i: number): boolean {
  const version = (b[i + 1] >> 3) & 0x03; // 2 = MPEG-2
  const layer = (b[i + 1] >> 1) & 0x03; // 1 = Layer III
  const bitrateIndex = (b[i + 2] >> 4) & 0x0f; // 6 = 48 kb/s en MPEG-2 L3
  const sampleIndex = (b[i + 2] >> 2) & 0x03; // 1 = 24 kHz en MPEG-2
  const channelMode = (b[i + 3] >> 6) & 0x03; // 3 = mono
  return version === 2 && layer === 1 && bitrateIndex === 6 && sampleIndex === 1 && channelMode === 3;
}

/** Ne garde que des trames complètes au bon format ; renvoie null si le format diffère. */
function normalizeFrames(input: Buffer): Buffer | null {
  let b = stripId3(input);
  let i = 0;
  while (i < b.length && !isFrameHeader(b, i)) i++;
  b = b.subarray(i);
  if (b.length < FRAME_BYTES) return null;
  if (!isUniformFrame(b, 0)) return null;
  const frames = Math.floor(b.length / FRAME_BYTES);
  return b.subarray(0, frames * FRAME_BYTES);
}

/** Convertit un MP3 d'un autre format (secours Google, 64 kb/s) au format uniforme, si ffmpeg est disponible. */
function transcodeWithFfmpeg(input: Buffer): Promise<Buffer | null> {
  return new Promise((resolve) => {
    try {
      const proc = spawn("ffmpeg", [
        "-v", "error", "-i", "pipe:0", "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "48k",
        "-write_xing", "0", "-id3v2_version", "0", "-f", "mp3", "pipe:1",
      ]);
      const out: Buffer[] = [];
      proc.stdout.on("data", (c: Buffer) => out.push(c));
      proc.on("error", () => resolve(null));
      proc.on("close", (code) => resolve(code === 0 ? normalizeFrames(Buffer.concat(out)) : null));
      proc.stdin.on("error", () => undefined);
      proc.stdin.end(input);
    } catch {
      resolve(null);
    }
  });
}

async function generateBriefing(accountId: string | null, lang: SpeechLang, short: boolean): Promise<Buffer | null> {
  try {
    const text = await briefingScript(accountId, lang, short);
    const { audio, engine } = await synthesizeFrenchMp3(text);
    const uniform = normalizeFrames(audio);
    if (uniform) return uniform;
    const converted = await transcodeWithFfmpeg(audio);
    if (!converted) console.warn(`[audio-stream] audio ${engine} au format inattendu, ignoré`);
    return converted;
  } catch (error) {
    console.warn("[audio-stream] génération impossible :", error instanceof Error ? error.message : error);
    return null;
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted || ms <= 0) return resolve();
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      resolve();
    }
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const lang = parseLang(url.searchParams.get("lang"));
  const account = url.searchParams.get("account");
  const firstFull = url.searchParams.get("mode") === "full";
  const signal = request.signal;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const startedAt = Date.now();
      let sentSeconds = 0;
      let floorOffset = 0;

      const enqueue = (chunk: Buffer) => {
        if (closed || signal.aborted) return;
        try {
          controller.enqueue(new Uint8Array(chunk));
        } catch {
          closed = true;
        }
      };

      /** Attend que le flux n'ait pas plus de LEAD_SECONDS d'avance sur la lecture. */
      const pace = async () => {
        const elapsed = (Date.now() - startedAt) / 1000;
        const ahead = sentSeconds - elapsed;
        if (ahead > LEAD_SECONDS) await sleep((ahead - LEAD_SECONDS) * 1000, signal);
      };

      const sendAudio = async (audio: Buffer) => {
        const step = FRAME_BYTES * 20; // ~0,48 s par envoi
        for (let i = 0; i < audio.length && !signal.aborted && !closed; i += step) {
          await pace();
          const piece = audio.subarray(i, Math.min(audio.length, i + step));
          enqueue(piece);
          sentSeconds += piece.length / BYTES_PER_SECOND;
        }
      };

      /** Envoie environ `seconds` de fond sonore doux, en boucle. */
      const sendFloor = async (seconds: number) => {
        let remaining = Math.round(seconds / FRAME_SECONDS) * FRAME_BYTES;
        while (remaining > 0 && !signal.aborted && !closed) {
          const take = Math.min(remaining, floorAudio.length - floorOffset, FRAME_BYTES * 40);
          await pace();
          enqueue(floorAudio.subarray(floorOffset, floorOffset + take));
          sentSeconds += take / BYTES_PER_SECOND;
          floorOffset = (floorOffset + take) % floorAudio.length;
          remaining -= take;
        }
      };

      const run = async () => {
        // 1. Démarrage instantané : petit carillon, puis génération du premier point en parallèle.
        let pending: Promise<Buffer | null> = generateBriefing(account, lang, !firstFull);
        await sendAudio(startAudio);

        let failures = 0;
        while (!signal.aborted && !closed) {
          // 2. Fond sonore tant que le point n'est pas prêt.
          let briefing: Buffer | null = null;
          let done = false;
          pending.then(
            (value) => {
              briefing = value;
              done = true;
            },
            () => {
              done = true;
            },
          );
          while (!done && !signal.aborted && !closed) await sendFloor(0.5);

          // 3. Diffusion du point.
          if (briefing && (briefing as Buffer).length > 0) {
            failures = 0;
            await sendAudio(briefing);
          } else {
            failures++;
          }

          // 4. Pause d'environ 35 s de fond sonore ; le point court suivant est préparé avant la fin.
          const gapStart = sentSeconds;
          let next: Promise<Buffer | null> | null = null;
          const gap = failures > 0 ? 8 : GAP_SECONDS;
          while (sentSeconds - gapStart < gap && !signal.aborted && !closed) {
            if (!next && sentSeconds - gapStart >= Math.max(0, gap - PREGEN_BEFORE_END)) {
              next = generateBriefing(account, lang, true);
            }
            await sendFloor(Math.min(1, gap - (sentSeconds - gapStart)));
          }
          pending = next ?? generateBriefing(account, lang, true);
        }
      };

      const finish = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          /* déjà fermé */
        }
      };
      signal.addEventListener("abort", finish, { once: true });
      run()
        .catch((error) => console.warn("[audio-stream] flux interrompu :", error instanceof Error ? error.message : error))
        .finally(finish);
    },
    cancel() {
      /* le signal d'abandon de la requête arrête la boucle */
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Cache-Control": "no-store, no-cache, must-revalidate",
      "X-Accel-Buffering": "no",
      "Accept-Ranges": "none",
    },
  });
}
