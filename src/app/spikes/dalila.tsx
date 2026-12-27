// CDC-182 : Dalila, robot de validation visuel du compteur de spikes (affichage seulement).
// Dalila ne passe aucun ordre et ne modifie aucun reglage : elle lit les champs de statut
// publies par le robot spike (PEI_SpikeCounter) et montre, pour chaque marche, si tout est OK
// pour qu'un trade rentre, selon les regles actuelles :
// - spike compte seulement sur bougie M5 fermee (Roland 20/12 18:56)
// - apres la cloture du spike, attente que la bougie M5 suivante revienne clairement depuis son extreme, avant sa cloture (test bougie claire, Roland 20/12 20:07)
// - combinaison spike + MA 8 sur echelle 0-100 des 15 dernieres bougies M5 fermees + bougie en cours (CDC-203 : fenetre 15 bougies M5) (Roland 20/12 23:14 et 23:29) : Crash achat touche 10 par le bas ; Boom vente au-dessus de 80 puis retour sous 80 ; MACD non utilise
// - filtre d'entree : strictement plus de 265 pts sur BOOM_100 et CRASH_100, strictement plus de 360 pts sur BOOM_200 et CRASH_200 (Roland 20/12 19:02)
// - ecart d'au moins 2 bougies entre spikes
// - seuil 100 points
// - apres un spike de reference, 14 minutes d'attente ; un spike dans la fenetre n'entre pas et ne relance pas le compteur
// - vente sur Boom, achat sur Crash
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TradeDots, TradeDotsLegend, tradePriceExtent, type ChartTrade } from "@/components/TradeDots";

export type DalilaMarket = {
  symbol: string;
  disponible?: boolean;
  direction?: string;
  spike_min_pts?: number | string;
  last_spike_pts?: number | string;
  last_spike_time_reu?: string;
  last_spike_bar_epoch_ms?: number | string | null;
  derniere_action?: string;
  trading_enabled?: number | string | boolean;
  ref_spike_bar_srv?: string;
  next_spike_allowed_from_srv?: string;
  pending_delayed_entries?: number | string;
  pending_oldest_closed_candles_after?: number | string;
  candles_since_last_spike?: number | string;
  min_candles_between_spikes?: number | string;
  entry_delay_candles_after_close?: number | string;
  after_spike_delay_min?: number | string;
  heure_reunion?: string;
  date_reunion?: string;
  dalila_decision?: string;
  dalila_reason?: string;
  dalila_spike_num?: number | string;
  dalila_spike_bar_srv?: string;
};

export type PriceSample = { t: string; bid: number };
export type PriceSamples = Record<string, PriceSample[]>;

export const DALILA_MARKETS = ["BOOM_100", "BOOM_200", "CRASH_100", "CRASH_200"] as const;

const RULE_MIN_PTS = 100;
const RULE_DELAY_CANDLES = 0;
const RULE_GAP = 2;
const RULE_WINDOW_MIN = 14;

type Tone = "ok" | "wait" | "block" | "watch" | "off";

export type Check = { label: string; state: "ok" | "ko" | "wait" | "na"; text: string };

export type Verdict = {
  symbol: string;
  tone: Tone;
  title: string;
  checks: Check[];
  action: string | null;
  speech: string;
  key: string;
};

function num(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function label(sym: string): string {
  return sym.replace("_", " ");
}

function spoken(sym: string): string {
  return sym.replace("_", " ");
}

// "2026.12.20 12:45" (heure serveur = heure Reunion - 2 h) -> ms epoch
function srvToMs(s: string | undefined): number | null {
  const m = /^(\d{4})\.(\d{2})\.(\d{2}) (\d{2}):(\d{2})/.exec(String(s ?? ""));
  if (!m) return null;
  const ms = Date.parse(m[1] + "-" + m[2] + "-" + m[3] + "T" + m[4] + ":" + m[5] + ":00+02:00");
  return Number.isFinite(ms) ? ms : null;
}

function hm(ms: number): string {
  const r = new Date(ms + 4 * 3600 * 1000);
  return String(r.getUTCHours()).padStart(2, "0") + ":" + String(r.getUTCMinutes()).padStart(2, "0");
}

function hSpoken(ms: number): string {
  const r = new Date(ms + 4 * 3600 * 1000);
  return r.getUTCHours() + " heures " + String(r.getUTCMinutes()).padStart(2, "0");
}

export function validateMarket(sym: string, m: DalilaMarket | undefined, nowMs: number, bars?: [number, number, number, number, number][]): Verdict {
  const boom = sym.startsWith("BOOM");
  const wantDir = boom ? "VENTE" : "ACHAT";
  const name = spoken(sym);
  if (!m || m.disponible === false) {
    return {
      symbol: sym,
      tone: "off",
      title: "Pas de données du robot",
      checks: [],
      action: null,
      speech: "Dalila, " + name + " : je n'ai pas encore les données du robot.",
      key: "off",
    };
  }
  const checks: Check[] = [];
  const actionRaw = m.derniere_action ? String(m.derniere_action) : null;
  const action = actionRaw && /MA 8 croisement/i.test(actionRaw) ? actionRaw : null;

  const dirRaw = String(m.direction ?? "").toUpperCase();
  const dir = dirRaw.includes("BUY") || dirRaw.includes("ACHAT") ? "ACHAT" : dirRaw.includes("SELL") || dirRaw.includes("VENTE") ? "VENTE" : null;
  const dirOk = dir === null || dir === wantDir;
  checks.push({ label: "Sens", state: dirOk ? "ok" : "ko", text: wantDir + (boom ? " sur Boom" : " sur Crash") + (dirOk ? "" : " (robot : " + dir + ")") });

  const levels = ma8Levels(bars ?? [], ma8WindowFor(sym));
  const cur = levels.length ? levels[levels.length - 1].lv : null;
  const prev = levels.length >= 2 ? levels[levels.length - 2].lv : null;
  const tradingOn = String(m.trading_enabled) === "1" || (m.trading_enabled as unknown) === true;

  let tone: Tone = "watch";
  let title = "En observation";
  if (!dirOk) {
    tone = "block";
    title = "Bloqué : sens inattendu";
  } else if (!tradingOn) {
    tone = "block";
    title = "Bloqué : trading désactivé";
  } else if (cur === null || prev === null) {
    tone = "watch";
    title = "MA 8 : historique pas encore reçu";
  } else {
    // CDC-233 (Roland 27/12) : SpikeCounter entre 1 bougie apres le pic / le creux, avec la meche (affichage seulement).
    const wick = wickAnalyze(sym, bars ?? []);
    const side = boom
      ? cur >= 90 ? "MA 8 en phase haute (≥ 90)" : "MA 8 sous 90, hors phase haute"
      : cur <= 9 ? "MA 8 en phase basse (≤ 9)" : "MA 8 au-dessus de 9, hors phase basse";
    checks.push({
      label: "MA 8",
      state: wick.signalOnLastClosed ? "ok" : "wait",
      text:
        side +
        " · niveau " +
        cur.toFixed(1) +
        " · bougie précédente " +
        prev.toFixed(1) +
        (boom ? " · phase haute (MA 8 ≥ 90) : " : " · phase basse (MA 8 ≤ 9) : ") +
        (wick.inPhase ? "en cours" : "non") +
        (wick.inPhase ? (wick.taken ? " · première bougie avec mèche déjà vue" : " · première bougie avec mèche pas encore vue") : "") +
        (wick.armed ? (boom ? " · mèche au pic vue : signal armé, attente de la redescente à 89" : " · mèche au creux vue : signal armé, attente de la remontée à 10") : ""),
    });
    if (boom) {
      if (wick.signalOnLastClosed) {
        tone = "ok";
        title = "Vente à la redescente à 89 après mèche au pic";
      } else if (wick.inPhase && wick.taken) {
        tone = "wait";
        title = wick.armed
          ? "Mèche au pic vue : signal armé, vente à la redescente à 89 après mèche au pic"
          : "Phase haute MA 8 ≥ 90 : la première bougie avec mèche haute est déjà passée";
      } else if (wick.inPhase) {
        tone = "wait";
        title = "Attente vente : phase MA 8 ≥ 90, première bougie qui fait le plus haut de la phase avec une mèche haute (puis redescente à 89)";
      } else {
        tone = "wait";
        title = wick.armed
          ? "Mèche au pic vue : signal armé, vente à la redescente à 89 après mèche au pic"
          : "Attente vente : MA 8 hors phase ≥ 90, vente à la redescente à 89 après mèche au pic";
      }
    } else {
      if (wick.signalOnLastClosed) {
        tone = "ok";
        title = "Achat à la remontée à 10 après mèche au creux";
      } else if (wick.inPhase && wick.taken) {
        tone = "wait";
        title = wick.armed
          ? "Mèche au creux vue : signal armé, achat à la remontée à 10 après mèche au creux"
          : "Phase basse MA 8 ≤ 9 : la première bougie avec mèche basse est déjà passée";
      } else if (wick.inPhase) {
        tone = "wait";
        title = "Attente achat : phase MA 8 ≤ 9, première bougie qui fait le plus bas de la phase avec une mèche basse (puis remontée à 10)";
      } else {
        tone = "wait";
        title = wick.armed
          ? "Mèche au creux vue : signal armé, achat à la remontée à 10 après mèche au creux"
          : "Attente achat : MA 8 hors phase ≤ 9, achat à la remontée à 10 après mèche au creux";
      }
    }
  }
  checks.push({ label: "Trading du robot", state: tradingOn ? "ok" : "ko", text: tradingOn ? "actif" : "désactivé (affichage seul)" });

  const speech = "Dalila, " + name + ". " + title + ".";
  return { symbol: sym, tone, title, checks, action, speech, key: tone + "|" + title + "|" + (cur === null ? "" : cur.toFixed(1)) };
}

// CDC-186 : graphiques en bougies M5 (Roland 20/12 18:59)
// CDC-190 : graphiques en bougies M1 comme PI v1.02 (Roland 21/12 07:42), affichage seulement
// CDC-201 : graphiques remis en bougies M5 comme le robot PEI_SpikeCounter_v100 (MA 8 M5), affichage seulement (Roland 23/12)
const BAR_MS = 5 * 60000;
const M5_SHOWN = 60; // nombre de bougies M5 affichees
type Candle = { minute: number; o: number; h: number; l: number; c: number };

export function toCandles(samples: PriceSample[] | undefined): Candle[] {
  const map = new Map<number, Candle>();
  for (const s of samples ?? []) {
    const ms = Date.parse(s.t);
    const bid = Number(s.bid);
    if (!Number.isFinite(ms) || !(bid > 0)) continue;
    const minute = Math.floor(ms / BAR_MS) * BAR_MS;
    const c = map.get(minute);
    if (!c) map.set(minute, { minute, o: bid, h: bid, l: bid, c: bid });
    else {
      c.h = Math.max(c.h, bid);
      c.l = Math.min(c.l, bid);
      c.c = bid;
    }
  }
  return [...map.values()].sort((a, b) => a.minute - b.minute);
}

// CDC-187 : fenetre MA 8 sous les bougies des petits graphiques de Dalila (Roland 20/12 23:42, affichage seulement).
// Meme calcul que le robot spike : EMA 8 sur Close, bougies M5, decalage 1 ;
// echelle 0-100 sur fenetre glissante = 15 dernieres bougies M5 fermees + bougie en cours (CDC-203, comme MA8_WINDOW 15 du robot) ;
// niveau = 100 x (MA - plus bas) / (plus haut - plus bas), sans marge. Niveaux 9 et 90 traces, ligne jaune.
export type M5Bars = Record<string, [number, number, number, number, number][]>;

const MA8_WINDOW = 15; // ancien defaut M5, plus utilise pour la courbe SpikeCounter
// CDC-220 : fenetre MA 8 du robot SpikeCounter, 70 bougies M1 sur Boom, 60 sur Crash.
export function ma8WindowFor(sym: string): number {
  return sym.toUpperCase().includes("BOOM") ? 70 : 60;
}

// CDC-210 : parametre window optionnel (defaut 15 = /spikes SpikeCounter M5, inchange). La page principale (PI v1.02 M1) passe 90.
export function ma8Levels(bars: [number, number, number, number, number][], win: number = MA8_WINDOW): { t: number; lv: number }[] {
  const b = bars.slice(-400); // comme CopyClose(..., 400) du robot
  if (b.length < 2 * win + 10) return [];
  const alpha = 2 / 9;
  const ema: number[] = [b[0][4]];
  for (let i = 1; i < b.length; i++) ema.push(alpha * b[i][4] + (1 - alpha) * ema[i - 1]);
  const out: { t: number; lv: number }[] = [];
  for (let j = win + 1; j < b.length; j++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = j - win; k <= j; k++) {
      const v = ema[k - 1];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!(hi > lo)) continue;
    out.push({ t: b[j][0], lv: (100 * (ema[j - 1] - lo)) / (hi - lo) });
  }
  return out;
}

// CDC-202 : ronds verts sur les graphiques de Dalila a chaque signal MA 8 regle 3 etapes (Roland 23/12), affichage seulement.
// Meme regle et memes comparaisons que PEI_SpikeCounter_v100 (etat memorise sur les bougies cloturees) :
// CDC-204 (Roland 23/12 10:16) : nouveaux niveaux 79 (Boom) et 15 (Crash).
// Boom (vente)  : sous 90 (< 90) -> monte a 90 (>= 90) -> redescend a 89 (<= 89)
// Crash (achat) : au-dessus de 9 (> 9) -> touche 9 (<= 9) -> remonte a 10 (>= 10)
// Entre 89 et 90 (Boom, etat 2) et entre 9 et 10 (Crash, etat 2) : l'etat reste 2.
function ma8BoomStep(before: number, v: number): number {
  if (before === 0 && v < 90) return 1;
  if (before === 1 && v >= 90) return 2;
  if (before === 2 && v <= 89) return 1;
  return before;
}
function ma8CrashStep(before: number, v: number): number {
  if (before === 0 && v > 9) return 1;
  if (before === 1 && v <= 9) return 2;
  if (before === 2 && v >= 10) return 1;
  return before;
}
function ma8Step(boom: boolean, before: number, v: number): number {
  return boom ? ma8BoomStep(before, v) : ma8CrashStep(before, v);
}
function ma8Signal(boom: boolean, before: number, v: number): boolean {
  return boom ? before === 2 && v <= 89 : before === 2 && v >= 10;
}

// Etat rejoue sur tout l'historique des niveaux MA 8 disponibles (meme calcul 15 bougies M5 que le robot).
// Comme le robot : l'etat memorise ne change qu'a la cloture d'une bougie ; le signal est teste sur la bougie
// en cours a partir de l'etat d'avant cette bougie. Chaque point est donc teste comme s'il etait la bougie en cours.
export function ma8SignalTimes(sym: string, levels: { t: number; lv: number }[]): Set<number> {
  const boom = sym.startsWith("BOOM");
  const out = new Set<number>();
  let st = 0;
  let fired = false; // signal deja marque sur la bougie precedente (le robot ne rejoue pas le meme croisement)
  for (let i = 0; i < levels.length; i++) {
    const v = levels[i].lv;
    const sig = ma8Signal(boom, st, v);
    if (sig && !fired) out.add(levels[i].t);
    fired = sig;
    if (i < levels.length - 1) st = sig ? 1 : ma8Step(boom, st, v); // cloture de la bougie i
  }
  return out;
}

// Etat de la regle pour la bougie en cours (dernier point), pour le texte de statut.
export function ma8SeqState(sym: string, levels: { t: number; lv: number }[]): { signal: boolean; step: number } {
  const boom = sym.startsWith("BOOM");
  let st = 0;
  for (let i = 0; i < levels.length - 1; i++) {
    const v = levels[i].lv;
    st = ma8Signal(boom, st, v) ? 1 : ma8Step(boom, st, v);
  }
  const cur = levels[levels.length - 1].lv;
  const signal = ma8Signal(boom, st, cur);
  return { signal, step: signal ? 2 : ma8Step(boom, st, cur) };
}

// CDC-233 (Roland 27/12 23:36-23:42) : nouvelle entree SpikeCounter, copie de la logique meche du robot
// PEI_SpikeCounter_v100 (CheckWickEntry / WickFeedClosed), affichage seulement.
// Niveau MA 8 connu a la cloture de la bougie c = EMA 8 Close, echelle 0-100 sur ema[c-W .. c], W = 70 Boom / 60 Crash.
// Phase haute Boom = suite de bougies M1 cloturees dont ce niveau est >= 90 ; phase basse Crash = niveau <= 9.
// Boom : dans la phase haute, la premiere bougie cloturee qui fait le plus haut de la phase (high >= plus haut precedent)
//   et laisse une meche haute (high - max(open, close) > 0) donne une vente a l'ouverture de la bougie suivante.
// Crash : miroir (nouveau plus bas de la phase, meche basse min(open, close) - low > 0) -> achat a l'ouverture suivante.
// Renvoie les heures des bougies d'ENTREE (bougie qui suit la bougie a meche) et l'etat de la phase en cours.
// CDC-242 (Roland 28/12 01:27) : la meche ARME seulement le signal ; entree = vente a la redescente a 89 apres meche au pic
//   (bougie M1 cloturee suivante avec niveau MA 8 <= 89), achat a la remontee a 10 apres meche au creux (niveau MA 8 >= 10),
//   a l'ouverture de la bougie d'apres. Le signal arme survit a la fin de la phase ; il est abandonne si une nouvelle phase
//   commence avant la redescente a 89 / remontee a 10.
export type WickState = { entries: Set<number>; inPhase: boolean; taken: boolean; signalOnLastClosed: boolean; armed: boolean };
export function wickAnalyze(sym: string, bars: [number, number, number, number, number][]): WickState {
  const boom = sym.toUpperCase().includes("BOOM");
  const W = ma8WindowFor(sym);
  const b = bars.slice(-400); // meme historique que ma8Levels
  const entries = new Set<number>();
  const res: WickState = { entries, inPhase: false, taken: false, signalOnLastClosed: false, armed: false };
  if (b.length < 2 * W + 10) return res;
  const alpha = 2 / 9;
  const ema: number[] = [Number(b[0][4])];
  for (let i = 1; i < b.length; i++) ema.push(alpha * Number(b[i][4]) + (1 - alpha) * ema[i - 1]);
  let inPhase = false;
  let hasRun = false;
  let run = 0;
  let taken = false;
  let armed = false; // CDC-242
  const lastClosed = b.length - 2; // la derniere bougie recue est la bougie en cours
  for (let c = W; c <= lastClosed; c++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = c - W; k <= c; k++) {
      if (ema[k] < lo) lo = ema[k];
      if (ema[k] > hi) hi = ema[k];
    }
    const ok = hi > lo;
    const lvl = ok ? (100 * (ema[c] - lo)) / (hi - lo) : 0;
    const inzone = ok && (boom ? lvl >= 90 : lvl <= 9);
    let sig = false;
    if (!inzone) {
      inPhase = false;
      hasRun = false;
      taken = false;
    } else {
      if (!inPhase) {
        armed = false; // CDC-242 : nouvelle phase avant 89 / 10 : signal arme precedent abandonne
        inPhase = true;
        hasRun = false;
        taken = false;
      }
      const o = Number(b[c][1]);
      const h = Number(b[c][2]);
      const l = Number(b[c][3]);
      const cl = Number(b[c][4]);
      const newExt = boom ? !hasRun || h >= run : !hasRun || l <= run;
      run = !hasRun ? (boom ? h : l) : boom ? Math.max(run, h) : Math.min(run, l);
      hasRun = true;
      const w = boom ? h - Math.max(o, cl) : Math.min(o, cl) - l;
      if (newExt && w > 0 && !taken) {
        taken = true;
        sig = true;
      }
    }
    // CDC-242 : retour a 89 / 10 sur une bougie cloturee suivant la meche armee -> entree a l'ouverture de la bougie d'apres
    let entry = false;
    if (armed && ok && (boom ? lvl <= 89 : lvl >= 10)) {
      armed = false;
      entry = true;
      if (c + 1 < b.length) entries.add(Number(b[c + 1][0]));
    }
    if (sig) armed = true;
    if (c === lastClosed) res.signalOnLastClosed = entry;
  }
  res.inPhase = inPhase;
  res.taken = taken;
  res.armed = armed;
  return res;
}

export function Ma8Panel({ sym, bars }: { sym: string; bars: [number, number, number, number, number][] | undefined }) {
  const ma8Win = ma8WindowFor(sym);
  const levels = useMemo(() => ma8Levels(bars ?? [], ma8Win), [bars, ma8Win]);
  // CDC-233 : ronds verts = entree SpikeCounter 1 bougie apres le pic / le creux (regle meche)
  const signals = useMemo(() => wickAnalyze(sym, bars ?? []).entries, [sym, bars]);
  const W = 300;
  const H = 84;
  const padL = 4;
  const padR = 22;
  const padT = 6;
  const padB = 14;
  if (levels.length === 0) {
    return <div className="dalila-chart empty small muted">MA 8 : historique M1 pas encore reçu pour {label(sym)}</div>;
  }
  const shown = levels.slice(-60);
  const n = shown.length;
  const cw = (W - padL - padR) / n;
  const x = (i: number) => padL + i * cw + cw / 2;
  const y = (v: number) => padT + (1 - v / 100) * (H - padT - padB);
  const path = shown.map((p, i) => (i === 0 ? "M" : "L") + x(i).toFixed(1) + " " + y(p.lv).toFixed(1)).join(" ");
  const lastLv = shown[n - 1].lv;
  return (
    <div className="dalila-chart dalila-ma8">
      <svg viewBox={"0 0 " + W + " " + H} role="img" aria-label={"MA 8 échelle 0-100 " + label(sym)}>
        {[90, 9].map((lv) => (
          <g key={lv}>
            <line x1={padL} x2={W - padR} y1={y(lv)} y2={y(lv)} className="dalila-ma8-level" />
            <text x={W - padR + 3} y={y(lv) + (lv === 90 ? -1 : 6)} className="dalila-axis">{lv}</text>
          </g>
        ))}
        {/* CDC-233 : niveaux jaunes 89 / 10 (ancienne entree 90 -> 89 / 9 -> 10) retires : SpikeCounter entre sur la regle meche */}
        {[0, 50, 100].map((lv) => (
          <text key={lv} x={W - padR + 3} y={y(lv) + 2.5} className="dalila-axis">{lv}</text>
        ))}
        {shown.map((p, i) =>
          i % 12 === 0 ? (
            <text key={p.t} x={x(i)} y={H - 3} className="dalila-axis" textAnchor="middle">{hm(p.t)}</text>
          ) : null,
        )}
        <path d={path} className="dalila-ma8-line" />
        {shown.map((p, i) =>
          signals.has(p.t) ? (
            <g key={"sig" + p.t} className="dalila-ma8-signal">
              <line x1={x(i)} x2={x(i)} y1={padT - 3} y2={H - padB} className="dalila-signal-guide" />
              <circle cx={x(i)} cy={y(p.lv)} r="5.5" className="dalila-signal-ring" />
              <circle cx={x(i)} cy={y(p.lv)} r="1.4" className="dalila-signal-dot" />
            </g>
          ) : null,
        )}
      </svg>
      <div className="dalila-chart-legend small muted">
        <span className="dalila-signal-key">○ entrée SpikeCounter (Boom : vente à la redescente à 89 après mèche au pic, phase MA 8 ≥ 90 · Crash : achat à la remontée à 10 après mèche au creux, phase ≤ 9)</span> · MA 8 jaune (EMA 8, clôture, M1, décalage 1) · échelle 0-100 sur {ma8Win} bougies M1 fermées + bougie en cours · niveau actuel {lastLv.toFixed(1)}
      </div>
    </div>
  );
}

export function MiniCandles({
  sym,
  samples,
  bars,
  lastSpikeBarMs,
  nowMs,
  trades,
  ma8Bars,
}: {
  sym: string;
  samples: PriceSample[] | undefined;
  bars?: [number, number, number, number, number][];
  lastSpikeBarMs: number | null;
  nowMs: number;
  trades?: ChartTrade[]; // CDC-218 : trades SpikeCounter du compte selectionne
  ma8Bars?: [number, number, number, number, number][]; // CDC-220 : bougies M1 pour la MA 8
}) {
  const boom = sym.startsWith("BOOM");
  // CDC-201 : bougies M5 (PEI_Observer M1 agrege M5 par le pont) si recues, sinon prix releves agreges en M5
  const useBars = Boolean(bars && bars.length > 0);
  const allCandles = useMemo(() => {
    if (bars && bars.length > 0) {
      return bars
        .filter((b) => Array.isArray(b) && b.length >= 5 && Number(b[4]) > 0)
        .map((b) => ({ minute: Math.floor(Number(b[0]) / BAR_MS) * BAR_MS, o: Number(b[1]), h: Number(b[2]), l: Number(b[3]), c: Number(b[4]) }))
        .sort((a, b) => a.minute - b.minute);
    }
    return toCandles(samples);
  }, [samples, bars]);
  // EMA 8 sur la cloture, calculee sur tout l'historique M5 recu (avant la fenetre affichee)
  const emaByMin = useMemo(() => {
    const m = new Map<number, number>();
    if (allCandles.length === 0) return m;
    const alpha = 2 / 9;
    let e = allCandles[0].c;
    for (const c of allCandles) {
      e = alpha * c.c + (1 - alpha) * e;
      m.set(c.minute, e);
    }
    return m;
  }, [allCandles]);
  const candles = useMemo(() => allCandles.slice(-M5_SHOWN), [allCandles]);
  const signals = useMemo(() => {
    const src = ma8Bars && ma8Bars.length > 0 ? ma8Bars : [];
    const raw = wickAnalyze(sym, src).entries; // CDC-233 : entree SpikeCounter regle meche
    const mapped = new Set<number>();
    for (const ts of raw) mapped.add(Math.floor(ts / BAR_MS) * BAR_MS);
    return mapped;
  }, [sym, ma8Bars]);
  const W = 300;
  const H = 110;
  const padL = 4;
  const padR = 4;
  const padT = 8;
  const padB = 16;
  if (candles.length === 0) {
    return <div className="dalila-chart empty small muted">Pas de prix récents pour {label(sym)}</div>;
  }
  const first = candles[0].minute;
  const last = candles[candles.length - 1].minute;
  const slots = Math.max(1, Math.round((last - first) / BAR_MS) + 1);
  const shown = Math.max(slots, 4);
  const start = last - (shown - 1) * BAR_MS;
  const emaShown = candles.map((c) => emaByMin.get(c.minute)).filter((v): v is number => v !== undefined);
  const winEnd = last + BAR_MS;
  const tradeList = trades ?? [];
  const tradePx = tradePriceExtent(tradeList, BAR_MS, start, winEnd);
  const lo = Math.min(...candles.map((c) => c.l), ...emaShown, ...tradePx);
  const hi = Math.max(...candles.map((c) => c.h), ...emaShown, ...tradePx);
  const span = Math.max(hi - lo, 1);
  const y = (p: number) => padT + (1 - (p - lo) / span) * (H - padT - padB);
  const cw = (W - padL - padR) / shown;
  const x = (minute: number) => padL + ((minute - start) / BAR_MS) * cw + cw / 2;
  const curMinute = Math.floor(nowMs / BAR_MS) * BAR_MS;
  const lastSampleMs = samples && samples.length > 0 ? Date.parse(samples[samples.length - 1].t) || 0 : 0;
  const stale = useBars ? nowMs - (last + BAR_MS) > 5 * 60000 : nowMs - lastSampleMs > 3 * 60000;
  const byMin = new Map(candles.map((c) => [c.minute, c]));
  const spikeMarks: { minute: number; pts: number }[] = [];
  for (const c of candles) {
    if (c.minute >= curMinute) continue; // bougie en formation : pas encore un spike compte
    const pts = boom ? c.h - c.o : c.o - c.l;
    if (pts >= RULE_MIN_PTS) spikeMarks.push({ minute: c.minute, pts });
  }
  const lastSpikeMin = lastSpikeBarMs !== null ? Math.floor(lastSpikeBarMs / BAR_MS) * BAR_MS : null;
  return (
    <div className="dalila-chart">
      <svg viewBox={"0 0 " + W + " " + H} role="img" aria-label={"Bougies M5 " + label(sym)}>
        {Array.from({ length: shown }, (_, i) => start + i * BAR_MS)
          .map((mn) => (
            <g key={mn}>
              <line x1={x(mn)} x2={x(mn)} y1={padT} y2={H - padB} className="dalila-grid" />
              {Math.round(mn / 60000) % 10 === 0 ? (
                <text x={x(mn)} y={H - 4} className="dalila-axis" textAnchor="middle">{hm(mn)}</text>
              ) : null}
            </g>
          ))}
        {Array.from({ length: shown }, (_, i) => start + i * BAR_MS).map((mn, i) => {
          const c = byMin.get(mn);
          if (!c) {
            const prev = byMin.get(mn - BAR_MS);
            return prev ? null : <rect key={"g" + i} x={x(mn) - cw / 2} y={padT} width={cw} height={H - padT - padB} className="dalila-gap" />;
          }
          const up = c.c >= c.o;
          const top = y(Math.max(c.o, c.c));
          const bot = y(Math.min(c.o, c.c));
          const forming = mn >= curMinute;
          return (
            <g key={mn} className={(up ? "up" : "down") + (forming ? " forming" : "")}>
              <line x1={x(mn)} x2={x(mn)} y1={y(c.h)} y2={y(c.l)} className="wick" />
              <rect x={x(mn) - cw * 0.32} y={top} width={cw * 0.64} height={Math.max(1.2, bot - top)} className="body" />
            </g>
          );
        })}
        {(() => {
          const pts = candles
            .filter((c) => emaByMin.has(c.minute))
            .map((c) => x(c.minute).toFixed(1) + " " + y(emaByMin.get(c.minute)!).toFixed(1));
          return pts.length > 1 ? <path d={"M" + pts.join(" L")} className="dalila-ma8-price" /> : null;
        })()}
        {spikeMarks.map((s) => {
          const c = byMin.get(s.minute)!;
          const yy = boom ? y(c.h) : y(c.l);
          return (
            <g key={"s" + s.minute}>
              <path
                d={boom ? "M" + x(s.minute) + " " + (yy - 6) + " l4 5 l-8 0 z" : "M" + x(s.minute) + " " + (yy + 6) + " l4 -5 l-8 0 z"}
                className="dalila-spike"
              />
            </g>
          );
        })}
        {lastSpikeMin !== null && lastSpikeMin >= start && lastSpikeMin <= last && (
          <line x1={x(lastSpikeMin)} x2={x(lastSpikeMin)} y1={padT - 4} y2={H - padB} className="dalila-lastspike" />
        )}
        {candles
          .filter((c) => signals.has(c.minute) && c.minute >= start)
          .map((c) => (
            <g key={"sig" + c.minute} className="dalila-ma8-signal">
              <line x1={x(c.minute)} x2={x(c.minute)} y1={padT - 5} y2={H - padB} className="dalila-signal-guide" />
              <circle cx={x(c.minute)} cy={y(c.c)} r="6" className="dalila-signal-ring" />
            </g>
          ))}
        {/* CDC-218 : point bleu = entree reelle, point rouge = fermeture reelle des trades SpikeCounter */}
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
          radius={3.4}
        />
      </svg>
      <div className="dalila-chart-legend small muted">
        <span className="dalila-signal-key">○ entrée SpikeCounter (Boom : vente à la redescente à 89 après mèche au pic · Crash : achat à la remontée à 10 après mèche au creux)</span> · Bougies M5 · <span className="dalila-ma8-key">— MA 8</span> (EMA 8, clôture M5) · {hm(first)} → {hm(last)} · ▲ spike ≥ {RULE_MIN_PTS} pts vu sur le graphique · ┊ dernier spike du robot
        <TradeDotsLegend />
        {stale ? " · prix non à jour" : ""}
      </div>
    </div>
  );
}

function RobotHead({ tone, look }: { tone: Tone; look: number }) {
  // look : -1 gauche, 0 centre, 1 droite ; les yeux balaient en continu (animation CSS)
  const dx = look * 3;
  return (
    <svg className={"dalila-head tone-" + tone} viewBox="0 0 120 120" role="img" aria-label="Dalila, robot de validation">
      <line x1="60" y1="8" x2="60" y2="24" className="antenna" />
      <circle cx="60" cy="7" r="4.5" className="antenna-tip" />
      <rect x="8" y="46" width="10" height="24" rx="4" className="ear" />
      <rect x="102" y="46" width="10" height="24" rx="4" className="ear" />
      <rect x="18" y="24" width="84" height="76" rx="20" className="skull" />
      <rect x="27" y="38" width="66" height="36" rx="12" className="visor" />
      <g className="eyes" style={{ transform: "translateX(" + dx + "px)" }}>
        <g className="eye-scan">
          <g className="eye-blink">
            <ellipse cx="46" cy="56" rx="9" ry="10" className="eye" />
            <circle cx="48" cy="54" r="3.2" className="pupil" />
          </g>
          <g className="eye-blink">
            <ellipse cx="74" cy="56" rx="9" ry="10" className="eye" />
            <circle cx="76" cy="54" r="3.2" className="pupil" />
          </g>
        </g>
      </g>
      <rect x="44" y="82" width="32" height="6" rx="3" className="mouth" />
      <circle cx="33" cy="86" r="3" className="cheek" />
      <circle cx="87" cy="86" r="3" className="cheek" />
      <text x="60" y="114" textAnchor="middle" className="dalila-name">Dalila</text>
    </svg>
  );
}

export default function DalilaPanel({
  markets,
  prices,
  m5bars,
  m1bars,
  nowMs,
  accountLabel,
  tradesBySymbol,
}: {
  markets: DalilaMarket[];
  prices: PriceSamples | null | undefined;
  m5bars?: M5Bars | null;
  m1bars?: M5Bars | null;
  nowMs: number;
  accountLabel: string;
  tradesBySymbol?: Record<string, ChartTrade[]> | null; // CDC-218
}) {
  const bySymbol = useMemo(() => new Map(markets.map((m) => [m.symbol, m])), [markets]);
  const verdicts = useMemo(() => DALILA_MARKETS.map((s) => validateMarket(s, bySymbol.get(s), nowMs, m1bars?.[s])), [bySymbol, nowMs, m1bars]);

  // Regard : Dalila passe d'un marche a l'autre toutes les 4 s
  const [focus, setFocus] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setFocus((f) => (f + 1) % DALILA_MARKETS.length), 4000);
    return () => clearInterval(t);
  }, []);

  // Voix
  const [voiceOn, setVoiceOn] = useState(false);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef<string[]>([]);
  const busyRef = useRef(false);
  const lastKeyRef = useRef<Record<string, string>>({});
  const verdictsRef = useRef(verdicts);
  verdictsRef.current = verdicts;

  const playNext = useCallback(() => {
    const text = queueRef.current.shift();
    if (!text) {
      busyRef.current = false;
      setSpeaking(null);
      return;
    }
    busyRef.current = true;
    setSpeaking(text);
    const audio = audioRef.current ?? new Audio();
    audioRef.current = audio;
    audio.src = "/api/audio-briefing?text=" + encodeURIComponent(text);
    audio.onended = () => playNext();
    audio.onerror = () => playNext();
    audio.play().catch(() => {
      busyRef.current = false;
      setSpeaking(null);
      queueRef.current = [];
    });
  }, []);

  const say = useCallback(
    (texts: string[]) => {
      queueRef.current.push(...texts);
      if (queueRef.current.length > 6) queueRef.current = queueRef.current.slice(-6);
      if (!busyRef.current) playNext();
    },
    [playNext],
  );

  // Annonce en temps reel : quand l'etat d'un marche change (nouveau spike, attente, validation, blocage)
  useEffect(() => {
    if (!voiceOn) return;
    const changed: string[] = [];
    for (const v of verdicts) {
      const prev = lastKeyRef.current[v.symbol];
      if (prev !== undefined && prev !== v.key) changed.push(v.speech);
      lastKeyRef.current[v.symbol] = v.key;
    }
    if (changed.length) say(changed);
  }, [verdicts, voiceOn, say]);

  const toggleVoice = useCallback(() => {
    if (voiceOn) {
      setVoiceOn(false);
      queueRef.current = [];
      audioRef.current?.pause();
      busyRef.current = false;
      setSpeaking(null);
      return;
    }
    setVoiceOn(true);
    lastKeyRef.current = Object.fromEntries(verdictsRef.current.map((v) => [v.symbol, v.key]));
    // Le clic est le geste utilisateur qui autorise le son dans le navigateur
    say(["Dalila activée. J'observe les bougies et les spikes des quatre marchés.", ...verdictsRef.current.map((v) => v.speech)]);
  }, [voiceOn, say]);

  const overall: Tone = verdicts.some((v) => v.tone === "ok")
    ? "ok"
    : verdicts.some((v) => v.tone === "wait")
      ? "wait"
      : verdicts.some((v) => v.tone === "block")
        ? "block"
        : "watch";
  const look = focus === 0 || focus === 2 ? -1 : 1;

  return (
    <section className="dalila" aria-label="Dalila, validation des entrées du robot spike">
      <div className="dalila-top">
        <RobotHead tone={overall} look={look} />
        <div className="dalila-info">
          <div className="dalila-title">
            <strong>Dalila</strong> <span className="muted small">· robot de validation · compte {accountLabel} · regarde {label(DALILA_MARKETS[focus])}</span>
          </div>
          <ul className="dalila-verdicts">
            {verdicts.map((v, i) => (
              <li key={v.symbol} className={"tone-" + v.tone + (i === focus ? " focus" : "")}>
                <span className="sym">{label(v.symbol)}</span>
                <span className="verdict">{v.title}</span>
              </li>
            ))}
          </ul>
          <div className="dalila-voice">
            <button type="button" className={"chip" + (voiceOn ? " active" : "")} onClick={toggleVoice} aria-pressed={voiceOn}>
              {voiceOn ? "🔊 Voix de Dalila : activée" : "🔈 Activer la voix de Dalila"}
            </button>
            <button
              type="button"
              className="chip"
              onClick={() => {
                if (!voiceOn) setVoiceOn(true);
                lastKeyRef.current = Object.fromEntries(verdictsRef.current.map((v) => [v.symbol, v.key]));
                say(verdictsRef.current.map((v) => v.speech));
              }}
            >
              Dire l'état des 4 marchés
            </button>
          </div>
          <p className="muted small dalila-said" aria-live="polite">
            {speaking ? "Dalila dit : " + speaking : voiceOn ? "Dalila parle à chaque changement d'état d'un marché." : "La voix démarre seulement après un appui sur le bouton (les navigateurs bloquent le son automatique)."}
          </p>
        </div>
      </div>

      <div className="dalila-charts">
        {DALILA_MARKETS.map((sym) => {
          const m = bySymbol.get(sym);
          const v = verdicts.find((x) => x.symbol === sym)!;
          const lastBar = num(m?.last_spike_bar_epoch_ms);
          return (
            <article key={sym} className={"dalila-market " + (sym.startsWith("BOOM") ? "boom" : "crash")}>
              <header>
                <strong>{label(sym)}</strong>
                <span className={"dalila-badge tone-" + v.tone}>{v.title}</span>
              </header>
              <MiniCandles sym={sym} samples={prices?.[sym]} bars={m5bars?.[sym]} ma8Bars={m1bars?.[sym]} lastSpikeBarMs={lastBar} nowMs={nowMs} trades={tradesBySymbol?.[sym]} />
              <Ma8Panel sym={sym} bars={m1bars?.[sym]} />
              <ul className="dalila-checks">
                {v.checks.map((c) => (
                  <li key={c.label} className={"chk-" + c.state}>
                    <span className="ico">{c.state === "ok" ? "✓" : c.state === "ko" ? "✗" : c.state === "wait" ? "…" : "·"}</span>
                    <span className="lbl">{c.label}</span>
                    <span className="txt">{c.text}</span>
                  </li>
                ))}
              </ul>
              {v.action && <p className="small muted dalila-action">Robot : {v.action}</p>}
            </article>
          );
        })}
      </div>
      <p className="muted small">
        Cette page affiche seulement : elle ne passe aucun ordre et ne change aucun réglage. Depuis le 21/12 07:19, l'entrée suit la MA 8. La MA 8 est l'exponentielle période 8 sur la clôture M1, décalage 1, mise à l'échelle de 0 à 100 sur les 70 dernières bougies M1 fermées sur Boom, 60 sur Crash, plus la bougie en cours. SpikeCounter : sur Boom, dans la phase MA 8 ≥ 90, la première bougie qui fait le plus haut de la phase et clôture avec une mèche haute arme seulement le signal ; la vente se fait à la redescente à 89 après mèche au pic, quand une bougie M1 fermée suivante a la MA 8 à 89 ou moins, à l'ouverture de la bougie d'après. Sur Crash, dans la phase MA 8 ≤ 9, la première bougie qui fait le plus bas de la phase et clôture avec une mèche basse arme seulement le signal ; l'achat se fait à la remontée à 10 après mèche au creux, quand une bougie M1 fermée suivante a la MA 8 à 10 ou plus, à l'ouverture de la bougie d'après. Le spike ne décide plus l'entrée. Graphiques : bougies M5 de PEI_Observer (60 dernières bougies M5), avec la MA 8 (EMA 8 sur la clôture M5) tracée sur les bougies ; un spike très bref peut y être plus petit qu'en réel.
      </p>
    </section>
  );
}
