import { approachingBreakout, breakoutGap, breakoutTriggered, spokenMarket } from "./strategy";
import type { AccountBundle, MarketState, TradeRecord, VoiceLine } from "./types";
import { robotDialogueSpeech } from "./alignment";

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

// ---------------------------------------------------------------------------
// Commentaire vocal en direct : bilan du compte, historique des trades,
// tendance et perspective de chaque marché, uniquement à partir des relevés MT5.
// ---------------------------------------------------------------------------

type Trend = "up" | "down" | "flat" | "unknown";

interface TrendInfo {
  trend: Trend;
  delta: number | null;
  minutes: number | null;
  bid: number | null;
}

const MARKET_ORDER = ["BOOM_100", "BOOM_200", "CRASH_100", "CRASH_200"];
// Variation minimale (en part du prix) pour parler de hausse ou de baisse.
const FLAT_RATIO = 0.0001;

function isNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function positive(v: unknown): v is number {
  return isNum(v) && v > 0;
}

function spokenNumber(v: number, digits = 2): string {
  return new Intl.NumberFormat("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits })
    .format(v)
    .replace(/[\u202f\u00a0]/g, " ");
}

function spokenMoney(v: number, currency: string, lang: SpeechLang): string {
  const abs = Math.abs(v);
  const n = spokenNumber(abs, 2);
  let unit: string;
  if (currency === "EUR") unit = lang === "rcf" ? "éro" : abs >= 2 ? "euros" : "euro";
  else if (currency === "USC") unit = lang === "rcf" ? "santime" : abs >= 2 ? "centimes" : "centime";
  else if (currency === "USD") unit = abs >= 2 ? "dollars" : "dollar";
  else unit = currency;
  return `${n} ${unit}`;
}

function spokenSigned(v: number, currency: string, lang: SpeechLang): string {
  const m = spokenMoney(v, currency, lang);
  if (v > 0) return lang === "rcf" ? `plus ${m}` : `plus ${m}`;
  if (v < 0) return `moins ${m}`;
  return m;
}

function spokenPoints(v: number): string {
  return spokenNumber(Math.abs(Math.round(v)), 0);
}

function spokenPrice(v: number): string {
  return spokenNumber(Math.round(v), 0);
}

function spokenTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Indian/Reunion",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return m === 0 ? `${h} heures` : `${h} heures ${m}`;
}

function accountName(account: AccountBundle, lang: SpeechLang): string {
  const id = account.meta.login || account.meta.id;
  const digits = id.split("").join(" ");
  return lang === "rcf" ? `le compte ${digits}` : `le compte ${digits}`;
}

function trendOf(market: MarketState): TrendInfo {
  const history = (market.history ?? []).filter((p) => p && positive(p.bid));
  const bid = positive(market.bid) ? market.bid : history.length ? history[history.length - 1].bid : null;
  if (bid === null) return { trend: "unknown", delta: null, minutes: null, bid: null };
  if (history.length < 2) return { trend: "unknown", delta: null, minutes: null, bid };
  const first = history[0];
  const delta = bid - first.bid;
  const t0 = new Date(first.t).getTime();
  const t1 = new Date(history[history.length - 1].t).getTime();
  const minutes = Number.isFinite(t0) && Number.isFinite(t1) ? Math.max(1, Math.round((t1 - t0) / 60000)) : null;
  const ratio = Math.abs(delta) / first.bid;
  const trend: Trend = ratio < FLAT_RATIO ? "flat" : delta > 0 ? "up" : "down";
  return { trend, delta, minutes, bid };
}

function trendSentence(market: MarketState, info: TrendInfo, lang: SpeechLang): string {
  const name = spokenMarket(market.symbol);
  const rcf = lang === "rcf";
  if (info.trend === "unknown") {
    return rcf
      ? `Su ${name}, mi na pa assez l'historique pou dire si ça monte ou ça descend.`
      : `Sur ${name}, je n'ai pas encore assez d'historique pour dire si ça monte ou si ça baisse.`;
  }
  const since =
    info.minutes !== null
      ? rcf
        ? ` depuis ${info.minutes} minute${info.minutes > 1 ? "s" : ""}`
        : ` depuis ${info.minutes} minute${info.minutes > 1 ? "s" : ""}`
      : "";
  const pts = info.delta !== null ? spokenPoints(info.delta) : null;
  if (info.trend === "up") {
    return rcf
      ? `Su ${name}, ça monte${since}${pts ? `, plus ${pts} points` : ""}.`
      : `Sur ${name}, c'est à la hausse${since}${pts ? `, plus ${pts} points` : ""}.`;
  }
  if (info.trend === "down") {
    return rcf
      ? `Su ${name}, ça descend${since}${pts ? `, moins ${pts} points` : ""}.`
      : `Sur ${name}, c'est à la baisse${since}${pts ? `, moins ${pts} points` : ""}.`;
  }
  return rcf
    ? `Su ${name}, le prix bouge presque pas${since}, la tendance lé plate.`
    : `Sur ${name}, le prix bouge très peu${since}, la tendance est plate.`;
}

function outlookSentence(market: MarketState, info: TrendInfo, lang: SpeechLang): string {
  const rcf = lang === "rcf";
  const boom = market.symbol.startsWith("BOOM");
  const sell = market.direction === "VENTE seule" || boom;
  const hasLevel = positive(market.close1) && positive(market.niveau);
  const parts: string[] = [];

  if (market.positions > 0) {
    parts.push(
      rcf
        ? `Y'a ${market.positions} position ouverte su ce marché, nou suit ça de près.`
        : `Il y a ${market.positions} position${market.positions > 1 ? "s" : ""} ouverte${market.positions > 1 ? "s" : ""} sur ce marché, on suit ça de près.`,
    );
  }

  if (hasLevel) {
    const gap = breakoutGap(market);
    const level = spokenPrice(market.niveau);
    const close = spokenPrice(market.close1);
    if (gap < 0) {
      parts.push(
        rcf
          ? `D'après le dernier relevé de cassure M5 reçu, la clôture lé à ${close}, de l'autre côté du niveau ${level}.`
          : `D'après le dernier relevé de cassure M5 reçu, la clôture est à ${close}, de l'autre côté du niveau ${level}.`,
      );
    } else if (gap <= 300) {
      parts.push(
        rcf
          ? `D'après le dernier relevé de cassure M5 reçu, la clôture lé à ${close}, à ${spokenPoints(gap)} points du niveau ${level}, donc proche de la cassure.`
          : `D'après le dernier relevé de cassure M5 reçu, la clôture est à ${close}, à ${spokenPoints(gap)} points du niveau ${level}, donc proche de la cassure.`,
      );
    } else {
      parts.push(
        rcf
          ? `D'après le dernier relevé de cassure M5 reçu, la clôture lé à ${close} et le niveau de cassure lé à ${level}, soit ${spokenPoints(gap)} points d'écart.`
          : `D'après le dernier relevé de cassure M5 reçu, la clôture est à ${close} et le niveau de cassure est à ${level}, soit ${spokenPoints(gap)} points d'écart.`,
      );
    }
  }

  if (positive(market.spreadMax) && positive(market.spread)) {
    if (market.spread > market.spreadMax) {
      parts.push(
        rcf
          ? `Le spread lé à ${spokenPoints(market.spread)}, au-dessus du maximum ${spokenPoints(market.spreadMax)}, donc on attend.`
          : `Le spread est à ${spokenPoints(market.spread)}, au-dessus du maximum de ${spokenPoints(market.spreadMax)}, donc on attend.`,
      );
    }
  }

  // Perspective selon le sens du robot et la tendance observée.
  if (market.positions === 0) {
    if (info.trend === "unknown" && !hasLevel) {
      parts.push(rcf ? "Mi pé pas encore donne une perspective fiable." : "Je ne peux pas encore donner de perspective fiable.");
    } else if (sell) {
      if (info.trend === "up") {
        parts.push(
          rcf
            ? "Boom i monte, la tendance lé pas bonne pou une vente, nou attend que ça retourne."
            : "Boom monte, la tendance n'est pas bonne pour une vente, on attend que ça se retourne.",
        );
      } else if (info.trend === "down") {
        parts.push(
          rcf
            ? "Boom i descend, ça va dans le sens de la vente, mé attention aux pics vers le haut."
            : "Boom descend, ça va dans le sens de la vente, mais attention aux pics vers le haut.",
        );
      } else if (info.trend === "flat") {
        parts.push(rcf ? "Pas de tendance claire, nou attend tranquille." : "Pas de tendance claire, on attend tranquillement.");
      }
    } else {
      if (info.trend === "down") {
        parts.push(
          rcf
            ? "Crash i descend, la tendance lé pas bonne pou un achat, nou attend que ça remonte."
            : "Crash descend, la tendance n'est pas bonne pour un achat, on attend que ça remonte.",
        );
      } else if (info.trend === "up") {
        parts.push(
          rcf
            ? "Crash i monte, ça va dans le sens de l'achat, mé attention aux chutes vers le bas."
            : "Crash monte, ça va dans le sens de l'achat, mais attention aux chutes vers le bas.",
        );
      } else if (info.trend === "flat") {
        parts.push(rcf ? "Pas de tendance claire, nou attend tranquille." : "Pas de tendance claire, on attend tranquillement.");
      }
    }
  }
  return parts.join(" ");
}

function sortedMarkets(account: AccountBundle): MarketState[] {
  const markets = account.live.markets ?? [];
  return [...markets].sort((a, b) => MARKET_ORDER.indexOf(a.symbol) - MARKET_ORDER.indexOf(b.symbol));
}

function bilanSentence(account: AccountBundle, lang: SpeechLang): string {
  const rcf = lang === "rcf";
  const live = account.live.account;
  const name = accountName(account, lang);
  if (!live) {
    return rcf ? `Pou ${name}, mi na pas encore reçu le relevé MT5.` : `Pour ${name}, je n'ai pas encore reçu le relevé MT5.`;
  }
  const cur = live.currency || account.meta.currency || "USD";
  const pos = live.openPositions;
  const posTxt = rcf
    ? pos === 0
      ? "aucune position ouverte"
      : `${pos} position${pos > 1 ? "s" : ""} ouverte${pos > 1 ? "s" : ""}`
    : pos === 0
      ? "aucune position ouverte"
      : `${pos} position${pos > 1 ? "s" : ""} ouverte${pos > 1 ? "s" : ""}`;
  let floating: string;
  if (live.floating > 0) floating = rcf ? `le flottant lé en gain de ${spokenMoney(live.floating, cur, lang)}` : `le flottant est en gain de ${spokenMoney(live.floating, cur, lang)}`;
  else if (live.floating < 0) floating = rcf ? `le flottant lé en perte de ${spokenMoney(live.floating, cur, lang)}` : `le flottant est en perte de ${spokenMoney(live.floating, cur, lang)}`;
  else floating = rcf ? "y'a pas de flottant" : "il n'y a pas de flottant";
  const staleTxt = "";
  return rcf
    ? `Su ${name}, le solde lé à ${spokenMoney(live.balance, cur, lang)}, l'équité à ${spokenMoney(live.equity, cur, lang)}, ${floating}, avec ${posTxt}.${staleTxt}`
    : `Sur ${name}, le solde est à ${spokenMoney(live.balance, cur, lang)}, l'équité à ${spokenMoney(live.equity, cur, lang)}, ${floating}, avec ${posTxt}.${staleTxt}`;
}

function historySentence(account: AccountBundle, lang: SpeechLang): string {
  const rcf = lang === "rcf";
  const cur = account.live.account?.currency || account.meta.currency || "USD";
  const closed = (account.trades ?? []).filter((t) => t.status !== "Ouvert" && isNum(t.pnl));
  if (closed.length === 0) {
    return rcf ? "Mi na pas encore de trade fermé dans l'historique de ce compte." : "Je n'ai pas encore de trade fermé dans l'historique de ce compte.";
  }
  const wins = closed.filter((t) => (t.pnl ?? 0) > 0);
  const losses = closed.filter((t) => (t.pnl ?? 0) < 0);
  const net = closed.reduce((s, t) => s + (t.pnl ?? 0), 0);
  const last = [...closed].sort((a, b) => b.time.localeCompare(a.time))[0];
  const count = closed.length;
  const head = rcf
    ? `Dan l'historique, su ${count} trade${count > 1 ? "s" : ""} fermé${count > 1 ? "s" : ""}, y'a ${wins.length} gain${wins.length > 1 ? "s" : ""} et ${losses.length} perte${losses.length > 1 ? "s" : ""}, pou un résultat net de ${spokenSigned(net, cur, lang)}.`
    : `Dans l'historique, sur ${count} trade${count > 1 ? "s" : ""} fermé${count > 1 ? "s" : ""}, il y a ${wins.length} gain${wins.length > 1 ? "s" : ""} et ${losses.length} perte${losses.length > 1 ? "s" : ""}, pour un résultat net de ${spokenSigned(net, cur, lang)}.`;
  const pnl = last.pnl ?? 0;
  const result =
    pnl > 0
      ? rcf
        ? `un gain de ${spokenMoney(pnl, cur, lang)}`
        : `un gain de ${spokenMoney(pnl, cur, lang)}`
      : pnl < 0
        ? `une perte de ${spokenMoney(pnl, cur, lang)}`
        : rcf
          ? "un résultat nul"
          : "un résultat nul";
  const how = last.status === "TP" ? (rcf ? ", fermé au take profit" : ", fermé au take profit") : last.status === "SL" ? ", fermé au stop" : "";
  const when = spokenTime(last.time);
  const side = last.side === "VENTE" ? (rcf ? "une vente" : "une vente") : "un achat";
  const tail = rcf
    ? `Le dernier trade fermé, c'était ${side} su ${spokenMarket(last.market)}${when ? ` à ${when}` : ""}, ${result}${how}.`
    : `Le dernier trade fermé, c'était ${side} sur ${spokenMarket(last.market)}${when ? ` à ${when}` : ""}, ${result}${how}.`;
  return `${head} ${tail}`;
}

function introSentence(lang: SpeechLang): string {
  return lang === "rcf" ? "Oté Roland, voici le point en direct." : "Roland, voici le point en direct.";
}


function hasMarketData(account: AccountBundle): boolean {
  return (account.live.markets ?? []).some((m) => positive(m.bid) || (m.history ?? []).some((p) => positive(p.bid)));
}

/** Si le compte n'a pas ses propres prix, on reprend les prix réels du même marché publiés par un autre compte,
 *  en gardant les positions propres au compte. */
export function withSharedMarkets(account: AccountBundle, accounts: AccountBundle[]): AccountBundle {
  if (hasMarketData(account)) return account;
  const source = accounts.find((a) => a.meta.id !== account.meta.id && hasMarketData(a));
  if (!source) return account;
  const own = new Map((account.live.markets ?? []).map((m) => [m.symbol, m]));
  const markets = (source.live.markets ?? []).map((m) => {
    const mine = own.get(m.symbol);
    return { ...m, positions: mine ? mine.positions : 0, derniereAction: mine ? mine.derniereAction : m.derniereAction };
  });
  return { ...account, live: { ...account.live, markets } };
}

export function buildDialogueOnlyScript(account: AccountBundle, lang: SpeechLang): string {
  const markets = sortedMarkets(account);
  if (markets.length === 0) {
    return lang === "rcf"
      ? "Premier robot : mi reçois pas encore les données des marchés pou ce compte."
      : "Premier robot : je ne reçois pas encore les données des marchés pour ce compte.";
  }
  return robotDialogueSpeech(markets, account.trades ?? [], lang, false).filter(Boolean).join(" ");
}

export function buildMarketBriefing(account: AccountBundle, lang: SpeechLang): string {
  const rcf = lang === "rcf";
  const markets = sortedMarkets(account);
  const sentences: string[] = [introSentence(lang), bilanSentence(account, lang)];
  if (markets.length > 0) sentences.push(...robotDialogueSpeech(markets, account.trades ?? [], lang, false));
  sentences.push(historySentence(account, lang), ...tradeExplanationSpeech(account, lang, false));
  if (markets.length === 0) {
    sentences.push(rcf ? "Mi reçois pas les données des marchés pou ce compte." : "Je ne reçois pas les données des marchés pour ce compte.");
  } else {
    sentences.push(rcf ? "Maintenant, le détail des marchés." : "Maintenant, le détail des marchés.");
    for (const market of markets) {
      const info = trendOf(market);
      sentences.push(`${trendSentence(market, info, lang)} ${h1Sentence(market, info, lang)} ${macdAdxSentence(market, lang)} ${outlookSentence(market, info, lang)}`.replace(/\s+/g, " ").trim());
    }
  }
  sentences.push(rcf ? "Mi continue de guetter, mi reviens vers ou." : "Je continue de surveiller, je reviens vers toi.");
  return sentences.filter(Boolean).join(" ");
}

export function buildShortMarketUpdate(account: AccountBundle, lang: SpeechLang): string {
  const rcf = lang === "rcf";
  const markets = sortedMarkets(account);
  const sentences: string[] = [bilanSentence(account, lang)];
  if (markets.length > 0) sentences.push(...robotDialogueSpeech(markets, account.trades ?? [], lang, true));
  sentences.push(...tradeExplanationSpeech(account, lang, true));
  const known = markets.map((m) => ({ m, info: trendOf(m) })).filter((x) => x.info.trend !== "unknown");
  if (known.length > 0) {
    const bits = known.map(({ m, info }) => {
      const name = spokenMarket(m.symbol);
      if (info.trend === "up") return rcf ? `${name} i monte` : `${name} monte`;
      if (info.trend === "down") return rcf ? `${name} i descend` : `${name} baisse`;
      return rcf ? `${name} lé plat` : `${name} est plat`;
    });
    sentences.push(`Côté marchés, ${bits.join(", ")}.`);
    const h1bits = known.map(({ m, info }) => h1ShortBit(m, info, lang)).filter((x): x is string => Boolean(x));
    if (h1bits.length > 0) sentences.push(`${rcf ? "Su la bougie H1" : "Sur la bougie H1"} : ${h1bits.join(", ")}.`);
    const indbits = markets.map((m) => macdAdxShortBit(m, lang)).filter((x): x is string => Boolean(x));
    if (indbits.length > 0) sentences.push(`MACD et ADX : ${indbits.join(", ")}.`);
  } else if (markets.length > 0) {
    sentences.push(rcf ? "Mi na pas encore assez d'historique pou la tendance des marchés." : "Je n'ai pas encore assez d'historique pour la tendance des marchés.");
  }
  const focus =
    markets.find((m) => m.positions > 0) ??
    markets.find((m) => positive(m.close1) && positive(m.niveau) && (breakoutTriggered(m) || approachingBreakout(m))) ??
    markets.find((m) => positive(m.spreadMax) && positive(m.spread) && m.spread > m.spreadMax);
  if (focus) {
    const info = trendOf(focus);
    const out = outlookSentence(focus, info, lang);
    if (out) sentences.push(`${spokenMarket(focus.symbol)} : ${out.charAt(0).toLowerCase()}${out.slice(1)}`);
  } else {
    const closed = (account.trades ?? []).filter((t) => t.status !== "Ouvert" && isNum(t.pnl));
    if (closed.length > 0) {
      const last = [...closed].sort((a, b) => b.time.localeCompare(a.time))[0];
      const cur = account.live.account?.currency || account.meta.currency || "USD";
      const pnl = last.pnl ?? 0;
      sentences.push(
        rcf
          ? `Dernier trade fermé su ${spokenMarket(last.market)} : ${pnl > 0 ? "gain" : pnl < 0 ? "perte" : "résultat"} de ${spokenMoney(pnl, cur, lang)}.`
          : `Dernier trade fermé sur ${spokenMarket(last.market)} : ${pnl > 0 ? "gain" : pnl < 0 ? "perte" : "résultat"} de ${spokenMoney(pnl, cur, lang)}.`,
      );
    }
  }
  return sentences.filter(Boolean).join(" ");
}

function marketSource(accounts: AccountBundle[]): AccountBundle | null {
  const withHistory = accounts.find((a) => (a.live.markets ?? []).some((m) => (m.history ?? []).length >= 2 && positive(m.bid)));
  if (withHistory) return withHistory;
  return accounts.find((a) => (a.live.markets ?? []).some((m) => positive(m.bid))) ?? null;
}

export function buildAllAccountsBriefing(accounts: AccountBundle[], lang: SpeechLang): string {
  const rcf = lang === "rcf";
  if (accounts.length === 0) return rcf ? "Mi na pas encore reçu les comptes." : "Je n'ai pas encore reçu les comptes.";
  const sentences: string[] = [
    rcf ? `Oté Roland, voici le point sur les ${accounts.length} comptes.` : `Roland, voici le point sur les ${accounts.length} comptes.`,
  ];
  for (const account of accounts) {
    sentences.push(bilanSentence(account, lang));
    sentences.push(historySentence(account, lang));
  }
  sentences.push(...allAccountsExplanationSpeech(accounts, lang));
  const source = marketSource(accounts);
  if (source) {
    const sourceMarkets = sortedMarkets(source);
    if (sourceMarkets.length > 0) sentences.push(...robotDialogueSpeech(sourceMarkets, source.trades ?? [], lang, false));
    sentences.push(rcf ? "Maintenant, le détail des marchés." : "Maintenant, le détail des marchés.");
    for (const market of sourceMarkets) {
      const info = trendOf(market);
      sentences.push(`${trendSentence(market, info, lang)} ${h1Sentence(market, info, lang)} ${macdAdxSentence(market, lang)} ${outlookSentence(market, info, lang)}`.replace(/\s+/g, " ").trim());
    }
  }
  sentences.push(rcf ? "Mi continue de guetter, mi reviens vers ou." : "Je continue de surveiller, je reviens vers toi.");
  return sentences.join(" ");
}

export function buildAllAccountsShortUpdate(accounts: AccountBundle[], lang: SpeechLang): string {
  const rcf = lang === "rcf";
  if (accounts.length === 0) return rcf ? "Mi na pas encore reçu les comptes." : "Je n'ai pas encore reçu les comptes.";
  const sentences: string[] = accounts.filter((a) => a.live.account).map((a) => bilanSentence(a, lang));
  const source = marketSource(accounts);
  if (source) {
    const short = buildShortMarketUpdate(source, lang).split(/(?<=\.)\s+/);
    sentences.push(...short.slice(1));
  }
  return sentences.join(" ");
}

// ---------------------------------------------------------------------------
// MACD(12,26,9) + ADX(14) M1 : force de tendance (niveau 25), sens +DI/-DI,
// couleur de l'histogramme, et alignement des conditions d'entrée (lecture seule).
// ---------------------------------------------------------------------------

type MacdAdxVerdict = "buy" | "sell" | "weak" | "mixed";

function macdAdxVerdict(market: MarketState): MacdAdxVerdict | null {
  const { adx, plusDi, minusDi, macdHist } = market;
  if (!isNum(adx) || !isNum(plusDi) || !isNum(minusDi) || !isNum(macdHist)) return null;
  if (adx < 25) return "weak";
  if (plusDi > minusDi && macdHist >= 0) return "buy";
  if (minusDi > plusDi && macdHist < 0) return "sell";
  return "mixed";
}

function macdAdxSentence(market: MarketState, lang: SpeechLang): string {
  const rcf = lang === "rcf";
  const verdict = macdAdxVerdict(market);
  if (!verdict) return "";
  const name = spokenMarket(market.symbol);
  const adx = market.adx as number;
  const up = (market.plusDi as number) > (market.minusDi as number);
  const green = (market.macdHist as number) >= 0;
  const adxTxt = spokenNumber(adx, 1);
  const force =
    verdict === "weak"
      ? rcf
        ? "l'ADX lé à " + adxTxt + ", sous 25, la tendance lé faible"
        : "l'ADX est à " + adxTxt + ", sous 25, la tendance est faible"
      : rcf
        ? "l'ADX lé à " + adxTxt + ", au-dessus de 25, la tendance lé forte"
        : "l'ADX est à " + adxTxt + ", au-dessus de 25, la tendance est forte";
  const dir = up
    ? rcf
      ? "la ligne verte plus DI lé au-dessus de la rouge, les acheteurs dominent"
      : "la ligne verte plus DI est au-dessus de la rouge, les acheteurs dominent"
    : rcf
      ? "la ligne rouge moins DI lé au-dessus de la verte, les vendeurs dominent"
      : "la ligne rouge moins DI est au-dessus de la verte, les vendeurs dominent";
  const histo = green
    ? rcf
      ? "l'histogramme MACD lé vert, haussier"
      : "l'histogramme MACD est vert, haussier"
    : rcf
      ? "l'histogramme MACD lé rouge, baissier"
      : "l'histogramme MACD est rouge, baissier";
  let concl: string;
  if (verdict === "weak") concl = rcf ? "tendance trop faible sous 25, mié vaut patienter" : "tendance trop faible sous 25, mieux vaut patienter";
  else if (verdict === "buy") concl = rcf ? "les conditions MACD et ADX lé alignées à l'achat" : "les conditions MACD et ADX sont alignées à l'achat";
  else if (verdict === "sell") concl = rcf ? "les conditions MACD et ADX lé alignées à la vente" : "les conditions MACD et ADX sont alignées à la vente";
  else concl = rcf ? "le MACD et l'ADX i dit pas la même chose, conditions pas alignées, nou attend" : "le MACD et l'ADX ne disent pas la même chose, conditions pas alignées, on attend";
  return rcf
    ? "Pou le MACD et l'ADX su " + name + ", " + force + ", " + dir + ", et " + histo + ". Conclusion : " + concl + "."
    : "Côté MACD et ADX sur " + name + ", " + force + ", " + dir + ", et " + histo + ". Conclusion : " + concl + ".";
}

function macdAdxShortBit(market: MarketState, lang: SpeechLang): string | null {
  const rcf = lang === "rcf";
  const verdict = macdAdxVerdict(market);
  if (!verdict) return null;
  const name = spokenMarket(market.symbol);
  if (verdict === "weak") return name + " ADX sous 25, tendance faible, attendre";
  if (verdict === "buy") return name + " conditions alignées à l'achat";
  if (verdict === "sell") return name + " conditions alignées à la vente";
  return name + " MACD et ADX pas alignés, attendre";
}

// ---------------------------------------------------------------------------
// Bougie H1 : sens, amplitude, bougie précédente et alignement avec le mouvement court.
// ---------------------------------------------------------------------------

type H1Dir = "up" | "down" | "neutral";

function h1Direction(open: number, close: number, high: number, low: number): H1Dir {
  const body = close - open;
  const range = Math.max(0, high - low);
  if (body === 0 || Math.abs(body) < Math.max(1, range * 0.1)) return "neutral";
  return body > 0 ? "up" : "down";
}

function h1StartLabel(iso: string | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const h = new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Reunion", hour: "2-digit", hour12: false })
    .formatToParts(d)
    .find((part) => part.type === "hour")?.value;
  return h === undefined ? null : `${Number(h)} heures`;
}

function h1Sentence(market: MarketState, info: TrendInfo, lang: SpeechLang): string {
  const rcf = lang === "rcf";
  const name = spokenMarket(market.symbol);
  const { h1Open: o, h1High: h, h1Low: l, h1Close: c } = market;
  if (!positive(o) || !positive(h) || !positive(l) || !positive(c)) {
    return rcf ? `Pou ${name}, mi na pas encore la bougie H1.` : `Pour ${name}, je n'ai pas encore la bougie H1.`;
  }
  const dir = h1Direction(o, c, h, l);
  const body = Math.abs(c - o);
  const range = Math.max(0, h - l);
  const start = h1StartLabel(market.h1Start);
  const depuis = start ? (rcf ? ` depuis ${start}` : ` depuis ${start}`) : "";
  let s: string;
  if (dir === "up") {
    s = rcf
      ? `Su ${name}, la bougie H1 lé haussière${depuis}, plus ${spokenPoints(body)} points depuis son ouverture.`
      : `Sur ${name}, la bougie H1 est haussière${depuis}, plus ${spokenPoints(body)} points depuis son ouverture.`;
  } else if (dir === "down") {
    s = rcf
      ? `Su ${name}, la bougie H1 lé baissière${depuis}, moins ${spokenPoints(body)} points depuis son ouverture.`
      : `Sur ${name}, la bougie H1 est baissière${depuis}, moins ${spokenPoints(body)} points depuis son ouverture.`;
  } else {
    s = rcf
      ? `Su ${name}, la bougie H1 lé neutre${depuis}, le prix lé presque au même niveau que son ouverture.`
      : `Sur ${name}, la bougie H1 est neutre${depuis}, le prix est presque au même niveau que son ouverture.`;
  }
  s += rcf
    ? ` Son amplitude lé de ${spokenPoints(range)} points, entre ${spokenPrice(l)} et ${spokenPrice(h)}.`
    : ` Son amplitude est de ${spokenPoints(range)} points, entre ${spokenPrice(l)} et ${spokenPrice(h)}.`;

  if (positive(market.h1PrevOpen) && positive(market.h1PrevClose)) {
    const po = market.h1PrevOpen;
    const pc = market.h1PrevClose;
    const pdir = h1Direction(po, pc, market.h1PrevHigh ?? Math.max(po, pc), market.h1PrevLow ?? Math.min(po, pc));
    const pb = Math.abs(pc - po);
    const word = pdir === "up" ? (rcf ? "haussière" : "haussière") : pdir === "down" ? "baissière" : "neutre";
    s += rcf
      ? ` La bougie H1 d'avant l'était ${word}${pdir === "neutral" ? "" : `, de ${spokenPoints(pb)} points`}.`
      : ` La bougie H1 précédente était ${word}${pdir === "neutral" ? "" : `, de ${spokenPoints(pb)} points`}.`;
  }

  // Alignement avec le mouvement court (historique des prix récents).
  if (info.trend === "up" || info.trend === "down") {
    if (dir === "neutral") {
      s += rcf
        ? ` À court terme ça ${info.trend === "up" ? "monte" : "descend"}, alors que la bougie H1 lé neutre.`
        : ` À court terme ça ${info.trend === "up" ? "monte" : "baisse"}, alors que la bougie H1 est neutre.`;
    } else if (dir === info.trend) {
      s += rcf ? " Le mouvement court terme va dans le même sens que la bougie H1." : " Le mouvement à court terme va dans le même sens que la bougie H1.";
    } else {
      s += rcf
        ? ` Attention, à court terme ça ${info.trend === "up" ? "monte" : "descend"}, donc ça va contre la bougie H1.`
        : ` Attention, à court terme ça ${info.trend === "up" ? "monte" : "baisse"}, donc ça va contre la bougie H1.`;
    }
  } else if (info.trend === "flat") {
    s += rcf ? " À court terme le prix bouge presque pas." : " À court terme le prix bouge très peu.";
  }
  return s;
}

function h1ShortBit(market: MarketState, info: TrendInfo, lang: SpeechLang): string | null {
  const rcf = lang === "rcf";
  const { h1Open: o, h1High: h, h1Low: l, h1Close: c } = market;
  if (!positive(o) || !positive(h) || !positive(l) || !positive(c)) return null;
  const dir = h1Direction(o, c, h, l);
  const body = spokenPoints(c - o);
  const name = spokenMarket(market.symbol);
  let s =
    dir === "up"
      ? `${name} bougie H1 ${rcf ? "haussière" : "haussière"} plus ${body} points`
      : dir === "down"
        ? `${name} bougie H1 baissière moins ${body} points`
        : `${name} bougie H1 neutre`;
  if ((info.trend === "up" || info.trend === "down") && (dir === "up" || dir === "down") && dir !== info.trend) {
    s += rcf ? ", contre le court terme" : ", contre le court terme";
  }
  return s;
}

// ---------------------------------------------------------------------------
// Radio v8 : « Comment / Pourquoi » le robot a pris chaque trade.
// Les faits viennent de entryExplanation (journaux Experts MT5, lecture seule).
// ---------------------------------------------------------------------------

function fxNum(v: unknown, d = 1): string | null {
  return isNum(v) ? spokenNumber(v, d) : null;
}

function fxPrice(v: unknown): string | null {
  return isNum(v) && v > 0 ? spokenPrice(v) : null;
}

function tradeExplainSentences(trade: TradeRecord, lang: SpeechLang, prefix: string): string[] {
  const ex = trade.entryExplanation;
  if (!ex) return [];
  const rcf = lang === "rcf";
  const f = (ex.facts ?? {}) as Record<string, unknown>;
  const rule = typeof f.rule === "string" ? f.rule : "";
  const robot = typeof f.robot === "string" ? f.robot : "";
  const name = spokenMarket(trade.market);
  const side = trade.side === "VENTE" ? "une vente" : "un achat";
  const sell = trade.side === "VENTE";
  const lot = spokenNumber(trade.lot, 2);
  const entry = spokenPrice(trade.entry);
  const when = spokenTime(trade.time);
  const robotTxt = robot ? robot.replace(/_/g, " ") : "";
  let how: string;
  if (robotTxt) {
    how = rcf
      ? prefix + " le robot " + robotTxt + " la fé " + side + " de " + lot + " lot su " + name
      : prefix + " le robot " + robotTxt + " a fait " + side + " de " + lot + " lot sur " + name;
  } else {
    how = rcf
      ? prefix + " " + side + " de " + lot + " lot su " + name + ", robot pas retrouvé dan le journal"
      : prefix + " " + side + " de " + lot + " lot sur " + name + ", robot non retrouvé dans le journal";
  }
  how += (when ? " à " + when : "") + ", prix " + entry + ".";
  const out: string[] = [how];
  if (rule === "cassure_v101") {
    const peak = fxNum(f.peak);
    const seuil = fxNum(f.seuil);
    let why = "Pourquoi : le MACD M1 " + (rcf ? "la croisé" : "a croisé") + " juste après un pic";
    if (peak) why += ", la vague " + (rcf ? "té monté" : "était montée") + " à " + peak;
    if (seuil) why += ", au-dessus du seuil " + seuil;
    why += ".";
    if (isNum(f.m5pos)) {
      const pct = Math.round((f.m5pos as number) * 100);
      const zone = pct >= 67 ? "en haut" : pct <= 33 ? "en bas" : "au milieu";
      why += rcf
        ? " Su M5, le prix té " + zone + " de la fourchette des 12 bougies, à " + pct + " pour cent."
        : " Sur M5, le prix était " + zone + " de la fourchette des 12 bougies, à " + pct + " pour cent.";
    }
    out.push(why);
    if (isNum(f.adx)) {
      const adx = spokenNumber(f.adx as number, 1);
      const pdi = fxNum(f.plusDi);
      const mdi = fxNum(f.minusDi);
      out.push(
        (rcf ? "Le filtre ADX té d'accord : ADX " : "Le filtre ADX était d'accord : ADX ") + adx + ", plus DI " + pdi + ", moins DI " + mdi + ".",
      );
    }
  } else if (rule === "cassure_v100") {
    const c1 = fxPrice(f.close1);
    const nv = fxPrice(f.niveau);
    out.push(
      "Pourquoi : cassure M5, la bougie M5 d'avant " + (rcf ? "la clôturé" : "a clôturé") + " à " + c1 + ", " +
        (sell ? "sous le" : "au-dessus du") + " niveau " + nv + ".",
    );
  } else if (rule === "bc") {
    const peak = isNum(f.peak) ? spokenNumber(Math.abs(f.peak as number), 1) : null;
    const score = isNum(f.score) ? String(f.score) : null;
    out.push(
      "Pourquoi : le MACD M1 " + (rcf ? "la croisé" : "a croisé") + " juste après un pic de sa vague" + (peak ? ", pic à " + peak : "") +
        (score ? ". Score du signal " + score + (rcf ? " su 100" : " sur 100") : "") + ".",
    );
  } else if (rule === "autre_robot") {
    out.push(ex.why);
  } else {
    out.push(
      rcf
        ? "Pourquoi : aucune ligne de robot dan le journal Experts pou ce trade, donc trade manuel ou ancien trade. Seul le sens, le lot et le prix lé vérifiés."
        : "Pourquoi : aucune ligne de robot dans le journal Experts pour ce trade, donc trade manuel ou ancien trade. Seuls le sens, le lot et le prix sont vérifiés.",
    );
  }
  return out;
}

function tradeExplanationSpeech(account: AccountBundle, lang: SpeechLang, short: boolean): string[] {
  const rcf = lang === "rcf";
  const trades = (account.trades ?? []).filter((t) => t.entryExplanation);
  if (trades.length === 0) return [];
  const open = trades.filter((t) => t.status === "Ouvert").sort((a, b) => b.time.localeCompare(a.time));
  const closed = trades.filter((t) => t.status !== "Ouvert").sort((a, b) => b.time.localeCompare(a.time));
  const out: string[] = [];
  if (open.length > 0) {
    const list = short ? open.slice(0, 1) : open.slice(0, 2);
    list.forEach((t, i) => {
      const prefix = i === 0 ? (rcf ? "Pou la position ouverte," : "Pour la position ouverte,") : "Autre position ouverte,";
      out.push(...tradeExplainSentences(t, lang, prefix));
    });
    if (!short && closed.length > 0) {
      out.push(...tradeExplainSentences(closed[0], lang, rcf ? "Pou le dernier trade fermé," : "Pour le dernier trade fermé,"));
    }
  } else if (closed.length > 0) {
    out.push(...tradeExplainSentences(closed[0], lang, rcf ? "Pas de position ouverte là. Pou le dernier trade fermé," : "Pas de position ouverte en ce moment. Pour le dernier trade fermé,"));
  }
  return out;
}

function allAccountsExplanationSpeech(accounts: AccountBundle[], lang: SpeechLang): string[] {
  const rcf = lang === "rcf";
  const out: string[] = [];
  for (const account of accounts) {
    const trades = (account.trades ?? []).filter((t) => t.entryExplanation);
    const open = trades.filter((t) => t.status === "Ouvert").sort((a, b) => b.time.localeCompare(a.time));
    const pick = open[0] ?? (account.meta.id === "6736239" ? trades.filter((t) => t.status !== "Ouvert").sort((a, b) => b.time.localeCompare(a.time))[0] : undefined);
    if (!pick) continue;
    const who = accountName(account, lang);
    const prefix =
      pick.status === "Ouvert"
        ? (rcf ? "Su " : "Sur ") + who + (rcf ? ", pou la position ouverte," : ", pour la position ouverte,")
        : (rcf ? "Su " : "Sur ") + who + (rcf ? ", pas de position ouverte, pou le dernier trade fermé," : ", pas de position ouverte, pour le dernier trade fermé,");
    out.push(...tradeExplainSentences(pick, lang, prefix));
  }
  return out;
}
