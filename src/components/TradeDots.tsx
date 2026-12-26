"use client";

// CDC-218 : points de trade sur les graphiques de prix (affichage seulement).
// Point bleu = entree reelle du trade, point rouge (#ef4444) = fermeture reelle du trade.
// Les heures des trades (epoch ms UTC) sont celles des bougies publiees par le pont.
import type { ReactNode } from "react";

export type ChartTrade = {
  robot: "pi_v102" | "spike_counter" | string;
  side: "buy" | "sell" | string;
  ticket: string;
  lot: number;
  entry_time: number;
  entry_price: number;
  close_time: number | null;
  close_price: number | null;
  closed: boolean;
  entry_time_reu?: string;
  close_time_reu?: string | null;
};

export type ChartTradesByAccount = Record<string, Record<string, ChartTrade[]>> | null | undefined;

export const ENTRY_COLOR = "#3b82f6";
export const CLOSE_COLOR = "#ef4444";

export function tradesFor(all: ChartTradesByAccount, account: string, sym: string, robot: string): ChartTrade[] {
  const list = all?.[account]?.[sym];
  if (!Array.isArray(list)) return [];
  return list.filter((t) => t && t.robot === robot && Number.isFinite(Number(t.entry_time)) && Number(t.entry_price) > 0);
}

function hms(ms: number): string {
  const r = new Date(ms + 4 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return p(r.getUTCHours()) + ":" + p(r.getUTCMinutes()) + ":" + p(r.getUTCSeconds());
}

function px(v: number): string {
  return Math.round(v).toLocaleString("fr-FR");
}

function robotName(r: string): string {
  return r === "pi_v102" ? "PI v1.02" : r === "spike_counter" ? "SpikeCounter" : r;
}

function sideName(s: string): string {
  return s === "sell" ? "vente" : s === "buy" ? "achat" : s;
}

type Dot = { key: string; kind: "entry" | "close"; x: number; price: number; title: string; candle: number };

export function TradeDots({
  trades,
  barMs,
  start,
  end,
  xAt,
  y,
  radius = 3.6,
}: {
  trades: ChartTrade[];
  barMs: number;
  start: number; // debut de la premiere bougie visible
  end: number; // fin de la derniere bougie visible (debut + duree)
  xAt: (ms: number) => number; // position horizontale d'un instant
  y: (price: number) => number;
  radius?: number;
}): ReactNode {
  const dots: Dot[] = [];
  for (const t of trades) {
    const name = robotName(t.robot) + " · " + sideName(t.side) + " " + t.lot + " lot";
    const et = Number(t.entry_time);
    const entryVisible = et >= start && et < end;
    const ct = t.closed && t.close_time !== null && t.close_time !== undefined ? Number(t.close_time) : null;
    const closeVisible = ct !== null && Number.isFinite(ct) && ct >= start && ct < end && Number(t.close_price) > 0;
    const entryTxt = "entrée " + hms(et) + " à " + px(Number(t.entry_price));
    const closeTxt = ct !== null ? "fermeture " + hms(ct) + " à " + px(Number(t.close_price)) : "encore ouvert";
    if (entryVisible) {
      dots.push({ key: "e" + t.ticket + et, kind: "entry", x: xAt(et), price: Number(t.entry_price), title: name + " · " + entryTxt + (t.closed ? " · " + closeTxt : " · encore ouvert"), candle: Math.floor(et / barMs) });
    }
    if (closeVisible && ct !== null) {
      dots.push({ key: "c" + t.ticket + ct, kind: "close", x: xAt(ct), price: Number(t.close_price), title: name + " · fermeture " + hms(ct) + " à " + px(Number(t.close_price)) + " · " + entryTxt, candle: Math.floor(ct / barMs) });
    }
  }
  // Entree et fermeture sur la meme bougie : on decale legerement pour que les deux points restent visibles.
  const shift = new Map<string, number>();
  const entries = dots.filter((d) => d.kind === "entry");
  for (const c of dots.filter((d) => d.kind === "close")) {
    const same = entries.filter((e) => e.candle === c.candle);
    if (same.length === 0) continue;
    const near = same.some((e) => Math.abs(e.x - c.x) < radius * 2.2);
    if (!near) continue;
    shift.set(c.key, radius * 1.3);
    for (const e of same) shift.set(e.key, -radius * 1.3);
  }
  return (
    <g className="trade-dots">
      {dots.map((d) => {
        const cx = d.x + (shift.get(d.key) ?? 0);
        const cy = y(d.price);
        return d.kind === "entry" ? (
          <circle key={d.key} cx={cx} cy={cy} r={radius} fill={ENTRY_COLOR} stroke="#ffffff" strokeWidth={1}>
            <title>{d.title}</title>
          </circle>
        ) : (
          <circle key={d.key} cx={cx} cy={cy} r={radius} fill={CLOSE_COLOR} stroke="#ffffff" strokeWidth={1}>
            <title>{d.title}</title>
          </circle>
        );
      })}
    </g>
  );
}

export function TradeDotsLegend() {
  return (
    <span className="trade-dots-legend">
      {" · "}
      <span style={{ color: ENTRY_COLOR, fontWeight: 700 }}>●</span> point bleu = entrée
      {" · "}
      <span style={{ color: CLOSE_COLOR, fontWeight: 700 }}>●</span> point rouge = fermeture
    </span>
  );
}

// Etend l'echelle verticale pour que les points de trade visibles restent dans le graphique.
export function tradePriceExtent(trades: ChartTrade[], barMs: number, start: number, end: number): number[] {
  const out: number[] = [];
  for (const t of trades) {
    const et = Number(t.entry_time);
    if (et >= start && et < end) out.push(Number(t.entry_price));
    if (t.closed && t.close_time !== null && t.close_time !== undefined) {
      const ct = Number(t.close_time);
      if (ct >= start && ct < end && Number(t.close_price) > 0) out.push(Number(t.close_price));
    }
  }
  void barMs;
  return out;
}
