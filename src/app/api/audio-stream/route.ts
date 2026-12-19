import { getTelemetry } from "@/lib/store";
import {
  buildAllAccountsBriefing,
  buildAllAccountsShortUpdate,
  buildMarketBriefing,
  buildShortMarketUpdate,
  withSharedMarkets,
  type SpeechLang,
} from "@/lib/speech";
import { splitRadioChunksBySpeaker, synthesizeChunkMp3, type Speaker } from "@/lib/tts";
import { RADIO_FLOOR_B64, RADIO_START_B64 } from "@/lib/radio-assets";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Fond et carillon : MPEG-2 Layer III, 24 kHz, mono, 48 kb/s → trames de 144 octets = 24 ms.
const FRAME_BYTES = 144;
const FRAME_SECONDS = 0.024;
const LEAD_SECONDS = 3; // avance maximale du flux sur le temps réel
const GAP_SECONDS = 35;
const PREGEN_BEFORE_END = 12;
const PREFETCH = 3; // morceaux synthétisés en avance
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
  while (b.length > 10 && b.toString("latin1", 0, 3) === "ID3") {
    const size = ((b[6] & 0x7f) << 21) | ((b[7] & 0x7f) << 14) | ((b[8] & 0x7f) << 7) | (b[9] & 0x7f);
    b = b.subarray(10 + size);
  }
  const tail = b.length - 128;
  if (tail > 0 && b.toString("latin1", tail, tail + 3) === "TAG") b = b.subarray(0, tail);
  return b;
}

const BITRATES: Record<string, number[]> = {
  // [version][layer]
  "3-3": [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  "3-2": [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  "3-1": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2-3": [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  "2-2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  "2-1": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };

interface FrameInfo {
  length: number;
  seconds: number;
}

/** Lit l'en-tête d'une trame MP3 (Layer I/II/III, MPEG-1/2/2.5). */
function readFrame(b: Buffer, i: number): FrameInfo | null {
  if (i + 4 > b.length || b[i] !== 0xff || (b[i + 1] & 0xe0) !== 0xe0) return null;
  const version = (b[i + 1] >> 3) & 0x03; // 3 = MPEG-1, 2 = MPEG-2, 0 = MPEG-2.5
  const layerBits = (b[i + 1] >> 1) & 0x03; // 3 = Layer I, 2 = Layer II, 1 = Layer III
  if (version === 1 || layerBits === 0) return null;
  const brIdx = (b[i + 2] >> 4) & 0x0f;
  const srIdx = (b[i + 2] >> 2) & 0x03;
  const padding = (b[i + 2] >> 1) & 0x01;
  if (brIdx === 0 || brIdx === 15 || srIdx === 3) return null;
  const kbps = BITRATES[String(version === 3 ? 3 : 2) + "-" + String(layerBits)][brIdx];
  const rate = RATES[version][srIdx];
  const bitrate = kbps * 1000;
  if (layerBits === 3) return { length: (Math.floor((12 * bitrate) / rate) + padding) * 4, seconds: 384 / rate };
  if (layerBits === 2) return { length: Math.floor((144 * bitrate) / rate) + padding, seconds: 1152 / rate };
  const samples = version === 3 ? 1152 : 576;
  const coef = version === 3 ? 144 : 72;
  return { length: Math.floor((coef * bitrate) / rate) + padding, seconds: samples / rate };
}

/** Garde uniquement les trames MP3 complètes (tout format) et calcule leur durée totale. */
function cleanMp3(input: Buffer): { audio: Buffer; seconds: number } {
  const b = stripId3(input);
  const parts: Buffer[] = [];
  let seconds = 0;
  let i = 0;
  while (i < b.length) {
    const f = readFrame(b, i);
    if (!f || f.length <= 4) {
      i++;
      continue;
    }
    if (i + f.length > b.length) break;
    parts.push(b.subarray(i, i + f.length));
    seconds += f.seconds;
    i += f.length;
  }
  return { audio: Buffer.concat(parts), seconds };
}

interface Segment {
  audio: Buffer;
  seconds: number;
}

interface ChunkJob {
  text: string;
  speaker: Speaker;
  promise: Promise<Segment | null>;
}

interface BriefingJob {
  chunks: ChunkJob[];
  ready: Promise<void>;
  failed: boolean;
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

      const pace = async () => {
        const elapsed = (Date.now() - startedAt) / 1000;
        const ahead = sentSeconds - elapsed;
        if (ahead > LEAD_SECONDS) await sleep((ahead - LEAD_SECONDS) * 1000, signal);
      };

      /** Envoie un segment MP3 en petites tranches calées sur le temps réel. */
      const sendSegment = async (seg: Segment) => {
        const audio = seg.audio;
        if (audio.length === 0) return;
        const bytesPerSecond = seg.seconds > 0 ? audio.length / seg.seconds : 6000;
        const step = Math.max(FRAME_BYTES * 10, Math.round(bytesPerSecond * 0.48));
        for (let i = 0; i < audio.length && !signal.aborted && !closed; i += step) {
          await pace();
          const piece = audio.subarray(i, Math.min(audio.length, i + step));
          enqueue(piece);
          sentSeconds += piece.length / bytesPerSecond;
        }
      };

      const sendFloor = async (seconds: number) => {
        let remaining = Math.round(seconds / FRAME_SECONDS) * FRAME_BYTES;
        while (remaining > 0 && !signal.aborted && !closed) {
          const take = Math.min(remaining, floorAudio.length - floorOffset, FRAME_BYTES * 40);
          await pace();
          enqueue(floorAudio.subarray(floorOffset, floorOffset + take));
          sentSeconds += take / (FRAME_BYTES / FRAME_SECONDS);
          floorOffset = (floorOffset + take) % floorAudio.length;
          remaining -= take;
        }
      };

      /** Prépare le texte puis lance la synthèse du premier morceau tout de suite, les suivants en avance limitée. */
      const prepareBriefing = (short: boolean): BriefingJob => {
        const job: BriefingJob = { chunks: [], ready: Promise.resolve(), failed: false };
        job.ready = (async () => {
          try {
            const text = await briefingScript(account, lang, short);
            const parts = splitRadioChunksBySpeaker(text);
            let chain: Promise<unknown> = Promise.resolve();
            parts.forEach(({ text: part, speaker }, index) => {
              // Le morceau i ne démarre qu'une fois le morceau i-PREFETCH terminé : on garde l'ordre et on limite la charge.
              const gate = index >= PREFETCH ? job.chunks[index - PREFETCH].promise : chain;
              const promise = gate
                .catch(() => undefined)
                .then(() => synthesizeChunkMp3(part, speaker))
                .then((res) => {
                  const cleaned = cleanMp3(res.audio);
                  if (cleaned.audio.length === 0) throw new Error("aucune trame MP3");
                  return { audio: cleaned.audio, seconds: cleaned.seconds };
                })
                .catch((error) => {
                  console.warn("[audio-stream] morceau " + index + " perdu :", error instanceof Error ? error.message : error);
                  return null;
                });
              job.chunks.push({ text: part, speaker, promise });
            });
            chain = Promise.resolve();
            if (parts.length === 0) job.failed = true;
          } catch (error) {
            job.failed = true;
            console.warn("[audio-stream] texte du point impossible :", error instanceof Error ? error.message : error);
          }
        })();
        return job;
      };

      const run = async () => {
        // 1. Carillon immédiat, pendant que le premier morceau du point se prépare.
        let job = prepareBriefing(!firstFull);
        const start = cleanMp3(startAudio);
        await sendSegment(start);

        let failures = 0;
        while (!signal.aborted && !closed) {
          await job.ready;
          // 2. Morceaux diffusés dans l'ordre dès qu'ils sont prêts ; fond quasi silencieux en attendant.
          let spoken = 0;
          for (let i = 0; i < job.chunks.length && !signal.aborted && !closed; i++) {
            let seg: Segment | null = null;
            let done = false;
            job.chunks[i].promise.then((value) => {
              seg = value;
              done = true;
            });
            while (!done && !signal.aborted && !closed) await sendFloor(0.25);
            if (seg && (seg as Segment).audio.length > 0) {
              spoken++;
              await sendSegment(seg as Segment);
            }
          }
          if (spoken > 0) failures = 0;
          else failures++;

          // 3. Pause d'environ 35 s de fond ; le point court suivant est préparé avant la fin.
          const gapStart = sentSeconds;
          let next: BriefingJob | null = null;
          const gap = failures > 0 ? 8 : GAP_SECONDS;
          while (sentSeconds - gapStart < gap && !signal.aborted && !closed) {
            if (!next && sentSeconds - gapStart >= Math.max(0, gap - PREGEN_BEFORE_END)) next = prepareBriefing(true);
            await sendFloor(Math.min(1, gap - (sentSeconds - gapStart)));
          }
          job = next ?? prepareBriefing(true);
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
