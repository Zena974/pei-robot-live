import { MsEdgeTTS, OUTPUT_FORMAT } from "msedge-tts";
import { splitBySpeaker, stripSpeakerMarks } from "./alignment";

export type TtsEngine = "edge-tts" | "google-tts";

export interface TtsResult {
  audio: Buffer;
  engine: TtsEngine;
}

const EDGE_VOICE = "fr-FR-HenriNeural";
/** Radio v9 : voix du 2e robot (Vérificateur Alignement), différente de celle du 1er robot. */
const EDGE_VOICE_ROBOT2 = "fr-FR-DeniseNeural";
export type Speaker = 1 | 2;
function voiceFor(speaker: Speaker): string {
  return speaker === 2 ? EDGE_VOICE_ROBOT2 : EDGE_VOICE;
}
const EDGE_TIMEOUT_MS = 40000;
const GOOGLE_CHUNK = 180;
const MAX_TEXT = 8000;

export function speakersInText(text: string): string {
  const runs = splitBySpeaker(text);
  const seen: string[] = [];
  for (const r of runs) {
    const tag = r.speaker === 2 ? "r2" : "r1";
    if (!seen.includes(tag)) seen.push(tag);
  }
  return seen.length > 0 ? seen.join(",") : "r1";
}

function cleanText(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} : délai dépassé`)), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function edgeOnce(text: string, speaker: Speaker = 1): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  try {
    await withTimeout(tts.setMetadata(voiceFor(speaker), OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3), EDGE_TIMEOUT_MS, "edge-tts");
    const { audioStream } = tts.toStream(escapeXml(text));
    const audio = await withTimeout(
      new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        audioStream.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
        audioStream.on("end", () => resolve(Buffer.concat(chunks)));
        audioStream.on("error", (error: Error) => reject(error));
      }),
      EDGE_TIMEOUT_MS,
      "edge-tts",
    );
    if (audio.length < 500) throw new Error("edge-tts : audio vide");
    return audio;
  } finally {
    try {
      tts.close();
    } catch {
      /* connexion déjà fermée */
    }
  }
}

/** Voix neuronale Microsoft Edge (fr-FR-HenriNeural), sans clé API.
 *  Les longs points sont découpés en morceaux synthétisés en parallèle (plus rapide), puis concaténés. */
async function edgeTts(text: string): Promise<Buffer> {
  const runs = splitBySpeaker(text);
  if (runs.some((r) => r.speaker === 2)) {
    const jobs: { text: string; speaker: Speaker }[] = [];
    for (const run of runs) for (const c of splitForGoogle(run.text, 450)) jobs.push({ text: c, speaker: run.speaker });
    const parts: Buffer[] = [];
    for (let i = 0; i < jobs.length; i += 4) {
      const batch = await Promise.all(jobs.slice(i, i + 4).map((j) => edgeOnce(j.text, j.speaker)));
      parts.push(...batch);
    }
    return Buffer.concat(parts.map(stripId3));
  }
  const chunks = splitForGoogle(stripSpeakerMarks(text), 450);
  if (chunks.length <= 1) return edgeOnce(text);
  const parts: Buffer[] = [];
  for (let i = 0; i < chunks.length; i += 4) {
    const batch = await Promise.all(chunks.slice(i, i + 4).map((chunk) => edgeOnce(chunk)));
    parts.push(...batch);
  }
  return Buffer.concat(parts.map(stripId3));
}

/** Découpe le texte en morceaux de 180 caractères maximum, de préférence en fin de phrase. */
export function splitForGoogle(text: string, max = GOOGLE_CHUNK): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  const push = () => {
    if (current.trim()) chunks.push(current.trim());
    current = "";
  };
  for (const sentence of sentences) {
    let piece = sentence.trim();
    while (piece.length > max) {
      // Phrase trop longue : couper sur une virgule ou un espace.
      let cut = piece.lastIndexOf(", ", max);
      if (cut < max / 3) cut = piece.lastIndexOf(" ", max);
      if (cut <= 0) cut = max;
      push();
      chunks.push(piece.slice(0, cut + 1).trim());
      piece = piece.slice(cut + 1).trim();
    }
    if (!piece) continue;
    if ((current + " " + piece).trim().length > max) push();
    current = (current + " " + piece).trim();
  }
  push();
  return chunks;
}

async function googleChunk(chunk: string): Promise<Buffer> {
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=fr&client=tw-ob&q=${encodeURIComponent(chunk)}`;
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36" },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`google-tts : HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length < 200) throw new Error("google-tts : audio vide");
  return buffer;
}

async function googleTts(text: string): Promise<Buffer> {
  const chunks = splitForGoogle(text);
  const parts: Buffer[] = [];
  // Deux requêtes en parallèle au maximum, dans l'ordre.
  for (let i = 0; i < chunks.length; i += 2) {
    const batch = await Promise.all(chunks.slice(i, i + 2).map((c) => googleChunk(c)));
    parts.push(...batch);
  }
  return Buffer.concat(parts.map(stripId3));
}

/** Retire un éventuel tag ID3v2 en tête pour concaténer proprement les MP3. */
function stripId3(buffer: Buffer): Buffer {
  if (buffer.length > 10 && buffer.toString("latin1", 0, 3) === "ID3") {
    const size = ((buffer[6] & 0x7f) << 21) | ((buffer[7] & 0x7f) << 14) | ((buffer[8] & 0x7f) << 7) | (buffer[9] & 0x7f);
    return buffer.subarray(10 + size);
  }
  return buffer;
}

/** Synthèse MP3 en français : Edge neural d'abord, Google Translate TTS en secours. */
export async function synthesizeFrenchMp3(rawText: string): Promise<TtsResult> {
  const marked = rawText.replace(/\s+/g, " ").trim();
  const text = cleanText(stripSpeakerMarks(rawText)) || "Je n'ai pas encore de commentaire.";
  if (marked.includes("\u27E6R2\u27E7")) {
    try {
      return { audio: await edgeTts(marked), engine: "edge-tts" };
    } catch (error) {
      console.warn("[tts] edge-tts indisponible (duo), bascule Google :", error instanceof Error ? error.message : error);
    }
    return { audio: await googleTts(text), engine: "google-tts" };
  }
  try {
    return { audio: await edgeTts(text), engine: "edge-tts" };
  } catch (error) {
    console.warn("[tts] edge-tts indisponible, bascule Google :", error instanceof Error ? error.message : error);
  }
  return { audio: await googleTts(text), engine: "google-tts" };
}

// ---------------------------------------------------------------------------
// Radio : synthèse morceau par morceau, pour que la voix démarre vite.
// edge-tts (2 essais) puis Google TTS en secours, sans ffmpeg (absent sur Render).
// ---------------------------------------------------------------------------

const EDGE_CHUNK_TIMEOUT_MS = 15000;

async function edgeChunk(text: string, speaker: Speaker = 1): Promise<Buffer> {
  const tts = new MsEdgeTTS();
  try {
    await withTimeout(tts.setMetadata(voiceFor(speaker), OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3), EDGE_CHUNK_TIMEOUT_MS, "edge-tts");
    const { audioStream } = tts.toStream(escapeXml(text));
    const audio = await withTimeout(
      new Promise<Buffer>((resolve, reject) => {
        const chunks: Buffer[] = [];
        audioStream.on("data", (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
        audioStream.on("end", () => resolve(Buffer.concat(chunks)));
        audioStream.on("error", (error: Error) => reject(error));
      }),
      EDGE_CHUNK_TIMEOUT_MS,
      "edge-tts",
    );
    if (audio.length < 300) throw new Error("edge-tts : audio vide");
    return stripId3(audio);
  } finally {
    try {
      tts.close();
    } catch {
      /* connexion déjà fermée */
    }
  }
}

/** Synthétise un morceau : edge-tts, nouvel essai si échec, puis Google (MP3 24 kHz mono 64 kb/s, tags ID3 retirés). */
export async function synthesizeChunkMp3(rawText: string, speaker: Speaker = 1): Promise<TtsResult> {
  const text = cleanText(stripSpeakerMarks(rawText));
  if (!text) throw new Error("morceau vide");
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return { audio: await edgeChunk(text, speaker), engine: "edge-tts" };
    } catch (error) {
      console.warn("[tts] edge-tts essai " + attempt + " échoué :", error instanceof Error ? error.message : error);
    }
  }
  const parts = splitForGoogle(text);
  const out: Buffer[] = [];
  for (const part of parts) out.push(stripId3(await googleChunk(part)));
  return { audio: Buffer.concat(out), engine: "google-tts" };
}

/** Découpe un point en morceaux : premier court (~150 caractères) pour démarrer vite, suivants ~220-300. */
export function splitRadioChunks(rawText: string, firstMax = 150, restMax = 280): string[] {
  const text = cleanText(rawText);
  const sentences = (text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text]).map((s) => s.trim()).filter(Boolean);
  const pieces: string[] = [];
  for (const sentence of sentences) {
    let piece = sentence;
    while (piece.length > restMax) {
      let cut = piece.lastIndexOf(", ", restMax);
      if (cut < restMax / 3) cut = piece.lastIndexOf(" ", restMax);
      if (cut <= 0) cut = restMax;
      pieces.push(piece.slice(0, cut + 1).trim());
      piece = piece.slice(cut + 1).trim();
    }
    if (piece) pieces.push(piece);
  }
  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    const limit = chunks.length === 0 ? firstMax : restMax;
    if (current && (current + " " + piece).length > limit) {
      chunks.push(current);
      current = piece;
    } else {
      current = current ? current + " " + piece : piece;
    }
  }
  if (current) chunks.push(current);
  // Premier morceau encore trop long (une seule longue phrase) : couper vers 150 caractères.
  if (chunks.length > 0 && chunks[0].length > firstMax + 40) {
    const head = chunks[0];
    let cut = head.lastIndexOf(", ", firstMax);
    if (cut < firstMax / 3) cut = head.lastIndexOf(" ", firstMax);
    if (cut > 0) chunks.splice(0, 1, head.slice(0, cut + 1).trim(), head.slice(cut + 1).trim());
  }
  return chunks;
}

export interface RadioChunk {
  text: string;
  speaker: Speaker;
}

/** Comme splitRadioChunks, mais sans jamais mélanger les répliques du 1er et du 2e robot dans un même morceau. */
export function splitRadioChunksBySpeaker(rawText: string): RadioChunk[] {
  const runs = splitBySpeaker(rawText);
  if (runs.length <= 1 && (runs[0]?.speaker ?? 1) === 1) {
    return splitRadioChunks(stripSpeakerMarks(rawText)).map((text) => ({ text, speaker: 1 as Speaker }));
  }
  const out: RadioChunk[] = [];
  for (const run of runs) {
    const first = out.length === 0;
    for (const text of splitRadioChunks(run.text, first ? 150 : 240, 280)) out.push({ text, speaker: run.speaker });
  }
  return out;
}
