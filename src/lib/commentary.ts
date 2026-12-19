import {
  commentaryForMarket,
  commentaryForTradeClose,
  commentaryForTradeOpen,
  frenchLine,
  type SpokenLine,
} from "./speech";
import { approachingBreakout, breakoutTriggered } from "./strategy";
import type { AccountBundle } from "./types";

export function buildCommentary(previous: AccountBundle | null, next: AccountBundle): SpokenLine[] {
  const lines: SpokenLine[] = [];
  const prevTrades = new Map((previous?.trades ?? []).map((t) => [t.ticket, t]));

  for (const trade of next.trades) {
    const before = prevTrades.get(trade.ticket);
    if (!before && trade.status === "Ouvert") lines.push(commentaryForTradeOpen(trade));
    if (before && before.status === "Ouvert" && trade.status !== "Ouvert") lines.push(commentaryForTradeClose(trade));
  }

  const prevMarkets = new Map((previous?.live.markets ?? []).map((m) => [m.symbol, m]));
  for (const market of next.live.markets) {
    const before = prevMarkets.get(market.symbol);
    if (market.spread > market.spreadMax && (!before || before.spread <= before.spreadMax)) {
      lines.push(commentaryForMarket(market, "spread"));
    }
    if (approachingBreakout(market) && (!before || !approachingBreakout(before))) {
      lines.push(commentaryForMarket(market, "approach"));
    }
    if (breakoutTriggered(market) && market.positions === 0 && before && !breakoutTriggered(before)) {
      lines.push(commentaryForMarket(market, "breakout"));
    }
  }

  const waiting = next.live.markets.filter(
    (m) => m.positions === 0 && !breakoutTriggered(m) && !approachingBreakout(m),
  );
  const prevWaiting = (previous?.live.markets ?? []).filter(
    (m) => m.positions === 0 && !breakoutTriggered(m) && !approachingBreakout(m),
  );
  const waitingKey = waiting.map((m) => m.symbol).join(",");
  const prevKey = prevWaiting.map((m) => m.symbol).join(",");
  if (waiting.length > 0 && waitingKey !== prevKey && lines.length === 0) {
    lines.push({ cue: "wait", text: frenchLine("wait") });
  }

  return lines;
}
