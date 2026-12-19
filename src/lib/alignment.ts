import { MARKETS, type MarketState, type MarketSymbol, type TradeRecord } from "./types";
import { spokenMarket } from "./strategy";

/**
 * Radio v13 · Duo MACD Pur — 2e robot « Vérificateur MACD (12, 26, 9) ».
 * Stratégie réelle du robot : MACD pur, sans ADX ni DI.
 * BOOM (vente) : pic MACD vers le haut au-dessus du seuil (BOOM_100 101,5 ; BOOM_200 146,1), puis croisement baissier MACD/Signal.
 * CRASH (achat) : creux MACD vers le bas sous le seuil (CRASH_100 -100,4 ; CRASH_200 -120,0), puis croisement haussier MACD/Signal.
 * 3 vérifications : 1) sens de la vague MACD, 2) pic / creux atteint, 3) croisement MACD / Signal.
 */

export type SpeechLangLite = "fr" | "rcf";

/** Marqueurs de locuteur (invisibles à l'écran, retirés avant toute lecture). */
export const R2_MARK = "\u27E6R2\u27E7";
export const R1_MARK = "\u27E6R1\u27E7";

export function stripSpeakerMarks(text: string): string {
  return text.replace(/\u27E6R[12]\u27E7\s*/g, "");
}

export interface SpeakerRun {
  speaker: 1 | 2;
  text: string;
}

/** Découpe un texte en passages consécutifs d'un même robot. */
export function splitBySpeaker(text: string): SpeakerRun[] {
  const parts = text.split(/(\u27E6R[12]\u27E7)/);
  const runs: SpeakerRun[] = [];
  let speaker: 1 | 2 = 1;
  for (const part of parts) {
    if (part === R2_MARK) {
      speaker = 2;
      continue;
    }
    if (part === R1_MARK) {
      speaker = 1;
      continue;
    }
    const t = part.trim();
    if (!t) continue;
    const last = runs[runs.length - 1];
    if (last && last.speaker === speaker) last.text += " " + t;
    else runs.push({ speaker, text: t });
  }
  return runs;
}

export interface MarketAlignment {
  symbol: MarketSymbol;
  side: "VENTE" | "ACHAT";
  known: boolean;
  threshold: number;
  /** Extrême de la vague MACD concernée (pic vers le haut sur BOOM, creux vers le bas sur CRASH), en valeur absolue. */
  waveExtreme?: number;
  macd?: number;
  signal?: number;
  macdHist?: number;
  waveOk: boolean;
  extremeOk: boolean;
  crossOk: boolean;
  aligned: boolean;
  passed: number;
  missing: string[];
  /** Libellés des 3 vérifications (affichage). */
  checks: { label: string; ok: boolean }[];
  positions: number;
}

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function expectedSide(symbol: string): "VENTE" | "ACHAT" {
  return symbol.startsWith("CRASH") ? "ACHAT" : "VENTE";
}

/** Seuils de pic / creux MACD du robot (MACD pur). */
export const MACD_THRESHOLDS: Record<string, number> = {
  BOOM_100: 101.5,
  BOOM_200: 146.1,
  CRASH_100: 100.4,
  CRASH_200: 120.0,
};

export function macdThreshold(symbol: string): number {
  return MACD_THRESHOLDS[symbol] ?? 100;
}

type Pt = { macd: number; signal: number };

function seriesOf(market: MarketState): Pt[] {
  const out: Pt[] = [];
  for (const p of market.indicatorSeries ?? []) {
    if (Array.isArray(p) && p.length >= 3 && isNum(p[1]) && isNum(p[2])) out.push({ macd: p[1], signal: p[2] });
  }
  if (out.length === 0 && isNum(market.macd) && isNum(market.macdSignal)) out.push({ macd: market.macd, signal: market.macdSignal });
  return out;
}

export function marketAlignment(market: MarketState): MarketAlignment {
  const side = expectedSide(market.symbol);
  const sell = side === "VENTE";
  const threshold = macdThreshold(market.symbol);
  const s = seriesOf(market);
  const waveLabel = sell ? "Vague MACD vers le haut" : "Vague MACD vers le bas";
  const extremeLabel = sell ? `Pic ≥ ${fmt1(threshold)}` : `Creux ≤ -${fmt1(threshold)}`;
  const crossLabel = sell ? "Croisement baissier MACD/Signal" : "Croisement haussier MACD/Signal";
  if (s.length < 2) {
    return {
      symbol: market.symbol, side, known: false, threshold, waveOk: false, extremeOk: false, crossOk: false, aligned: false, passed: 0,
      missing: ["données MACD pas encore reçues"],
      checks: [{ label: waveLabel, ok: false }, { label: extremeLabel, ok: false }, { label: crossLabel, ok: false }],
      positions: market.positions ?? 0,
    };
  }
  const n = s.length;
  const last = s[n - 1];
  const prev = s[n - 2];
  // Croisement sur la dernière bougie M1.
  const crossNow = sell ? prev.macd >= prev.signal && last.macd < last.signal : prev.macd <= prev.signal && last.macd > last.signal;
  // Croisement dans le bon sens encore récent (3 dernières bougies) et toujours valable.
  let crossRecent = false;
  for (let i = Math.max(1, n - 3); i < n; i++) {
    const c = sell ? s[i - 1].macd >= s[i - 1].signal && s[i].macd < s[i].signal : s[i - 1].macd <= s[i - 1].signal && s[i].macd > s[i].signal;
    if (c) crossRecent = true;
  }
  const stillOnSide = sell ? last.macd < last.signal : last.macd > last.signal;
  const crossOk = crossNow || (crossRecent && stillOnSide);

  // Vague concernée : depuis le dernier croisement dans le sens de la préparation
  // (BOOM : dernier croisement haussier ; CRASH : dernier croisement baissier), avant le croisement d'entrée s'il vient d'avoir lieu.
  let end = n - 1;
  if (crossNow) end = n - 2;
  let start = 0;
  for (let i = end; i >= 1; i--) {
    const prep = sell ? s[i - 1].macd <= s[i - 1].signal && s[i].macd > s[i].signal : s[i - 1].macd >= s[i - 1].signal && s[i].macd < s[i].signal;
    if (prep) {
      start = i;
      break;
    }
  }
  let extreme = sell ? -Infinity : Infinity;
  for (let i = start; i <= end; i++) extreme = sell ? Math.max(extreme, s[i].macd) : Math.min(extreme, s[i].macd);
  const waveOk = sell ? extreme > 0 : extreme < 0;
  const extremeOk = sell ? extreme >= threshold : extreme <= -threshold;
  const missing: string[] = [];
  if (!waveOk) missing.push(sell ? "pas de vague MACD vers le haut" : "pas de vague MACD vers le bas");
  else if (!extremeOk) missing.push(sell ? `pic MACD ${fmt1(extreme)} sous le seuil ${fmt1(threshold)}` : `creux MACD ${fmt1(extreme)} pas sous -${fmt1(threshold)}`);
  if (!crossOk) missing.push(sell ? "pas encore de croisement baissier MACD/Signal" : "pas encore de croisement haussier MACD/Signal");
  const passed = (waveOk ? 1 : 0) + (extremeOk ? 1 : 0) + (crossOk ? 1 : 0);
  return {
    symbol: market.symbol,
    side,
    known: true,
    threshold,
    waveExtreme: extreme,
    macd: last.macd,
    signal: last.signal,
    macdHist: last.macd - last.signal,
    waveOk,
    extremeOk,
    crossOk,
    aligned: waveOk && extremeOk && crossOk,
    passed,
    missing,
    checks: [
      { label: waveLabel, ok: waveOk },
      { label: extremeLabel, ok: extremeOk },
      { label: crossLabel, ok: crossOk },
    ],
    positions: market.positions ?? 0,
  };
}

export interface AlignmentReport {
  rows: MarketAlignment[];
  aligned: MarketAlignment[];
  closest: MarketAlignment | null;
  anyKnown: boolean;
}

export function alignmentReport(markets: MarketState[]): AlignmentReport {
  const bySymbol = new Map(markets.map((m) => [m.symbol, m]));
  const rows: MarketAlignment[] = [];
  for (const symbol of MARKETS) {
    const m = bySymbol.get(symbol);
    if (m) rows.push(marketAlignment(m));
  }
  const aligned = rows.filter((r) => r.aligned);
  const waiting = rows.filter((r) => !r.aligned && r.known);
  const progress = (r: MarketAlignment) => {
    if (!isNum(r.waveExtreme) || r.threshold <= 0) return 0;
    const v = r.side === "VENTE" ? (r.waveExtreme as number) : -(r.waveExtreme as number);
    return v / r.threshold;
  };
  const closest =
    waiting.length === 0 ? null : [...waiting].sort((a, b) => b.passed - a.passed || progress(b) - progress(a))[0];
  return { rows, aligned, closest, anyKnown: rows.some((r) => r.known) };
}

export function fmt1(v: number | undefined): string {
  if (!isNum(v)) return "—";
  return new Intl.NumberFormat("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(v).replace(/[\u202f\u00a0]/g, " ");
}

function sideWord(side: "VENTE" | "ACHAT", prep = false): string {
  if (side === "VENTE") return prep ? "à la vente" : "vente";
  return prep ? "à l'achat" : "achat";
}

function extremeWord(r: MarketAlignment): string {
  return r.side === "VENTE" ? "pic" : "creux";
}

/** Chiffres réels MACD d'un marché (affichage). */
export function figuresText(r: MarketAlignment): string {
  if (!r.known) return `${r.symbol} : données MACD pas encore reçues`;
  return `${r.symbol} : ${extremeWord(r)} MACD ${fmt1(r.waveExtreme)} (seuil ${r.side === "VENTE" ? "" : "-"}${fmt1(r.threshold)}), MACD ${fmt1(r.macd)} / Signal ${fmt1(r.signal)}`;
}

/** Retire toute mention ADX / +DI / -DI d'un texte venant des journaux (affichage et voix). */
export function stripAdxMentions(text: string): string {
  if (!/ADX|\bDI\b/i.test(text)) return text;
  const DEC = "\u0001";
  const guarded = text.replace(/(\d),(\d)/g, "$1" + DEC + "$2");
  const out = guarded
    .split(/(?<=\.)\s+/)
    .map((sentence) => {
      if (!/ADX|\bDI\b/i.test(sentence)) return sentence;
      const kept = sentence.split(/,\s*/).filter((part) => !/ADX|\bDI\b/i.test(part));
      let res = kept.join(", ").replace(/:\s*,\s*/, " : ").replace(/:\s*et\s+/i, ": ").replace(/^et\s+/i, "").trim();
      if (!/[a-zàâéèêîôûç]/i.test(res) || /^(pourquoi|comment)\s*:?\s*\.?$/i.test(res)) return "";
      if (!/[.!?]$/.test(res) && /[.!?]$/.test(sentence.trim())) res += ".";
      if (/^[a-zàâéèêîôûç]/.test(res)) res = res.charAt(0).toUpperCase() + res.slice(1);
      return res;
    })
    .filter(Boolean)
    .join(" ");
  return out.split(DEC).join(",").replace(/\s{2,}/g, " ").trim();
}

export interface VerifierVerdict {
  pill: string;
  tone: "ok" | "wait" | "none";
  message: string;
  details: string[];
}

/** Message à l'écran du 2e robot vers le 1er robot. */
export function verifierVerdict(report: AlignmentReport): VerifierVerdict {
  if (report.rows.length === 0 || !report.anyKnown) {
    return { pill: "En attente des données ⏳", tone: "none", message: "Je n'ai pas encore reçu le MACD (12, 26, 9) des marchés.", details: [] };
  }
  if (report.aligned.length > 0) {
    return {
      pill: "Feu vert au 1er robot ✅",
      tone: "ok",
      message:
        "Confirmé au 1er robot : " +
        report.aligned.map((r) => `${r.symbol} prêt ${sideWord(r.side, true)} (MACD)`).join(", ") +
        ".",
      details: report.aligned.map(figuresText),
    };
  }
  const c = report.closest;
  return {
    pill: "Pas encore de signal MACD ⏳",
    tone: "wait",
    message: c
      ? `Pas de feu vert pour l'instant. Le plus proche : ${c.symbol} (${c.passed}/3 vérifications MACD), il manque : ${c.missing.join(", ")}.`
      : "Pas de feu vert pour l'instant.",
    details: c ? [figuresText(c)] : [],
  };
}

export interface DialogueTurn {
  who: 1 | 2;
  text: string;
}

/** Dialogue affiché : Robot 1 présente et demande -> Robot 2 répond avec les vrais chiffres MACD -> Robot 1 confirme. */
export function buildDialogueTurns(markets: MarketState[], trades: TradeRecord[]): DialogueTurn[] {
  const report = alignmentReport(markets);
  const open = trades.filter((t) => t.status === "Ouvert").sort((a, b) => b.time.localeCompare(a.time));
  let intro: string;
  if (open.length > 0) {
    const t = open[0];
    intro = `J'ai une position ouverte : ${t.side === "VENTE" ? "vente" : "achat"} ${t.market} à ${fmtPrice(t.entry)}. Deuxième robot, est-ce que le MACD donne un signal ?`;
  } else {
    const pos = markets.filter((m) => m.positions > 0).map((m) => m.symbol);
    intro =
      pos.length > 0
        ? `Position ouverte sur ${pos.join(", ")}. Deuxième robot, est-ce que le MACD donne un signal ?`
        : "Pas de position ouverte de mon côté. Deuxième robot, est-ce que le MACD (12, 26, 9) donne un signal sur les 4 marchés ?";
  }
  if (!report.anyKnown) {
    return [
      { who: 1, text: intro },
      { who: 2, text: "Je n'ai pas encore reçu le MACD (12, 26, 9) des marchés, je ne peux pas confirmer." },
    ];
  }
  const lines: string[] = report.rows.map((r) =>
    r.known
      ? `${r.aligned ? "✅" : "⏳"} ${figuresText(r)} · ${r.checks.map((c) => `${c.ok ? "✔" : "✘"} ${c.label}`).join(" · ")}${r.aligned ? "" : " — manque : " + r.missing.join(", ")}`
      : `⏳ ${r.symbol} : données MACD pas encore reçues`,
  );
  const v = verifierVerdict(report);
  const reply = `${v.pill}. ${v.message}`;
  const closing =
    report.aligned.length > 0
      ? `Bien reçu, merci. Je note le signal MACD sur ${report.aligned.map((r) => r.symbol).join(", ")}.`
      : "Bien reçu, on attend le pic ou le creux MACD puis le croisement.";
  return [
    { who: 1, text: intro },
    { who: 2, text: reply },
    { who: 2, text: lines.join("\n") },
    { who: 1, text: closing },
  ];
}

function fmtPrice(v: number): string {
  return new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 2 }).format(v).replace(/[\u202f\u00a0]/g, " ");
}

function spokenName(symbol: string): string {
  return spokenMarket(symbol);
}

function spokenFigures(r: MarketAlignment, rcf: boolean): string {
  const sell = r.side === "VENTE";
  const ext = sell ? "pic MACD" : "creux MACD";
  const seuil = sell ? `seuil ${fmt1(r.threshold)}` : `seuil moins ${fmt1(r.threshold)}`;
  return `${ext} ${fmt1(r.waveExtreme)}, ${seuil}, MACD ${fmt1(r.macd)}, signal ${fmt1(r.signal)}`;
}

function spokenMissing(r: MarketAlignment): string {
  return r.missing.join(", ");
}

/**
 * Dialogue vocal des 2 robots (MACD pur), placé juste après le bilan.
 * Robot 1 présente et demande, Robot 2 (marqué R2_MARK, voix différente) répond, Robot 1 confirme.
 */
export function robotDialogueSpeech(markets: MarketState[], trades: TradeRecord[], lang: SpeechLangLite, short: boolean): string[] {
  const rcf = lang === "rcf";
  const report = alignmentReport(markets);
  const open = trades.filter((t) => t.status === "Ouvert").sort((a, b) => b.time.localeCompare(a.time));
  const pos = markets.filter((m) => m.positions > 0).map((m) => spokenName(m.symbol));
  let ask: string;
  if (open.length > 0) {
    const t = open[0];
    const side = t.side === "VENTE" ? (rcf ? "in vant" : "une vente") : rcf ? "in achat" : "un achat";
    ask = rcf
      ? `Premier robot : nou na ${side} ouverte su ${spokenName(t.market)}. Deuxième robot, le MACD i donne un signal ?`
      : `Premier robot : nous avons ${side} ouverte sur ${spokenName(t.market)}. Deuxième robot, est-ce que le MACD donne un signal ?`;
  } else if (pos.length > 0) {
    ask = rcf
      ? `Premier robot : position ouverte su ${pos.join(", ")}. Deuxième robot, le MACD i donne un signal ?`
      : `Premier robot : position ouverte sur ${pos.join(", ")}. Deuxième robot, est-ce que le MACD donne un signal ?`;
  } else {
    ask = rcf
      ? "Premier robot : pas de position ouverte. Deuxième robot, le MACD i donne un signal su les 4 marchés ?"
      : "Premier robot : pas de position ouverte. Deuxième robot, est-ce que le MACD donne un signal sur les 4 marchés ?";
  }
  const out: string[] = [ask];
  if (!report.anyKnown) {
    out.push(R2_MARK + (rcf ? "Deuxième robot vérificateur : mi la pas encore reçu le MACD, mi pé pas confirmer." : "Deuxième robot vérificateur : je n'ai pas encore reçu le MACD, je ne peux pas confirmer."));
    return out;
  }
  if (report.aligned.length > 0) {
    const list = short ? report.aligned.slice(0, 2) : report.aligned;
    out.push(R2_MARK + "Deuxième robot vérificateur : feu vert au premier robot.");
    for (const r of list) {
      const dir = r.side === "VENTE" ? (rcf ? "pou la vant" : "pour la vente") : rcf ? "pou l'achat" : "pour l'achat";
      const cross = r.side === "VENTE" ? "croisement baissier MACD signal" : "croisement haussier MACD signal";
      out.push(R2_MARK + `${spokenName(r.symbol)} ${rcf ? "lé" : "est"} prêt ${dir} : ${spokenFigures(r, rcf)}, ${cross}.`);
    }
    out.push(R1_MARK + (rcf ? `Premier robot : bien reçu, mi note le signal MACD su ${report.aligned.map((r) => spokenName(r.symbol)).join(", ")}.` : `Premier robot : bien reçu, je note le signal MACD sur ${report.aligned.map((r) => spokenName(r.symbol)).join(", ")}.`));
  } else {
    const c = report.closest;
    out.push(R2_MARK + (rcf ? "Deuxième robot vérificateur : pas encore de signal MACD, nou attend." : "Deuxième robot vérificateur : pas encore de signal MACD, on attend."));
    if (c) {
      out.push(R2_MARK + `${rcf ? "Le pli proche lé" : "Le plus proche est"} ${spokenName(c.symbol)} : ${spokenFigures(c, rcf)}.`);
      const miss = spokenMissing(c);
      if (miss) out.push(R2_MARK + `${rcf ? "I manque" : "Il manque"} : ${miss}.`);
    }
    out.push(R1_MARK + (rcf ? "Premier robot : bien reçu, nou attend le pic ou le creux MACD et le croisement." : "Premier robot : bien reçu, on attend le pic ou le creux MACD puis le croisement."));
  }
  return out;
}
