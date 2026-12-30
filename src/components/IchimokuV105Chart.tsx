"use client";

// CDC-259 (Roland 30/12/2026) : Ichimoku v105 (magic 778520, compte 6778180).
// Graphique M1 du prix avec les trades Ichimoku v105 (point bleu = entree, point rouge = fermeture),
// et dessous la ligne rouge (Tenkan 30) et la ligne verte (Chikou = cloture) en echelle 10-90 sur 45 bougies M1,
// calculees comme le robot PEI_Ichimoku_v105 : Ichimoku(30,2,40), bougies M1 cloturees.
// Affichage seulement : aucun robot n'est touche.
import { useMemo } from "react";
import { TradeDots, TradeDotsLegend, tradePriceExtent, type ChartTrade } from "@/components/TradeDots";

const BAR_MS = 60000;
const SHOWN = 60;
const TENKAN = 30;
const WIN = 45;
type Bar = [number, number, number, number, number];
type Candle = { minute: number; o: number; h: number; l: number; c: number };
type Line = { minute: number; green: number; red: number };

function hm(ms: number): string {
  const r = new Date(ms + 4 * 3600 * 1000);
  return String(r.getUTCHours()).padStart(2, "0") + ":" + String(r.getUTCMinutes()).padStart(2, "0");
}

export function ichimokuLines(all: Candle[], nowMs: number): Line[] {
  // seulement les bougies cloturees (comme le robot, shift 1)
  const rates = all.filter((c) => c.minute + BAR_MS <= nowMs + 5000);
  const got = rates.length;
  const tenkan: number[] = new Array(got).fill(0);
  for (let i = TENKAN - 1; i < got; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = i - TENKAN + 1; k <= i; k++) {
      if (rates[k].h > hi) hi = rates[k].h;
      if (rates[k].l < lo) lo = rates[k].l;
    }
    tenkan[i] = 0.5 * (hi + lo);
  }
  const out: Line[] = [];
  for (let idx = Math.max(TENKAN, WIN - 1); idx < got; idx++) {
    const start = idx - WIN + 1;
    if (start < TENKAN) continue;
    let wLo = Infinity;
    let wHi = -Infinity;
    for (let i = start; i <= idx; i++) {
      wLo = Math.min(wLo, tenkan[i], rates[i].c);
      wHi = Math.max(wHi, tenkan[i], rates[i].c);
    }
    if (wHi <= wLo) continue;
    out.push({
      minute: rates[idx].minute,
      green: 10 + (80 * (rates[idx].c - wLo)) / (wHi - wLo),
      red: 10 + (80 * (tenkan[idx] - wLo)) / (wHi - wLo),
    });
  }
  return out;
}

export function IchimokuV105Chart({ sym, bars, trades }: { sym: string; bars: Bar[] | undefined; trades?: ChartTrade[] }) {
  const all = useMemo<Candle[]>(() => {
    return (bars ?? [])
      .filter((b) => Array.isArray(b) && b.length >= 5 && Number(b[4]) > 0)
      .map((b) => ({ minute: Math.floor(Number(b[0]) / BAR_MS) * BAR_MS, o: Number(b[1]), h: Number(b[2]), l: Number(b[3]), c: Number(b[4]) }))
      .sort((a, b) => a.minute - b.minute);
  }, [bars]);
  const lines = useMemo(() => ichimokuLines(all, Date.now()), [all]);
  const candles = useMemo(() => all.slice(-SHOWN), [all]);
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
  const winEnd = last + BAR_MS;
  const tradeList = trades ?? [];
  const tradePx = tradePriceExtent(tradeList, BAR_MS, start, winEnd);
  let lo = Math.min(...candles.map((c) => c.l), ...tradePx);
  let hi = Math.max(...candles.map((c) => c.h), ...tradePx);
  const sp = Math.max(hi - lo, 0.0001);
  lo -= sp * 0.04;
  hi += sp * 0.04;
  const W = 360;
  const H = 150;
  const padL = 6;
  const padR = 46;
  const padT = 20;
  const padB = 16;
  const y = (p: number) => padT + (1 - (p - lo) / (hi - lo)) * (H - padT - padB);
  const cw = (W - padL - padR) / shown;
  const x = (mn: number) => padL + ((mn - start) / BAR_MS) * cw + cw / 2;
  const byMin = new Map(candles.map((c) => [c.minute, c]));
  const dec = Math.max(...candles.map((c) => c.h)) >= 10000 ? 0 : 1;

  const H2 = 110;
  const top2 = 18;
  const bot2 = 14;
  const y2 = (v: number) => top2 + (1 - (v - 5) / 90) * (H2 - top2 - bot2);
  const vis = lines.filter((l) => l.minute >= start && l.minute <= last);
  const path = (key: "green" | "red") => vis.map((l, i) => (i === 0 ? "M" : "L") + x(l.minute).toFixed(1) + " " + y2(l[key]).toFixed(1)).join(" ");
  const lastLine = vis.length ? vis[vis.length - 1] : undefined;
  const boom = sym.startsWith("BOOM");
  // Retournements sur la meme bougie M1 cloturee (regle v103 remise le 30/12 a 14:29).
  // Le niveau est celui de la bougie precedente. Une entree par sommet / creux.
  const greenLevel = boom ? 84 : 15;
  const redLevel = boom ? 74 : 26;
  const crosses: Line[] = [];
  let locked = false;
  let seenAway = false;
  for (let i = 2; i < lines.length; i++) {
    const prev2 = lines[i - 2];
    const prev = lines[i - 1];
    const cur = lines[i];
    if (locked) {
      const away = boom ? cur.green < greenLevel - 1e-9 : cur.green > greenLevel + 1e-9;
      const back = boom ? cur.green >= greenLevel - 1e-9 : cur.green <= greenLevel + 1e-9;
      if (away) seenAway = true;
      else if (seenAway && back) {
        locked = false;
        seenAway = false;
      }
    }
    const turn = (key: "green" | "red", level: number) => boom
      ? cur[key] < prev[key] - 1e-9 && prev[key] >= level - 1e-9 && prev[key] >= prev2[key] - 1e-9
      : cur[key] > prev[key] + 1e-9 && prev[key] <= level + 1e-9 && prev[key] <= prev2[key] + 1e-9;
    if (!locked && turn("green", greenLevel) && turn("red", redLevel)) {
      locked = true;
      seenAway = boom ? cur.green < greenLevel - 1e-9 : cur.green > greenLevel + 1e-9;
      if (cur.minute >= start && cur.minute <= last) crosses.push(cur);
    }
  }

  return (
    <div style={box}>
      <svg viewBox={"0 0 " + W + " " + H} width="100%" role="img" aria-label={sym + " bougies M1 et trades Ichimoku v105"} style={{ display: "block", height: "auto" }}>
        <rect x={0} y={0} width={W} height={H} fill="#05070a" />
        <text x={padL} y={13} fontSize={9.5} fontFamily="ui-monospace, monospace" fill="#c8d0dc">Prix {sym} · bougies M1 · Ichimoku v105</text>
        {Array.from({ length: shown }, (_, i) => start + i * BAR_MS).map((mn) => (
          <g key={mn}>
            <line x1={x(mn)} x2={x(mn)} y1={padT} y2={H - padB} stroke="#1d2430" strokeWidth={0.5} strokeDasharray="2 3" />
            {Math.round(mn / 60000) % 10 === 0 ? (
              <text x={x(mn)} y={H - 4} fontSize={7} fill="#6b7686" textAnchor="middle" fontFamily="ui-monospace, monospace">{hm(mn)}</text>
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
      <svg viewBox={"0 0 " + W + " " + H2} width="100%" role="img" aria-label={sym + " Ichimoku v105 ligne rouge Tenkan et ligne verte Chikou"} style={{ display: "block", height: "auto", borderTop: "1px solid #1d2430" }}>
        <rect x={0} y={0} width={W} height={H2} fill="#05070a" />
        <text x={padL} y={12} fontSize={9} fontFamily="ui-monospace, monospace">
          <tspan fill="#c8d0dc">Ichimoku (30, 2, 40) · </tspan>
          <tspan fill="#ef4444">rouge = Tenkan</tspan>
          <tspan fill="#c8d0dc"> · </tspan>
          <tspan fill="#22c55e">verte = Chikou</tspan>
          <tspan fill="#c8d0dc">{lastLine ? " · " + hm(lastLine.minute) + " : verte " + lastLine.green.toFixed(1) + " · rouge " + lastLine.red.toFixed(1) : ""}</tspan>
        </text>
        {[10, 50, 90].map((v) => (
          <g key={v}>
            <line x1={padL} x2={W - padR} y1={y2(v)} y2={y2(v)} stroke="#1d2430" strokeWidth={0.6} />
            <text x={W - padR + 3} y={y2(v) + 3} fontSize={7} fill="#6b7686" fontFamily="ui-monospace, monospace">{v}</text>
          </g>
        ))}
        {[{ v: greenLevel, color: "#22c55e" }, { v: redLevel, color: "#ef4444" }].map((level) => (
          <g key={"level" + level.color}>
            <line x1={padL} x2={W - padR} y1={y2(level.v)} y2={y2(level.v)} stroke={level.color} strokeWidth={0.8} strokeDasharray="3 3" />
            <text x={W - padR + 3} y={y2(level.v) + 3} fontSize={7} fill={level.color} fontFamily="ui-monospace, monospace">{level.v}</text>
          </g>
        ))}
        {vis.length > 1 && <path d={path("red")} fill="none" stroke="#ef4444" strokeWidth={1.6} />}
        {vis.length > 1 && <path d={path("green")} fill="none" stroke="#22c55e" strokeWidth={1.6} />}
        {crosses.map((c) => (
          <g key={"x" + c.minute}>
            <circle cx={x(c.minute)} cy={y2((c.green + c.red) / 2)} r={4} fill="none" stroke="#fde68a" strokeWidth={1.4} />
            <title>{"Signal " + hm(c.minute) + " : " + (boom ? "verte et rouge redescendent ensemble depuis verte ≥ 84 et rouge ≥ 74 (vente Boom)" : "verte et rouge remontent ensemble depuis verte ≤ 15 et rouge ≤ 26 (achat Crash)")}</title>
          </g>
        ))}
      </svg>
      <div className="small muted" style={{ padding: "2px 6px 4px", fontSize: 10 }}>
        Bougies M1 · <span style={{ color: "#ef4444", fontWeight: 600 }}>— rouge Tenkan 30</span> · <span style={{ color: "#22c55e", fontWeight: 600 }}>— verte Chikou (clôture)</span> · échelle 10-90 sur 45 bougies M1 · ○ jaune = signal de retournement ({boom ? "vente : verte ≥ 84 et rouge ≥ 74, puis les deux redescendent ensemble" : "achat : verte ≤ 15 et rouge ≤ 26, puis les deux remontent ensemble"}) · {hm(first)} → {hm(last)}
        <TradeDotsLegend />
      </div>
    </div>
  );
}
