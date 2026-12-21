// CDC-182 : Dalila, robot de validation visuel du compteur de spikes (affichage seulement).
// Dalila ne passe aucun ordre et ne modifie aucun reglage : elle lit les champs de statut
// publies par le robot spike (PEI_SpikeCounter) et montre, pour chaque marche, si tout est OK
// pour qu'un trade rentre, selon les regles actuelles :
// - spike compte seulement sur bougie M5 fermee (Roland 20/12 18:56)
// - apres la cloture du spike, attente que la bougie M5 suivante revienne clairement depuis son extreme, avant sa cloture (test bougie claire, Roland 20/12 20:07)
// - combinaison spike + MA 8 sur echelle 0-100 des 50 dernieres bougies M5 fermees + bougie en cours (Roland 20/12 23:14 et 23:29) : Crash achat touche 10 par le bas ; Boom vente au-dessus de 80 puis retour sous 80 ; MACD non utilise
// - filtre d'entree : strictement plus de 265 pts sur BOOM_100 et CRASH_100, strictement plus de 360 pts sur BOOM_200 et CRASH_200 (Roland 20/12 19:02)
// - ecart d'au moins 2 bougies entre spikes
// - seuil 100 points
// - apres un spike de reference, 14 minutes d'attente ; un spike dans la fenetre n'entre pas et ne relance pas le compteur
// - vente sur Boom, achat sur Crash
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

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

export function validateMarket(sym: string, m: DalilaMarket | undefined, nowMs: number): Verdict {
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
      speech: "Dalila, " + name + " : je n'ai pas encore les données du robot spike.",
      key: "off",
    };
  }
  const checks: Check[] = [];
  const action = m.derniere_action ? String(m.derniere_action) : null;
  const act = (action ?? "").toLowerCase();

  // Sens
  const dirRaw = String(m.direction ?? "").toUpperCase();
  const dir = dirRaw.includes("BUY") || dirRaw.includes("ACHAT") ? "ACHAT" : dirRaw.includes("SELL") || dirRaw.includes("VENTE") ? "VENTE" : null;
  const dirOk = dir === null || dir === wantDir;
  checks.push({ label: "Sens", state: dirOk ? "ok" : "ko", text: wantDir + (boom ? " sur Boom" : " sur Crash") + (dirOk ? "" : " (robot : " + dir + ")") });

  // Seuil 100 points sur le dernier spike (compte seulement sur bougie cloturee)
  const minPts = num(m.spike_min_pts) ?? RULE_MIN_PTS;
  const lastPts = num(m.last_spike_pts);
  const lastTime = m.last_spike_time_reu && m.last_spike_time_reu !== "0" ? m.last_spike_time_reu : null;
  const ptsOk = lastPts !== null && lastPts >= minPts;
  checks.push({
    label: "Spike ≥ " + minPts + " pts, bougie M5 fermée",
    state: lastPts === null ? "na" : ptsOk ? "ok" : "ko",
    text: lastPts === null ? "aucun spike" : "dernier spike " + lastPts + " pts" + (lastTime ? " à " + lastTime : ""),
  });

  const delay = num(m.entry_delay_candles_after_close) ?? RULE_DELAY_CANDLES;
  const pending = num(m.pending_delayed_entries) ?? 0;
  const after = num(m.pending_oldest_closed_candles_after);
  const minGap = num(m.min_candles_between_spikes) ?? RULE_GAP;
  // Le message du robot ne concerne le spike en attente que s'il parle de l'attente des 3 bougies ;
  // sinon c'est la decision d'un spike precedent.
  const pendingMsg = pending > 0 && /attente de \d+ bougies/.test(act);
  const blocked14 = pending > 0 ? pendingMsg && /moins de \d+ min apres le spike de reference/.test(act) : /moins de \d+ min apres le spike de reference/.test(act);
  const gapPend = pendingMsg ? /\(ecart (\d+) bougies\)/.exec(act) : null;
  const pendingGapKo = gapPend !== null && Number(gapPend[1]) < minGap;

  // Ecart d'au moins 2 bougies : le robot ecrit lui-meme le refus "< 2"
  const gapRefused = /bougies du precedent \(<\s*(\d+)\)/.exec(act);
  checks.push({
    label: "Écart ≥ " + minGap + " bougies M5",
    state: gapRefused || pendingGapKo ? "ko" : "ok",
    text: pendingGapKo ? "spike en attente à " + gapPend![1] + " bougie(s) du précédent" : gapRefused ? "dernier spike trop proche du précédent" : "pas de refus d'écart",
  });

  // Entree juste apres la cloture de la bougie M5 du spike (delay = 0) ; si un delai en bougies etait regle, on l'affiche
  let delayState: Check["state"];
  let delayText: string;
  if (pending > 0) {
    delayState = after !== null && after >= delay ? "ok" : "wait";
    delayText = delay === 0 ? "bougie M5 du spike fermée, attente du retour clair de la bougie M5 suivante" : (after ?? 0) + " / " + delay + " bougies fermées après le spike";
  } else {
    delayState = "na";
    delayText = "aucun spike en attente d'entrée";
  }
  checks.push({ label: delay === 0 ? "Retour clair de la bougie M5 suivante, avant sa clôture" : delay + " bougies fermées après le spike", state: delayState, text: delayText });

  // Fenetre de 14 minutes apres le spike de reference
  const win = num(m.after_spike_delay_min) ?? RULE_WINDOW_MIN;
  const refMs = srvToMs(m.ref_spike_bar_srv);
  const nextMs = srvToMs(m.next_spike_allowed_from_srv) ?? (refMs !== null ? refMs + win * 60000 : null);
  const inWindow = nextMs !== null && nowMs < nextMs;
  checks.push({
    label: win + " min après le spike de référence",
    state: blocked14 && pending > 0 ? "ko" : inWindow ? "wait" : "ok",
    text:
      (refMs !== null ? "référence " + hm(refMs) : "pas de référence") +
      (nextMs !== null ? (inWindow ? " · nouveau spike possible dès " + hm(nextMs) : " · fenêtre terminée") : "") +
      (blocked14 && pending === 0 ? " · dernier spike refusé (dans la fenêtre)" : ""),
  });

  // Trading autorise sur ce marche
  const tradingOn = String(m.trading_enabled) === "1" || (m.trading_enabled as unknown) === true;
  checks.push({ label: "Trading du robot", state: tradingOn ? "ok" : "ko", text: tradingOn ? "actif" : "désactivé (affichage seul)" });

  // Verdict global
  let tone: Tone = "watch";
  let title = "En observation";
  let why = "";
  const entered = /(vente|achat) spike #\d+.*-> ok/.test(act);
  if (!dirOk) {
    tone = "block";
    title = "Bloqué : sens inattendu";
  } else if (!tradingOn) {
    tone = "block";
    title = "Bloqué : trading désactivé";
  } else if (pending > 0) {
    if (pendingGapKo) {
      tone = "block";
      title = "Bloqué : écart de moins de " + minGap + " bougies";
      why = delay === 0 ? "il ne rentrera pas" : "il attend " + delay + " bougies fermées mais ne rentrera pas";
    } else if (blocked14) {
      tone = "block";
      title = "Bloqué : spike dans les " + win + " min après la référence";
      why = delay === 0 ? "il ne rentrera pas" : "il attend " + delay + " bougies fermées mais ne rentrera pas";
    } else if (after !== null && after < delay) {
      tone = "wait";
      title = delay === 0 ? "En attente : retour clair de la bougie M5 suivante" : "En attente : " + after + " / " + delay + " bougies fermées";
    } else {
      tone = "wait";
      title = "Spike en attente de vérification";
    }
  } else if (entered) {
    tone = "ok";
    title = "Validé : entrée " + wantDir + " envoyée";
  } else if (gapRefused) {
    tone = "block";
    title = "Bloqué : écart de moins de " + minGap + " bougies";
  } else if (blocked14) {
    tone = "block";
    title = "Bloqué : moins de " + win + " min après la référence";
  } else if (/trading desactive|non autorise|echec/.test(act)) {
    tone = "block";
    title = "Bloqué : " + (action ?? "");
  } else {
    tone = "watch";
    title = inWindow ? "En observation : fenêtre de " + win + " min en cours" : "En observation : prêt pour un nouveau spike";
  }

  const parts: string[] = ["Dalila, " + name + "."];
  if (lastPts !== null) parts.push("Dernier spike " + Math.round(lastPts) + " points" + (lastTime ? " à " + lastTime.replace(":", " heures ") : "") + ".");
  if (tone === "ok") parts.push("Je valide : l'entrée " + wantDir.toLowerCase() + " a été envoyée.");
  else if (tone === "wait") parts.push("J'attends : " + title.replace(/^En attente : /, "") + ".");
  else if (tone === "block") parts.push("Je bloque : " + title.replace(/^Bloqué : /, "") + (why ? ", " + why : "") + ".");
  else if (inWindow && nextMs !== null) parts.push("J'observe. La fenêtre de " + win + " minutes court jusqu'à " + hSpoken(nextMs) + ".");
  else parts.push("J'observe. Un nouveau spike peut déclencher une entrée, en " + wantDir.toLowerCase() + ".");

  return {
    symbol: sym,
    tone,
    title,
    checks,
    action,
    speech: parts.join(" "),
    key: tone + "|" + title + "|" + (pending > 0 ? "p" + (after ?? 0) : "") + "|" + (lastTime ?? ""),
  };
}

// CDC-186 : graphiques en bougies M5 (Roland 20/12 18:59)
const BAR_MS = 5 * 60000;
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
// echelle 0-100 sur fenetre glissante = 50 dernieres bougies M5 fermees + bougie en cours ;
// niveau = 100 x (MA - plus bas) / (plus haut - plus bas), sans marge. Niveaux 10 et 80 traces, ligne jaune.
export type M5Bars = Record<string, [number, number, number, number, number][]>;

export function ma8Levels(bars: [number, number, number, number, number][]): { t: number; lv: number }[] {
  const b = bars.slice(-400); // comme CopyClose(..., 400) du robot
  if (b.length < 112) return [];
  const alpha = 2 / 9;
  const ema: number[] = [b[0][4]];
  for (let i = 1; i < b.length; i++) ema.push(alpha * b[i][4] + (1 - alpha) * ema[i - 1]);
  const out: { t: number; lv: number }[] = [];
  for (let j = 51; j < b.length; j++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let k = j - 50; k <= j; k++) {
      const v = ema[k - 1];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (!(hi > lo)) continue;
    out.push({ t: b[j][0], lv: (100 * (ema[j - 1] - lo)) / (hi - lo) });
  }
  return out;
}

export function Ma8Panel({ sym, bars }: { sym: string; bars: [number, number, number, number, number][] | undefined }) {
  const levels = useMemo(() => ma8Levels(bars ?? []), [bars]);
  const W = 300;
  const H = 84;
  const padL = 4;
  const padR = 22;
  const padT = 6;
  const padB = 14;
  if (levels.length === 0) {
    return <div className="dalila-chart empty small muted">MA 8 : historique M5 pas encore reçu pour {label(sym)}</div>;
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
        {[80, 10].map((lv) => (
          <g key={lv}>
            <line x1={padL} x2={W - padR} y1={y(lv)} y2={y(lv)} className="dalila-ma8-level" />
            <text x={W - padR + 3} y={y(lv) + 2.5} className="dalila-axis">{lv}</text>
          </g>
        ))}
        {[0, 50, 100].map((lv) => (
          <text key={lv} x={W - padR + 3} y={y(lv) + 2.5} className="dalila-axis">{lv}</text>
        ))}
        {shown.map((p, i) =>
          i % 12 === 0 ? (
            <text key={p.t} x={x(i)} y={H - 3} className="dalila-axis" textAnchor="middle">{hm(p.t)}</text>
          ) : null,
        )}
        <path d={path} className="dalila-ma8-line" />
      </svg>
      <div className="dalila-chart-legend small muted">
        MA 8 jaune (EMA 8, clôture, M5, décalage 1) · échelle 0-100 sur 50 bougies M5 fermées + bougie en cours · niveau actuel {lastLv.toFixed(1)}
      </div>
    </div>
  );
}

export function MiniCandles({
  sym,
  samples,
  lastSpikeBarMs,
  nowMs,
}: {
  sym: string;
  samples: PriceSample[] | undefined;
  lastSpikeBarMs: number | null;
  nowMs: number;
}) {
  const boom = sym.startsWith("BOOM");
  const candles = useMemo(() => toCandles(samples), [samples]);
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
  const lo = Math.min(...candles.map((c) => c.l));
  const hi = Math.max(...candles.map((c) => c.h));
  const span = Math.max(hi - lo, 1);
  const y = (p: number) => padT + (1 - (p - lo) / span) * (H - padT - padB);
  const cw = (W - padL - padR) / shown;
  const x = (minute: number) => padL + ((minute - start) / BAR_MS) * cw + cw / 2;
  const curMinute = Math.floor(nowMs / BAR_MS) * BAR_MS;
  const stale = nowMs - (Date.parse(samples![samples!.length - 1].t) || 0) > 3 * 60000;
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
              <text x={x(mn)} y={H - 4} className="dalila-axis" textAnchor="middle">{hm(mn)}</text>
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
      </svg>
      <div className="dalila-chart-legend small muted">
        {hm(first)} → {hm(last)} · ▲ spike ≥ {RULE_MIN_PTS} pts vu sur le graphique · ┊ dernier spike du robot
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
  nowMs,
  accountLabel,
}: {
  markets: DalilaMarket[];
  prices: PriceSamples | null | undefined;
  m5bars?: M5Bars | null;
  nowMs: number;
  accountLabel: string;
}) {
  const bySymbol = useMemo(() => new Map(markets.map((m) => [m.symbol, m])), [markets]);
  const verdicts = useMemo(() => DALILA_MARKETS.map((s) => validateMarket(s, bySymbol.get(s), nowMs)), [bySymbol, nowMs]);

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
              <MiniCandles sym={sym} samples={prices?.[sym]} lastSpikeBarMs={lastBar} nowMs={nowMs} />
              <Ma8Panel sym={sym} bars={m5bars?.[sym]} />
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
              {m?.dalila_decision !== undefined && (() => {
                const dec = String(m.dalila_decision);
                const n = num(m.dalila_spike_num);
                const bar = srvToMs(m.dalila_spike_bar_srv);
                const why = m.dalila_reason ? String(m.dalila_reason) : "";
                const txt =
                  dec === "valide"
                    ? "Dalila dans le robot : entrée VALIDÉE" + (n ? " (spike #" + n + (bar !== null ? ", " + hm(bar) : "") + ")" : "")
                    : dec === "bloque"
                      ? "Dalila dans le robot : entrée BLOQUÉE" + (n ? " (spike #" + n + (bar !== null ? ", " + hm(bar) : "") + ")" : "")
                      : "Dalila dans le robot : pas encore de décision depuis le démarrage";
                return (
                  <p className={"small dalila-decision dec-" + dec}>
                    {txt}
                    {why && dec !== "aucune" ? " · " + why : ""}
                  </p>
                );
              })()}
            </article>
          );
        })}
      </div>
      <p className="muted small">
        La validation de Dalila se fait dans le robot spike, juste avant l'envoi de l'ordre : si elle bloque, aucun ordre n'est envoyé ; si elle valide, le robot spike envoie un seul ordre. Cette page affiche seulement : elle ne passe aucun ordre et ne change aucun réglage. Règles suivies : spike compté sur bougie M5 fermée, puis, pendant la bougie M5 suivante seulement, entrée dès que le prix cesse de prolonger le spike, sans attendre qu'il repasse l'ouverture (Roland 21/12 07:08). Pour une vente Boom, le bid doit d'abord monter au-dessus de l'ouverture de cette bougie, puis l'entrée se fait dès que le bid redescend depuis son plus haut. Pour un achat Crash, l'ask doit d'abord descendre sous l'ouverture, puis l'entrée se fait dès que l'ask remonte depuis son plus bas. Le premier mouvement doit toujours partir dans le sens du spike. Écart d'au moins 2 bougies M5, seuil 100 points, filtre d'entrée strictement au-dessus de 265 points sur BOOM 100 et CRASH 100 et strictement au-dessus de 360 points sur BOOM 200 et CRASH 200, 14 minutes après le spike de référence (un spike dans la fenêtre n'entre pas et ne relance pas le compteur), vente sur Boom, achat sur Crash. Combinaison spike + MA 8 (Roland 20/12 23:14, fenêtre de 50 bougies M5 fixée à 23:29) : le spike reste le signal, avec toutes ses règles, dont le retournement depuis l'extrême de la bougie M5 suivante, avec l'ordre du premier mouvement. En plus, la MA 8 (exponentielle, période 8, clôture, décalage 1, bougies M5) doit confirmer. Elle est mise à l'échelle de 0 à 100 sur une fenêtre glissante : les 50 dernières bougies M5 fermées plus la bougie M5 en cours, 0 au plus bas de la MA 8 sur cette fenêtre, 100 au plus haut. Pour un achat Crash, la MA 8 doit toucher le niveau 10 par le bas : être passée sous 10, puis revenir à 10 ou au-dessus. Pour une vente Boom, la MA 8 doit être montée au-dessus de 80, puis être repassée sous 80, et être encore sous 80. Les deux conditions doivent être vraies pendant la bougie M5 suivante, sinon pas d'entrée. Le MACD ne compte pas.
        Graphiques : bougies M5 reconstruites à partir des prix relevés par le pont environ toutes les 9 secondes (environ 20 dernières minutes) ; un spike très bref peut y être plus petit qu'en réel.
      </p>
    </section>
  );
}
