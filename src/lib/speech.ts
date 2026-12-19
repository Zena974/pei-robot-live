import { approachingBreakout, breakoutTriggered, spokenMarket } from "./strategy";
import type { AccountBundle, MarketState, TradeRecord, VoiceLine } from "./types";

export type SpeechLang = "fr" | "rcf";

export type VoiceCue =
  | "idle"
  | "wait"
  | "spread"
  | "approach"
  | "breakout"
  | "open"
  | "tp"
  | "sl"
  | "close"
  | "seed"
  | "custom";

export interface SpokenLine {
  cue: VoiceCue;
  text: string;
  market?: string;
}

function marketName(symbol?: string): string {
  return symbol ? spokenMarket(symbol) : "le marché";
}

export function frenchLine(cue: VoiceCue, market?: string): string {
  const name = marketName(market);
  switch (cue) {
    case "approach":
      return `Attention, ça va passer un trade sur ${name}. Je surveille bien le graphique.`;
    case "wait":
      return "Le marché n'est pas bon pour l'instant, on attend tranquillement.";
    case "spread":
      return "Le spread est trop large, on attend tranquillement sans forcer.";
    case "open":
      return `Trade lancé sur ${name}. On suit ça de près.`;
    case "tp":
      return `Take profit touché sur ${name}, le gain est encaissé.`;
    case "sl":
      return "Stop touché, ce n'est pas grave. On reste carrés et on attend la prochaine cassure.";
    case "breakout":
      return `Cassure M5 détectée sur ${name}, je contrôle le point d'entrée.`;
    case "close":
      return `Position fermée sur ${name}. On surveille la suite.`;
    case "seed":
      return "Premier relevé en place. Je suis en vente sur Boom 200, cassure M5 validée. Sur les autres marchés, on patiente sans forcer.";
    case "idle":
    default:
      return "Je surveille les 4 marchés M5. Dès que ça casse, je vous préviens.";
  }
}

export function creoleLine(cue: VoiceCue, market?: string): string {
  const name = marketName(market);
  switch (cue) {
    case "approach":
      return "Hé, ça va passer un trade là ! Guette bien le graphique !";
    case "wait":
      return "Hé, le marché lé pas bon là, nou atan tranquille.";
    case "spread":
      return "Hé, le spread lé trop large là, nou atan tranquille.";
    case "open":
      return "Oté, trade lancé ! On suit ça de près.";
    case "tp":
      return "Kosa ou di de ça ! TP touché, la monnaie i rentre !";
    case "sl":
      return "Aïe, stop touché, pas grave, nou reste carré et nou atan la prochaine cassure.";
    case "breakout":
      return `Oté, ${name} la cassé ! Mi guette bien le point d'entrée.`;
    case "close":
      return "Position la fermé. Nou guette la suite, tranquille.";
    case "seed":
      return "Oté, trade lancé su Boom 200 ! On suit ça de près. Pou les autres marchés, nou atan tranquille.";
    case "idle":
    default:
      return "Mi guette les 4 marchés M5, dès que ça casse, mi prévient a ou.";
  }
}

export function localizeCue(cue: VoiceCue, lang: SpeechLang, market?: string, fallback = ""): string {
  if (cue === "custom") return fallback;
  return lang === "rcf" ? creoleLine(cue, market) : frenchLine(cue, market);
}

export function testVoiceLine(lang: SpeechLang): string {
  return lang === "rcf"
    ? "Oté Roland, le petit robot lé là ! Mi cause créole 974, écoute bien, mi guette le marché pour ou."
    : "Voix de l'agent prête. Je surveille le compte et le robot Cassure M5.";
}

export function moodLine(lang: SpeechLang, kind: "speak" | "open" | "approach" | "think"): string {
  if (lang === "rcf") {
    if (kind === "speak") return "Mi cause là : écoute mon commentaire.";
    if (kind === "open") return "Trade lé ouvert : mi suis ça de près.";
    if (kind === "approach") return "Cassure M5 i approche : mi lève la main.";
    return "Mi guette les 4 graphiques M5, tranquille.";
  }
  if (kind === "speak") return "Je parle : voici mon commentaire en direct.";
  if (kind === "open") return "Un trade est ouvert : je surveille l'exécution.";
  if (kind === "approach") return "Une cassure M5 approche : je lève la main et je surveille.";
  return "J'analyse les 4 graphiques M5, sans forcer.";
}

export function inferCue(line: VoiceLine): VoiceCue {
  if (line.cue) return line.cue;
  const text = line.text.toLowerCase();
  if (line.id === "seed-voice-1") return "seed";
  if (text.includes("take profit") || text.includes("tp ")) return "tp";
  if (text.includes("stop")) return "sl";
  if (text.includes("rentrer") || text.includes("trade")) return "open";
  if (text.includes("approche")) return "approach";
  if (text.includes("spread")) return "spread";
  if (text.includes("patiente") || text.includes("pas encore bon")) return "wait";
  return "custom";
}

export function spokenText(line: VoiceLine, lang: SpeechLang): string {
  const cue = inferCue(line);
  return localizeCue(cue, lang, line.market, line.text);
}

export function liveCue(account: AccountBundle | null): SpokenLine {
  const markets = account?.live.markets ?? [];
  const open = markets.find((market) => market.positions > 0);
  if (open) return { cue: "open", text: "", market: open.symbol };
  const approach = markets.find((market) => approachingBreakout(market) || (breakoutTriggered(market) && market.positions === 0));
  if (approach) return { cue: approachingBreakout(approach) ? "approach" : "breakout", text: "", market: approach.symbol };
  if (markets.some((market) => market.spread > market.spreadMax)) return { cue: "spread", text: "" };
  if (markets.length > 0) return { cue: "idle", text: "" };
  return { cue: "idle", text: "" };
}

export function commentaryForTradeOpen(trade: TradeRecord): SpokenLine {
  return { cue: "open", text: frenchLine("open", trade.market), market: trade.market };
}

export function commentaryForTradeClose(trade: TradeRecord): SpokenLine {
  const cue: VoiceCue = trade.status === "TP" ? "tp" : trade.status === "SL" ? "sl" : "close";
  return { cue, text: frenchLine(cue, trade.market), market: trade.market };
}

export function commentaryForMarket(market: MarketState, cue: VoiceCue): SpokenLine {
  return { cue, text: frenchLine(cue, market.symbol), market: market.symbol };
}
