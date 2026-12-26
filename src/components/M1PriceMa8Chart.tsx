"use client";

// CDC-191 : page Agent et Robot Live, compte 6736239 : graphique de prix en bougies M1
// avec la MA 8 (EMA 8, cloture M1) en jaune sur les bougies, dans les cartes des marches.
// Affichage seulement : lit m1_bars publie pour /api/spikes, ne touche aucun robot.
import { useMemo } from "react";
import { TradeDots, TradeDotsLegend, tradePriceExtent, type ChartTrade } from "@/components/TradeDots";

const BAR_MS = 60000;
const SHOWN = 60;
type Bar = [number, number, number, number, number];
type Candle = { minute: number; o: number; h: number; l: number; c: number };

function hm(ms: number): string {
  const r = new Date(ms + 4 * 3600 * 1000);
  return String(r.getUTCHours()).padStart(2, "0") + ":" + String(r.getUTCMinutes()).padStart(2, "0");
}

// CDC-218 : trades = trades PI v1.02 du compte affiche pour ce marche (point bleu entree, point rouge fermeture).
export function M1PriceMa8Chart({ sym, bars, trades }: { sym: string; bars: Bar[] | undefined; trades?: ChartTrade[] }) {
  const all = useMemo<Candle[]>(() => {
    return (bars ?? [])
      .filter((b) => Array.isArray(b) && b.length >= 5 && Number(b[4]) > 0)
      .map((b) => ({ minute: Math.floor(Number(b[0]) / BAR_MS) * BAR_MS, o: Number(b[1]), h: Number(b[2]), l: Number(b[3]), c: Number(b[4]) }))
      .sort((a, b) => a.minute - b.minute);
  }, [bars]);
  const ema = useMemo(() => {
    const m = new Map<number, number>();
    if (all.length === 0) return m;
    const alpha = 2 / 9;
    let e = all[0].c;
    for (const c of all) {
      e = alpha * c.c + (1 - alpha) * e;
      m.set(c.minute, e);
    }
    return m;
  }, [all]);
  const candles = useMemo(() => all.slice(-SHOWN), [all]);
  const W = 360;
  const H = 150;
  const padL = 6;
  const padR = 46;
  const padT = 20;
  const padB = 16;
  const box = { marginTop: 8, background: "#05070a", border: "1px solid #1d2430", borderRadius: 6, overflow: "hidden" } as const;
  if (candles.length === 0) {
    return (
      <div style={box} className="small muted">
        <div style={{ padding: 8 }}>Bougies M1 pas encore reçues pour {sym}</div>
      </div>
    );
  }
  const first = candles[0].minute;
  const last = candles[candles.length - 1].minute;
  const shown = Math.max(Math.round((last - first) / BAR_MS) + 1, 4);
  const start = last - (shown - 1) * BAR_MS;
  const ev = candles.map((c) => ema.get(c.minute)).filter((v): v is number => v !== undefined);
  const winEnd = last + BAR_MS;
  const tradeList = trades ?? [];
  const tradePx = tradePriceExtent(tradeList, BAR_MS, start, winEnd);
  let lo = Math.min(...candles.map((c) => c.l), ...ev, ...tradePx);
  let hi = Math.max(...candles.map((c) => c.h), ...ev, ...tradePx);
  const sp = Math.max(hi - lo, 0.0001);
  lo -= sp * 0.04;
  hi += sp * 0.04;
  const y = (p: number) => padT + (1 - (p - lo) / (hi - lo)) * (H - padT - padB);
  const cw = (W - padL - padR) / shown;
  const x = (mn: number) => padL + ((mn - start) / BAR_MS) * cw + cw / 2;
  const byMin = new Map(candles.map((c) => [c.minute, c]));
  const dec = Math.max(...candles.map((c) => c.h)) >= 10000 ? 0 : 1;
  const pts = candles.filter((c) => ema.has(c.minute)).map((c) => x(c.minute).toFixed(1) + " " + y(ema.get(c.minute)!).toFixed(1));
  const lastEma = ema.get(last);
  return (
    <div style={box}>
      <svg viewBox={"0 0 " + W + " " + H} width="100%" role="img" aria-label={sym + " bougies M1 avec MA 8"} style={{ display: "block", height: "auto" }}>
        <rect x={0} y={0} width={W} height={H} fill="#05070a" />
        <text x={padL} y={13} fontSize={9.5} fontFamily="ui-monospace, monospace">
          <tspan fill="#c8d0dc">Prix {sym} · bougies M1 · </tspan>
          <tspan fill="#ffd400">MA 8</tspan>
          <tspan fill="#c8d0dc">{lastEma !== undefined ? " " + lastEma.toFixed(dec) : ""}</tspan>
        </text>
        {Array.from({ length: shown }, (_, i) => start + i * BAR_MS).map((mn) => (
          <g key={mn}>
            <line x1={x(mn)} x2={x(mn)} y1={padT} y2={H - padB} stroke="#1d2430" strokeWidth={0.5} strokeDasharray="2 3" />
            {Math.round(mn / 60000) % 10 === 0 ? (
              <text x={x(mn)} y={H - 4} fontSize={7} fill="#6b7686" textAnchor="middle" fontFamily="ui-monospace, monospace">
                {hm(mn)}
              </text>
            ) : null}
          </g>
        ))}
        {Array.from({ length: shown }, (_, i) => start + i * BAR_MS).map((mn) => {
          const c = byMin.get(mn);
          if (!c) return null;
          const up = c.c >= c.o;
          const col = up ? "#26a69a" : "#ef5350";
          const top = y(Math.max(c.o, c.c));
          const bot = y(Math.min(c.o, c.c));
          return (
            <g key={"c" + mn}>
              <line x1={x(mn)} x2={x(mn)} y1={y(c.h)} y2={y(c.l)} stroke={col} strokeWidth={1} />
              <rect x={x(mn) - cw * 0.32} y={top} width={cw * 0.64} height={Math.max(1.2, bot - top)} fill={col} />
            </g>
          );
        })}
        {pts.length > 1 ? <path d={"M" + pts.join(" L")} fill="none" stroke="#ffd400" strokeWidth={1.8} strokeLinejoin="round" /> : null}
        {/* CDC-218 : point bleu = entree, point rouge = fermeture des trades PI v1.02 */}
        <TradeDots
          trades={tradeList}
          barMs={BAR_MS}
          start={start}
          end={winEnd}
          xAt={(ms) => {
            const mn = Math.floor(ms / BAR_MS) * BAR_MS;
            return x(mn) + ((ms - mn) / BAR_MS - 0.5) * cw;
          }}
          y={y}
        />
        <text x={W - padR + 3} y={y(hi - (hi - lo) * 0.04) + 3} fontSize={7} fill="#6b7686" fontFamily="ui-monospace, monospace">{hi.toFixed(dec)}</text>
        <text x={W - padR + 3} y={y(lo + (hi - lo) * 0.04) + 3} fontSize={7} fill="#6b7686" fontFamily="ui-monospace, monospace">{lo.toFixed(dec)}</text>
        <text x={W - padR + 3} y={H - padB} fontSize={7.5} fill="#6b7686" fontFamily="ui-monospace, monospace">M1</text>
      </svg>
      <div className="small muted" style={{ padding: "2px 6px 4px", fontSize: 10 }}>
        Bougies M1 · <span style={{ color: "#ffd400", fontWeight: 600 }}>— MA 8</span> (EMA 8, clôture M1) · {hm(first)} → {hm(last)}
        <TradeDotsLegend />
      </div>
    </div>
  );
}
