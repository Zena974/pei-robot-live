"use client";

import { useEffect, useMemo, useState } from "react";
import type { MarketState, MarketSymbol, TradeRecord } from "@/lib/types";
import { MARKETS } from "@/lib/types";
import { breakoutGap } from "@/lib/strategy";
import { formatPoints, formatPrice } from "@/lib/format";

type Point = { t: number; bid: number; niveau: number };

function ts(value: string | undefined): number {
  const n = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(n) ? n : NaN;
}

function heure(ms: number): string {
  return new Intl.DateTimeFormat("fr-FR", { timeZone: "Indian/Reunion", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(new Date(ms));
}

function distance(market: MarketState): number {
  if (market.niveau > 0 && market.close1 > 0) return breakoutGap(market);
  return Number.POSITIVE_INFINITY;
}

export function LiveMiniChart({ markets, trades, piLabels = false }: { markets: MarketState[]; trades: TradeRecord[]; piLabels?: boolean }) {
  const available = MARKETS.filter((s) => markets.some((m) => m.symbol === s));
  const closest = useMemo(() => {
    let best: MarketSymbol = "BOOM_200";
    let bestGap = Number.POSITIVE_INFINITY;
    for (const s of available) {
      const m = markets.find((x) => x.symbol === s)!;
      const g = distance(m);
      const score = g < 0 ? -1 : g;
      if (score < bestGap) {
        bestGap = score;
        best = s;
      }
    }
    return best;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets]);
  const [chosen, setChosen] = useState<MarketSymbol | null>(null);
  const symbol = chosen && available.includes(chosen) ? chosen : closest;
  const market = markets.find((m) => m.symbol === symbol) ?? null;

  const [width, setWidth] = useState(720);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth < 640 ? 360 : 720);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  if (!market || available.length === 0) return null;

  const pts: Point[] = (market.history ?? [])
    .map((p) => ({ t: ts(p.t), bid: p.bid, niveau: p.niveau }))
    .filter((p) => Number.isFinite(p.t) && p.bid > 0);
  if (pts.length === 0 && market.bid > 0) pts.push({ t: Date.now(), bid: market.bid, niveau: market.niveau });
  if (pts.length === 1) pts.unshift({ ...pts[0], t: pts[0].t - 5000 });

  const W = width;
  const H = width < 640 ? 220 : 280;
  const padL = 8;
  const padR = width < 640 ? 62 : 84;
  const padT = 16;
  const padB = 26;
  const niveau = market.niveau > 0 ? market.niveau : pts.at(-1)?.niveau ?? 0;
  const values = pts.map((p) => p.bid).concat(niveau > 0 ? [niveau] : []);
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const span = Math.max(hi - lo, Math.max(hi * 0.0004, 20));
  lo -= span * 0.12;
  hi += span * 0.12;
  const t0 = pts[0]?.t ?? Date.now();
  const t1 = pts.at(-1)?.t ?? t0 + 1;
  const x = (t: number) => padL + ((t - t0) / Math.max(1, t1 - t0)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - (v - lo) / Math.max(1e-9, hi - lo)) * (H - padT - padB);

  const line = pts.map((p, i) => (i === 0 ? "M" : "L") + x(p.t).toFixed(1) + " " + y(p.bid).toFixed(1)).join(" ");
  const area = pts.length
    ? line + " L" + x(t1).toFixed(1) + " " + (H - padB) + " L" + x(t0).toFixed(1) + " " + (H - padB) + " Z"
    : "";
  const last = pts.at(-1);
  const gap = distance(market);
  const gapText = Number.isFinite(gap) ? formatPoints(gap) + " pts" : "—";

  const markers = trades
    .filter((t) => t.market === symbol)
    .map((t) => ({ trade: t, time: ts(t.time) }))
    .filter((m) => Number.isFinite(m.time) && m.time >= t0 - 60000 && m.time <= t1 + 60000 && m.trade.entry > 0);

  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((f) => lo + f * (hi - lo));

  return (
    <div className="minichart">
      <div className="minichart-head">
        <div>
          <div className="kicker">{piLabels ? "Graphique en direct — PI v1.02" : "Graphique en direct — approche de la cassure"}</div>
          <div className="minichart-stats">
            <strong>{symbol}</strong>
            <span>
              Prix <b>{formatPrice(market.bid)}</b>
            </span>
            <span>
              Niveau <b>{niveau > 0 ? formatPrice(niveau) : "—"}</b>
            </span>
            <span className={gap < 0 ? "neg" : gap <= 300 ? "warn-text" : ""}>
              Écart <b>{gapText}</b>
              {gap < 0 && !piLabels ? " · cassure" : ""}
            </span>
          </div>
        </div>
        <div className="chips minichart-tabs" role="group" aria-label="Marché du graphique">
          {available.map((s) => (
            <button key={s} className={s === symbol ? "chip active" : "chip"} onClick={() => setChosen(s)} aria-pressed={s === symbol}>
              {s}
            </button>
          ))}
        </div>
      </div>
      <svg className="minichart-svg" viewBox={"0 0 " + W + " " + H} role="img" aria-label={"Graphique en direct " + symbol}>
        <defs>
          <linearGradient id="mcLine" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#2ee6a6" />
            <stop offset="1" stopColor="#5cf0ff" />
          </linearGradient>
          <linearGradient id="mcFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#2ee6a6" stopOpacity="0.35" />
            <stop offset="1" stopColor="#5cf0ff" stopOpacity="0.02" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width={W} height={H} rx="12" fill="#08131a" />
        {gridLines.map((v, i) => (
          <g key={i}>
            <line x1={padL} x2={W - padR} y1={y(v)} y2={y(v)} stroke="#16303a" strokeWidth="1" />
            <text x={W - padR + 6} y={y(v) + 4} fill="#6f8a96" fontSize={width < 640 ? 10 : 11}>
              {formatPrice(Math.round(v))}
            </text>
          </g>
        ))}
        {area && <path d={area} fill="url(#mcFill)" />}
        {line && <path d={line} fill="none" stroke="url(#mcLine)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />}
        {niveau > 0 && (
          <g>
            <line x1={padL} x2={W - padR} y1={y(niveau)} y2={y(niveau)} stroke="#f2b544" strokeWidth="1.8" strokeDasharray="7 5" />
            <text x={padL + 6} y={y(niveau) - 6} fill="#f2b544" fontSize={width < 640 ? 10 : 12} fontWeight="600">
              {(piLabels ? "Niveau · " : "Cassure M5 · ") + formatPrice(niveau)}
            </text>
          </g>
        )}
        {markers.map(({ trade, time }) => {
          const cx = Math.min(W - padR, Math.max(padL, x(time)));
          const cy = y(trade.entry);
          const color = trade.status === "Ouvert" ? "#5cf0ff" : trade.status === "SL" || (trade.pnl !== null && trade.pnl < 0) ? "#ff6b6b" : "#3dd68c";
          return (
            <g key={trade.ticket}>
              <line x1={cx} x2={cx} y1={padT} y2={H - padB} stroke={color} strokeOpacity="0.35" strokeDasharray="3 4" />
              <circle cx={cx} cy={cy} r="5.5" fill={color} stroke="#08131a" strokeWidth="2" />
              <text x={cx + 8} y={cy - 8} fill={color} fontSize={width < 640 ? 10 : 11}>
                {trade.side + " " + trade.status}
              </text>
            </g>
          );
        })}
        {last && (
          <g>
            <circle className="mc-pulse" cx={x(last.t)} cy={y(last.bid)} r="9" fill="#5cf0ff" opacity="0.35" />
            <circle cx={x(last.t)} cy={y(last.bid)} r="4.5" fill="#e9ffff" stroke="#2ee6a6" strokeWidth="2" />
            <text x={W - padR + 6} y={y(last.bid) + 4} fill="#e9ffff" fontSize={width < 640 ? 10 : 12} fontWeight="700">
              {formatPrice(last.bid)}
            </text>
          </g>
        )}
        <text x={padL} y={H - 8} fill="#6f8a96" fontSize={width < 640 ? 10 : 11}>
          {heure(t0)}
        </text>
        <text x={W - padR} y={H - 8} fill="#6f8a96" fontSize={width < 640 ? 10 : 11} textAnchor="end">
          {heure(t1) + " (UTC+4)"}
        </text>
      </svg>
      <p className="muted small minichart-legend">
        {pts.length} points réels MT5 · <span className="lg-price">━ prix Bid</span> · <span className="lg-niv">{piLabels ? "┄ niveau" : "┄ niveau de cassure M5"}</span> · points : trades (cyan ouvert, vert TP, rouge SL)
      </p>
    </div>
  );
}
