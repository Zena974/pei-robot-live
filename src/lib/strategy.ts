import type { MarketState, TradeRecord } from "./types";

export function breakoutGap(market: MarketState): number {
  if (market.direction === "VENTE seule") return market.close1 - market.niveau;
  return market.niveau - market.close1;
}

export function breakoutTriggered(market: MarketState): boolean {
  return breakoutGap(market) < 0;
}

export function marketStatus(market: MarketState): "Position ouverte" | "Cassure déclenchée" | "En attente de cassure" {
  if (market.positions > 0) return "Position ouverte";
  if (breakoutTriggered(market)) return "Cassure déclenchée";
  return "En attente de cassure";
}

export function approachingBreakout(market: MarketState): boolean {
  if (market.positions > 0) return false;
  const gap = breakoutGap(market);
  return gap >= 0 && gap <= 300;
}

export function spokenMarket(symbol: string): string {
  return symbol.replace("_", " ").replace("BOOM", "Boom").replace("CRASH", "Crash");
}

export function verifyEntry(trade: TradeRecord): string {
  if (trade.entryCheck) return trade.entryCheck;
  if (trade.close1 === undefined || trade.niveau === undefined) {
    return "Contrôle indisponible";
  }
  if (trade.side === "VENTE") {
    return trade.close1 < trade.niveau
      ? `Conforme (clôture M5 ${trade.close1} < niveau ${trade.niveau})`
      : `Non conforme (clôture M5 ${trade.close1} ≥ niveau ${trade.niveau})`;
  }
  return trade.close1 > trade.niveau
    ? `Conforme (clôture M5 ${trade.close1} > niveau ${trade.niveau})`
    : `Non conforme (clôture M5 ${trade.close1} ≤ niveau ${trade.niveau})`;
}
