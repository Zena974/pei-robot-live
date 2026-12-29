"use client";

import type { IndicatorPoint, MarketState } from "@/lib/types";
import { ma8Levels } from "@/app/spikes/dalila";

// Roland 29/12 22:39 : PI v1.02 entre immediatement sur bougies M1 cloturees :
// Crash achat quand la MA 8 atteint 0 (passe de plus de 0 a 0) ; Boom vente quand la MA 8 atteint 94 ou plus (passe de moins de 94 a 94 ou plus).
// Chaque point de ma8Levels est le niveau connu a l ouverture de cette bougie (= cloture de la precedente) ; le rond vert est sur la bougie d entree.
function piCrossTimes252(sym: string, levels: { t: number; lv: number }[]): Set<number> {
  const boom = sym.toUpperCase().includes("BOOM");
  const out = new Set<number>();
  for (let i = 1; i < levels.length; i++) {
    const prev = levels[i - 1].lv;
    const cur = levels[i].lv;
    if (boom ? prev < 94 && cur >= 94 : prev > 0 && cur <= 0) out.add(levels[i].t);
  }
  return out;
}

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
// CDC-207 (Roland 24/12) : sur la page principale (Robot PI), la courbe MA 8 jaune M1 (echelle 0-100),
// les niveaux 0 / 94 et les ronds verts des signaux MA 8 sont dessines DANS la fenetre MACD.
// Meme calcul que la page /spikes (ma8Levels / ma8SignalTimes). Axe MA 8 a droite (0-100). Affichage seulement.
export function MacdAdxChart({ market, ma8Bars }: { market: MarketState; ma8Bars?: [number, number, number, number, number][] }) {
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

  const ma8Win = market.symbol.toUpperCase().includes("BOOM") ? 70 : 60; // CDC-220 : 70 bougies M1 Boom, 60 Crash
  const ma8All = ma8Bars && ma8Bars.length > 0 ? ma8Levels(ma8Bars, ma8Win) : [];
  const ma8Signals = ma8All.length > 0 ? piCrossTimes252(market.symbol, ma8All) : new Set<number>();
  const endMs = market.indicatorTime ? Date.parse(market.indicatorTime) : NaN;
  const startMs = Number.isFinite(endMs) ? endMs - (n - 1) * 60000 : NaN;
  const ma8Shown = Number.isFinite(startMs)
    ? ma8All.filter((p) => p.t + 1 * 60000 > startMs - 30000 && p.t <= endMs + 60000)
    : [];
  // position horizontale : milieu de la bougie M1 (debut + 0,5 min), ramene a l'index M1 correspondant
  const xMa = (t: number) => {
    const idx = (t + 0.5 * 60000 - startMs) / 60000;
    const clamped = Math.max(0, Math.min(n - 1, idx));
    return x(clamped);
  };
  const yMa = (v: number) => PAD_T + (1 - v / 100) * plotH;
  const ma8Path = ma8Shown.map((p, i) => (i === 0 ? "M" : "L") + xMa(p.t).toFixed(1) + "," + yMa(p.lv).toFixed(1)).join(" ");
  const ma8Last = ma8All.length > 0 ? ma8All[ma8All.length - 1].lv : null;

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
          {ma8Last !== null && ma8Shown.length > 0 && <tspan fill="#ffd400">{"  MA 8 M1 (" + ma8Win + " bougies) " + ma8Last.toFixed(1)}</tspan>}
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
        {ma8Shown.length > 0 && (
          <g className="macd-ma8-overlay">
            {[94, 0].map((lv) => (
              <g key={"l" + lv}>
                <line x1={PAD_L} x2={W - PAD_R} y1={yMa(lv)} y2={yMa(lv)} stroke="#9aa3b2" strokeWidth={0.6} strokeDasharray="3 3" opacity={0.8} />
                <text x={W - PAD_R + 3} y={yMa(lv) + (lv === 94 ? -1 : 6)} fontSize={7} fill="#9aa3b2" fontFamily="ui-monospace, monospace">{lv}</text>
              </g>
            ))}
            {/* CDC-252 : lignes 89 / 10 (3e etape de l ancienne regle PI) retirees */}
            {[0, 100].map((lv) => (
              <text key={"e" + lv} x={W - PAD_R + 3} y={yMa(lv) + (lv === 100 ? 6 : -1)} fontSize={6.5} fill="#6b7686" fontFamily="ui-monospace, monospace">{lv}</text>
            ))}
            {ma8Shown.length > 1 && <path d={ma8Path} fill="none" stroke="#ffd400" strokeWidth={1.7} strokeLinejoin="round" />}
            {ma8Shown.map((p) =>
              ma8Signals.has(p.t) ? (
                <g key={"s" + p.t}>
                  <line x1={xMa(p.t)} x2={xMa(p.t)} y1={PAD_T - 3} y2={H - PAD_B} stroke="#00ff88" strokeWidth={0.8} strokeDasharray="2 2" opacity={0.55} />
                  <circle cx={xMa(p.t)} cy={yMa(p.lv)} r="5.5" fill="rgba(0, 255, 136, 0.18)" stroke="#00ff88" strokeWidth={1.8} />
                  <circle cx={xMa(p.t)} cy={yMa(p.lv)} r="1.4" fill="#00ff88" />
                </g>
              ) : null,
            )}
          </g>
        )}
        <text x={W - PAD_R + 3} y={H - PAD_B} fontSize={7.5} fill="#6b7686" fontFamily="ui-monospace, monospace">
          {market.indicatorTf ?? "M1"}
        </text>
      </svg>
    </div>
  );
}
