"use client";

import type { IndicatorPoint, MarketState } from "@/lib/types";

const W = 360;
const H = 170;
const PAD_L = 6;
const PAD_R = 40;
const PAD_T = 22;
const PAD_B = 6;

function fmt(v: number | undefined): string {
  return typeof v === "number" && Number.isFinite(v) ? v.toFixed(2) : "—";
}

function path(values: number[], x: (i: number) => number, y: (v: number) => number): string {
  return values.map((v, i) => (i === 0 ? "M" : "L") + x(i).toFixed(1) + "," + y(v).toFixed(1)).join(" ");
}

/** Mini sous-graphique MACD(12,26,9) seul (Radio v12 : ADX retiré à la demande de Roland). */
export function MacdAdxChart({ market }: { market: MarketState }) {
  const series: IndicatorPoint[] = (market.indicatorSeries ?? []).filter(
    (p) => Array.isArray(p) && p.length >= 6 && p.every((v) => Number.isFinite(v)),
  );
  if (series.length < 2) return null;

  const hist = series.map((p) => p[0]);
  const macd = series.map((p) => p[1]);
  const signal = series.map((p) => p[2]);

  const all = [...hist, ...macd, ...signal, 0];
  let lo = Math.min(...all);
  let hi = Math.max(...all);
  const span = Math.max(1, hi - lo);
  lo -= span * 0.06;
  hi += span * 0.06;

  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const n = series.length;
  const step = plotW / n;
  const x = (i: number) => PAD_L + step * (i + 0.5);
  const y = (v: number) => PAD_T + ((hi - v) / (hi - lo)) * plotH;
  const barW = Math.max(1.5, step * 0.62);
  const y0 = y(0);

  const last = series[n - 1];
  const histNow = market.macdHist ?? last[0];
  const macdNow = market.macd ?? last[1];
  const sigNow = market.macdSignal ?? last[2];

  return (
    <div
      className="macd-adx"
      style={{ marginTop: 8, background: "#05070a", border: "1px solid #1d2430", borderRadius: 6, overflow: "hidden" }}
    >
      <svg
        viewBox={"0 0 " + W + " " + H}
        width="100%"
        role="img"
        aria-label={market.symbol + " MACD 12 26 9"}
        style={{ display: "block", height: "auto" }}
      >
        <rect x={0} y={0} width={W} height={H} fill="#05070a" />
        <text x={PAD_L} y={13} fontSize={9.5} fontFamily="ui-monospace, monospace">
          <tspan fill="#c8d0dc">PEI MACD(12,26,9) </tspan>
          <tspan fill={histNow >= 0 ? "#22c55e" : "#ef4444"}>{fmt(histNow)} </tspan>
          <tspan fill="#22d3ee">{fmt(macdNow)} </tspan>
          <tspan fill="#fb923c">{fmt(sigNow)}</tspan>
        </text>
        {lo < 0 && hi > 0 && <line x1={PAD_L} x2={W - PAD_R} y1={y0} y2={y0} stroke="#2a3342" strokeWidth={0.8} />}
        {hist.map((v, i) => {
          const yy = y(v);
          return (
            <rect
              key={i}
              x={x(i) - barW / 2}
              y={Math.min(yy, y0)}
              width={barW}
              height={Math.max(0.8, Math.abs(yy - y0))}
              fill={v >= 0 ? "#16c784" : "#ea3943"}
              opacity={0.9}
            />
          );
        })}
        <path d={path(macd, x, y)} fill="none" stroke="#22d3ee" strokeWidth={1.4} />
        <path d={path(signal, x, y)} fill="none" stroke="#fb923c" strokeWidth={1} />
        <text x={W - PAD_R + 3} y={H - PAD_B} fontSize={7.5} fill="#6b7686" fontFamily="ui-monospace, monospace">
          {market.indicatorTf ?? "M1"}
        </text>
      </svg>
    </div>
  );
}
