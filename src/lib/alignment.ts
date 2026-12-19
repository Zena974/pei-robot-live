import { MARKETS, type MarketState, type MarketSymbol, type TradeRecord } from "./types";
import { spokenMarket } from "./strategy";

/**
 * Radio v9 · Duo Robots — 2e robot « Vérificateur Alignement ».
 * Verdict calculé uniquement depuis la télémétrie réelle (MACD(12,26,9) et ADX(14) M1 publiés par le pont MT5).
 * Règles : sens attendu VENTE sur BOOM, ACHAT sur CRASH ; ADX(14) >= 25 ;
 * -DI > +DI pour une vente BOOM, +DI > -DI pour un achat CRASH ;
 * MACD : histogramme < 0 pour la vente, >= 0 pour l'achat (même lecture que la page et la radio).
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
  adx?: number;
  plusDi?: number;
  minusDi?: number;
  macdHist?: number;
  adxOk: boolean;
  diOk: boolean;
  macdOk: boolean;
  aligned: boolean;
  passed: number;
  missing: string[];
  positions: number;
}

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function expectedSide(symbol: string): "VENTE" | "ACHAT" {
  return symbol.startsWith("CRASH") ? "ACHAT" : "VENTE";
}

export function marketAlignment(market: MarketState): MarketAlignment {
  const side = expectedSide(market.symbol);
  const sell = side === "VENTE";
  const { adx, plusDi, minusDi, macdHist } = market;
  const known = isNum(adx) && isNum(plusDi) && isNum(minusDi) && isNum(macdHist);
  const missing: string[] = [];
  if (!known) {
    return { symbol: market.symbol, side, known: false, adxOk: false, diOk: false, macdOk: false, aligned: false, passed: 0, missing: ["données MACD/ADX pas encore reçues"], positions: market.positions ?? 0 };
  }
  const adxOk = (adx as number) >= 25;
  const diOk = sell ? (minusDi as number) > (plusDi as number) : (plusDi as number) > (minusDi as number);
  const macdOk = sell ? (macdHist as number) < 0 : (macdHist as number) >= 0;
  if (!adxOk) missing.push("ADX sous 25");
  if (!diOk) missing.push(sell ? "-DI pas au-dessus de +DI" : "+DI pas au-dessus de -DI");
  if (!macdOk) missing.push(sell ? "histogramme MACD pas rouge (baissier)" : "histogramme MACD pas vert (haussier)");
  const passed = (adxOk ? 1 : 0) + (diOk ? 1 : 0) + (macdOk ? 1 : 0);
  return {
    symbol: market.symbol,
    side,
    known: true,
    adx: adx as number,
    plusDi: plusDi as number,
    minusDi: minusDi as number,
    macdHist: macdHist as number,
    adxOk,
    diOk,
    macdOk,
    aligned: adxOk && diOk && macdOk,
    passed,
    missing,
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
  const closest =
    waiting.length === 0
      ? null
      : [...waiting].sort((a, b) => b.passed - a.passed || (b.adx ?? 0) - (a.adx ?? 0))[0];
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

/** Phrase des chiffres réels d'un marché. */
export function figuresText(r: MarketAlignment): string {
  if (!r.known) return `${r.symbol} : données MACD/ADX pas encore reçues`;
  const hist = (r.macdHist as number) >= 0 ? "vert" : "rouge";
  return `${r.symbol} : ADX ${fmt1(r.adx)}, +DI ${fmt1(r.plusDi)}, -DI ${fmt1(r.minusDi)}, histogramme MACD ${hist} (${fmt1(r.macdHist)})`;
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
    return { pill: "En attente des données ⏳", tone: "none", message: "Je n'ai pas encore reçu le MACD et l'ADX des marchés.", details: [] };
  }
  if (report.aligned.length > 0) {
    return {
      pill: "Feu vert au 1er robot ✅",
      tone: "ok",
      message:
        "Confirmé au 1er robot : " +
        report.aligned.map((r) => `${r.symbol} aligné ${sideWord(r.side, true)}`).join(", ") +
        ".",
      details: report.aligned.map(figuresText),
    };
  }
  const c = report.closest;
  return {
    pill: "Pas encore aligné ⏳",
    tone: "wait",
    message: c
      ? `Pas de feu vert pour l'instant. Le plus proche : ${c.symbol} (${c.passed}/3 conditions), il manque : ${c.missing.join(", ")}.`
      : "Pas de feu vert pour l'instant.",
    details: c ? [figuresText(c)] : [],
  };
}

export interface DialogueTurn {
  who: 1 | 2;
  text: string;
}

/** Dialogue affiché : Robot 1 présente et demande -> Robot 2 répond avec les vrais chiffres -> Robot 1 confirme. */
export function buildDialogueTurns(markets: MarketState[], trades: TradeRecord[]): DialogueTurn[] {
  const report = alignmentReport(markets);
  const open = trades.filter((t) => t.status === "Ouvert").sort((a, b) => b.time.localeCompare(a.time));
  let intro: string;
  if (open.length > 0) {
    const t = open[0];
    intro = `J'ai une position ouverte : ${t.side === "VENTE" ? "vente" : "achat"} ${t.market} à ${fmtPrice(t.entry)}. Deuxième robot, est-ce que les conditions sont alignées ?`;
  } else {
    const pos = markets.filter((m) => m.positions > 0).map((m) => m.symbol);
    intro =
      pos.length > 0
        ? `Position ouverte sur ${pos.join(", ")}. Deuxième robot, est-ce que tout est aligné ?`
        : "Pas de position ouverte de mon côté. Deuxième robot, est-ce que tout est aligné sur les 4 marchés ?";
  }
  if (!report.anyKnown) {
    return [
      { who: 1, text: intro },
      { who: 2, text: "Je n'ai pas encore reçu le MACD et l'ADX des marchés, je ne peux pas confirmer." },
    ];
  }
  const lines: string[] = report.rows.map((r) =>
    r.known ? `${r.aligned ? "✅" : "⏳"} ${figuresText(r)}${r.aligned ? "" : " — manque : " + r.missing.join(", ")}` : `⏳ ${r.symbol} : données pas encore reçues`,
  );
  const v = verifierVerdict(report);
  const reply = `${v.pill}. ${v.message}`;
  let closing: string;
  if (report.aligned.length > 0) {
    closing = `Bien reçu, merci. Je note le feu vert sur ${report.aligned.map((r) => r.symbol).join(", ")}.`;
  } else {
    closing = "Bien reçu, on attend que tout soit aligné.";
  }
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
  const hist = (r.macdHist as number) >= 0 ? "vert" : "rouge";
  return `ADX ${fmt1(r.adx)}, plus DI ${fmt1(r.plusDi)}, moins DI ${fmt1(r.minusDi)}, histogramme MACD ${hist}`;
}

function spokenMissing(r: MarketAlignment, rcf: boolean): string {
  const sell = r.side === "VENTE";
  const out: string[] = [];
  if (!r.adxOk) out.push(rcf ? "l'ADX lé sous 25" : "l'ADX est sous 25");
  if (!r.diOk) out.push(sell ? (rcf ? "moins DI lé pas au-dessus de plus DI" : "moins DI n'est pas au-dessus de plus DI") : rcf ? "plus DI lé pas au-dessus de moins DI" : "plus DI n'est pas au-dessus de moins DI");
  if (!r.macdOk) out.push(sell ? (rcf ? "le MACD lé pas baissier" : "le MACD n'est pas baissier") : rcf ? "le MACD lé pas haussier" : "le MACD n'est pas haussier");
  return out.join(rcf ? ", et " : ", et ");
}

/**
 * Dialogue vocal des 2 robots, inséré juste après l'analyse des marchés.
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
      ? `Premier robot : nou na ${side} ouverte su ${spokenName(t.market)}. Deuxième robot, tout lé aligné ?`
      : `Premier robot : nous avons ${side} ouverte sur ${spokenName(t.market)}. Deuxième robot, est-ce que tout est aligné ?`;
  } else if (pos.length > 0) {
    ask = rcf
      ? `Premier robot : position ouverte su ${pos.join(", ")}. Deuxième robot, tout lé aligné ?`
      : `Premier robot : position ouverte sur ${pos.join(", ")}. Deuxième robot, est-ce que tout est aligné ?`;
  } else {
    ask = rcf
      ? "Premier robot : pas de position ouverte. Deuxième robot, tout lé aligné su les 4 marchés ?"
      : "Premier robot : pas de position ouverte. Deuxième robot, est-ce que tout est aligné sur les 4 marchés ?";
  }
  const out: string[] = [ask];
  if (!report.anyKnown) {
    out.push(R2_MARK + (rcf ? "Deuxième robot vérificateur : mi la pas encore reçu le MACD et l'ADX, mi pé pas confirmer." : "Deuxième robot vérificateur : je n'ai pas encore reçu le MACD et l'ADX, je ne peux pas confirmer."));
    return out;
  }
  if (report.aligned.length > 0) {
    const list = short ? report.aligned.slice(0, 2) : report.aligned;
    out.push(R2_MARK + (rcf ? "Deuxième robot vérificateur : feu vert au premier robot." : "Deuxième robot vérificateur : feu vert au premier robot."));
    for (const r of list) {
      const dir = r.side === "VENTE" ? (rcf ? "pou la vant" : "pour la vente") : rcf ? "pou l'achat" : "pour l'achat";
      out.push(R2_MARK + `${spokenName(r.symbol)} ${rcf ? "lé" : "est"} aligné ${dir} : ${spokenFigures(r, rcf)}.`);
    }
    out.push(R1_MARK + (rcf ? `Premier robot : bien reçu, mi note le feu vert su ${report.aligned.map((r) => spokenName(r.symbol)).join(", ")}.` : `Premier robot : bien reçu, je note le feu vert sur ${report.aligned.map((r) => spokenName(r.symbol)).join(", ")}.`));
  } else {
    const c = report.closest;
    out.push(R2_MARK + (rcf ? "Deuxième robot vérificateur : pas encore aligné, nou attend." : "Deuxième robot vérificateur : pas encore aligné, on attend."));
    if (c) {
      out.push(R2_MARK + `${rcf ? "Le pli proche lé" : "Le plus proche est"} ${spokenName(c.symbol)} : ${spokenFigures(c, rcf)}.`);
      const miss = spokenMissing(c, rcf);
      if (miss) out.push(R2_MARK + `${rcf ? "I manque" : "Il manque"} : ${miss}.`);
    }
    out.push(R1_MARK + (rcf ? "Premier robot : bien reçu, nou attend que tout lé aligné." : "Premier robot : bien reçu, on attend que tout soit aligné."));
  }
  return out;
}
