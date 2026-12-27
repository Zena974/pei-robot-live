"use client";

import { PausePlayControl } from "@/components/PausePlayControl";
import { SpikeLotControl } from "@/components/SpikeLotControl";
import { useCallback, useEffect, useState } from "react";
import DalilaPanel, { type DalilaMarket, type PriceSamples, type M5Bars } from "./dalila";
import { tradesFor, type ChartTradesByAccount } from "@/components/TradeDots";
import { SpidermanSpikeBilan, type SpikeEntryBilan } from "@/components/SpidermanV1";

type SpikeMarket = {
  symbol: string;
  disponible?: boolean;
  date_reunion?: string;
  heure_reunion?: string;
  direction?: string;
  spikes_today?: number | string;
  target_spikes?: number | string;
  last_spike_time_reu?: string;
  last_spike_pts?: number | string;
  last_spike_epoch_ms?: number | string | null;
  trade_taken_today?: number | string | boolean;
  last_trade_ticket?: string | number;
  lot?: number | string;
  tp_pts?: number | string;
  sl_pts?: number | string;
  open_positions?: number | string;
  connecte?: number | string;
  fichier_maj?: string;
  erreur?: string;
  trading_enabled?: number | string | boolean;
};

type AccountSnap = {
  balance?: number | string | null;
  equity?: number | string | null;
  floating?: number | string | null;
  currency?: string | null;
  openPositions?: number | string | null;
};

type SpikeBlock = { markets?: SpikeMarket[]; lu_a?: string } | null;

type AccountEntry = {
  accountId?: string;
  updatedAt?: string | null;
  account?: AccountSnap | null;
  spike_counters?: SpikeBlock;
};

const ACCOUNTS = ["6736239", "6002856", "6039575", "6695631", "6778180"] as const; // CDC-224
type AccountId = (typeof ACCOUNTS)[number];
const FALLBACK_LOT: Record<AccountId, number> = { "6736239": 0.03, "6002856": 5, "6039575": 75, "6695631": 0.03, "6778180": 0.01 };
// CDC-171 : comptes marques "En pause" sur la page seulement (aucun effet sur MT5)
// CDC-194 : 6736239 n'est plus marque en pause ; la page affiche "Actif" (affichage seulement, Roland 21/12)
const PAUSED_ACCOUNTS: readonly string[] = [];

const ORDER = ["BOOM_100", "BOOM_200", "CRASH_100", "CRASH_200"] as const;
const REF: Record<string, { direction: "VENTE" | "ACHAT"; target: number }> = {
  BOOM_100: { direction: "VENTE", target: 103 },
  BOOM_200: { direction: "VENTE", target: 161 },
  CRASH_100: { direction: "ACHAT", target: 104 },
  CRASH_200: { direction: "ACHAT", target: 163 },
};

function num(v: unknown): number | null {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function reunionNow(nowMs: number): Date {
  return new Date(nowMs + 4 * 3600 * 1000);
}

function countdown(nowMs: number): string {
  const r = reunionNow(nowMs);
  const elapsed = ((r.getUTCHours() * 60 + r.getUTCMinutes()) * 60 + r.getUTCSeconds());
  let left = 24 * 3600 - elapsed;
  if (left <= 0) left += 24 * 3600;
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  return [h, m, s].map((x) => String(x).padStart(2, "0")).join(":");
}

function clock(nowMs: number): string {
  const r = reunionNow(nowMs);
  return [r.getUTCHours(), r.getUTCMinutes(), r.getUTCSeconds()].map((x) => String(x).padStart(2, "0")).join(":");
}

function dateReu(nowMs: number): string {
  const r = reunionNow(nowMs);
  return [String(r.getUTCDate()).padStart(2, "0"), String(r.getUTCMonth() + 1).padStart(2, "0"), r.getUTCFullYear()].join("/");
}

function fmtElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? String(h).padStart(2, "0") + ":" + mm + ":" + ss : mm + ":" + ss;
}

// Repli si le pont n'envoie pas encore last_spike_epoch_ms : ouverture de la bougie M1 (heure Reunion UTC+4)
function fallbackEpoch(m: SpikeMarket | undefined): number | null {
  const t = String(m?.last_spike_time_reu ?? "");
  const d = String(m?.date_reunion ?? "");
  if (!/^\d{1,2}:\d{2}/.test(t) || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const [hh, mi] = t.split(":").map(Number);
  const ms = Date.parse(d + "T" + String(hh).padStart(2, "0") + ":" + String(mi).padStart(2, "0") + ":00+04:00");
  return Number.isFinite(ms) ? ms : null;
}

function fmtLot(v: unknown, fallback = 0.03): string {
  const n = num(v);
  return (n ?? fallback).toFixed(2).replace(".", ",");
}

function lotLabel(v: number): string {
  const txt = v.toFixed(2).replace(".", ",");
  return txt + (v >= 2 ? " lots" : " lot");
}

export type SpikesInitial = {
  updatedAt: string | null;
  spike_counters: { markets?: SpikeMarket[]; lu_a?: string | null; entry_bilan?: SpikeEntryBilan } | null;
  account?: AccountSnap | null;
  accounts?: Record<string, AccountEntry> | null;
  price_samples?: PriceSamples | null;
  m5_bars?: M5Bars | null;
  m1_bars?: M5Bars | null;
};

export default function SpikesPage({ initial = null, renderedAt }: { initial?: SpikesInitial | null; renderedAt: number }) {
  // Les valeurs de depart viennent du rendu serveur (donnees live au moment de la requete)
  const [markets, setMarkets] = useState<SpikeMarket[]>(initial?.spike_counters?.markets ?? []);
  const [updatedAt, setUpdatedAt] = useState<string | null>(initial?.updatedAt ?? null);
  const [readAt, setReadAt] = useState<string | null>(initial?.spike_counters?.lu_a ?? null);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<AccountSnap | null>(initial?.account ?? null);
  const [accounts, setAccounts] = useState<Record<string, AccountEntry> | null>(initial?.accounts ?? null);
  const [selected, setSelected] = useState<AccountId>("6736239");
  // Horloge calee sur l'heure du rendu serveur puis sur l'heure reelle du telephone :
  // le premier rendu client est identique au HTML serveur (pas d'erreur d'hydratation).
  const [nowMs, setNowMs] = useState(renderedAt);
  // CDC-182 : prix recents pour les graphiques de Dalila
  const [prices, setPrices] = useState<PriceSamples | null>(initial?.price_samples ?? null);
  // CDC-187 : bougies M5 pour la fenetre MA 8 de Dalila (affichage seulement)
  const [m5bars, setM5bars] = useState<M5Bars | null>(initial?.m5_bars ?? null);
  // CDC-190 : bougies M1 pour les graphiques de Dalila (affichage seulement)
  const [m1bars, setM1bars] = useState<M5Bars | null>(initial?.m1_bars ?? null);
  // CDC-218 : trades reconstruits par le pont (points d'entree et points rouges de fermeture)
  const [chartTrades, setChartTrades] = useState<ChartTradesByAccount>(null);
  // CDC-244 : bilan du jour des bonnes et mauvaises entrees SpikeCounter
  const [entryBilan, setEntryBilan] = useState<SpikeEntryBilan>(initial?.spike_counters?.entry_bilan ?? null);

  // CDC-167 : compte affiche (?compte=6002856 ou memorise), defaut 6736239
  useEffect(() => {
    try {
      const q = new URLSearchParams(window.location.search).get("compte");
      const saved = window.localStorage.getItem("pei-spikes-compte");
      const pick = (ACCOUNTS as readonly string[]).includes(q ?? "") ? q : (ACCOUNTS as readonly string[]).includes(saved ?? "") ? saved : null;
      if (pick) setSelected(pick as AccountId);
    } catch {
      /* ignore */
    }
  }, []);

  const choose = useCallback((id: AccountId) => {
    setSelected(id);
    try {
      window.localStorage.setItem("pei-spikes-compte", id);
      const url = new URL(window.location.href);
      if (id === "6736239") url.searchParams.delete("compte");
      else url.searchParams.set("compte", id);
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch {
      /* ignore */
    }
  }, []);

  // CDC-182 : si /api/spikes ne donne pas encore les prix recents, lecture de /api/telemetry (compte 6736239)
  const loadPrices = useCallback(async () => {
    try {
      const res = await fetch("/api/telemetry", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        accounts?: { meta?: { id?: string; login?: string }; live?: { markets?: { symbol?: string; history?: { t?: string; bid?: number }[] }[] } }[];
      };
      const b = data.accounts?.find((a) => a.meta?.id === "6736239" || a.meta?.login === "6736239");
      const out: PriceSamples = {};
      for (const mk of b?.live?.markets ?? []) {
        if (!mk.symbol) continue;
        out[mk.symbol] = (mk.history ?? [])
          .filter((p) => p && typeof p.t === "string" && Number(p.bid) > 0)
          .map((p) => ({ t: String(p.t), bid: Number(p.bid) }));
      }
      if (Object.keys(out).length) setPrices(out);
    } catch {
      /* ignore */
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/spikes", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = (await res.json()) as {
        updatedAt: string | null;
        spike_counters: { markets?: SpikeMarket[]; lu_a?: string | null } | null;
        account?: AccountSnap | null;
        accounts?: Record<string, AccountEntry> | null;
        price_samples?: PriceSamples | null;
      m5_bars?: M5Bars | null;
        m1_bars?: M5Bars | null;
      };
      setMarkets(data.spike_counters?.markets ?? []);
      setReadAt(data.spike_counters?.lu_a ?? null);
      setUpdatedAt(data.updatedAt);
      setAccount(data.account ?? null);
      setAccounts(data.accounts ?? null);
      if (data.price_samples && Object.values(data.price_samples).some((a) => a.length > 0)) setPrices(data.price_samples);
      if (data.m5_bars) setM5bars(data.m5_bars);
      if (data.m1_bars) setM1bars(data.m1_bars);
      const ct = (data.spike_counters as unknown as { chart_trades?: ChartTradesByAccount } | null)?.chart_trades;
      if (ct && typeof ct === "object") setChartTrades(ct);
      const eb = (data.spike_counters as unknown as { entry_bilan?: SpikeEntryBilan } | null)?.entry_bilan;
      if (eb && typeof eb === "object") setEntryBilan(eb);
      else void loadPrices();
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de lecture");
    }
  }, [loadPrices]);

  useEffect(() => {
    load();
    const a = setInterval(load, 5000);
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    setNowMs(Date.now());
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => {
      clearInterval(a);
      clearInterval(t);
    };
  }, [load]);

  const isOther = selected !== "6736239";
  const entry = isOther ? accounts?.[selected] : undefined;
  const shownMarkets = isOther ? (entry?.spike_counters?.markets ?? []) : markets;
  const shownAccount = isOther ? (entry?.account ?? null) : account;
  const shownUpdatedAt = isOther ? (entry?.updatedAt ?? null) : updatedAt;
  const shownReadAt = isOther ? (entry?.spike_counters?.lu_a ?? null) : readAt;
  const bySymbol = new Map(shownMarkets.map((m) => [m.symbol, m]));
  const anyLive = ORDER.some((s) => bySymbol.get(s)?.disponible);
  const lotOf = (id: AccountId): number | null => {
    const list = id === "6736239" ? markets : (accounts?.[id]?.spike_counters?.markets ?? []);
    for (const m of list) {
      const n = num(m.lot);
      if (m.disponible !== false && n !== null) return n;
    }
    return null;
  };
  const firstLive = ORDER.map((s) => bySymbol.get(s)).find((m) => m?.disponible);
  const headLot = lotOf(selected) ?? FALLBACK_LOT[selected];
  const headTp = num(firstLive?.tp_pts);
  const headSl = num(firstLive?.sl_pts);

  return (
    <main className="app spikes-app">
      <header className="topbar">
        <div className="brandrow">
          <div>
            <div className="kicker">PEI Compteur Spikes</div>
            <h1>PEI Compteur Spikes Live</h1>
            <p className="muted small">
              Compte {selected} · Headway-Demo · heure de La Réunion (UTC+4) · {dateReu(nowMs)} {clock(nowMs)}
            </p>
          </div>
          <div className="countdown" aria-live="off">
            <span className="muted small">Reset minuit dans</span>
            <strong>{countdown(nowMs)}</strong>
          </div>
        </div>
        <nav className="viewnav" aria-label="Vues">
          <a className="chip" href="/">Robot MACD</a>
          <a className="chip active" href="/spikes">Compteur Spikes</a>
        </nav>
        <div className="spike-acct-switch" role="tablist" aria-label="Compte affiché">
          {ACCOUNTS.map((id) => {
            const lot = lotOf(id);
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected === id}
                className={"spike-acct-tab" + (selected === id ? " active" : "")}
                onClick={() => choose(id)}
              >
                {id}
                {lot !== null ? " · " + lotLabel(lot) : ""}
                {PAUSED_ACCOUNTS.includes(id) ? <span className="spike-pause-tag"> · En pause</span> : (id === "6736239" ? <span className="spike-active-tag"> · Actif</span> : null)}
              </button>
            );
          })}
        </div>
        <div className="badges">
          <span className="badge">lot {fmtLot(headLot, FALLBACK_LOT[selected])} · TP {headTp ?? (selected === "6778180" ? 62 : isOther ? 63 : 200)} · SL {headSl ?? 0}</span>
          {PAUSED_ACCOUNTS.includes(selected) && (
            <span className="badge warn" title="Compte mis en pause sur cette page seulement ; le robot dans MT5 n'est pas modifié">⏸ En pause</span>
          )}
          {selected === "6736239" && !PAUSED_ACCOUNTS.includes(selected) && (
            <span className="badge ok" title="Robot compteur spike actif (affichage seulement)">● Actif</span>
          )}
          <span className={anyLive ? "badge ok" : "badge warn"}>
            {anyLive ? "Compteurs reçus du robot" : "En attente des fichiers du robot compteur"}
          </span>
          {shownUpdatedAt && <span className="badge">Dernier relevé {new Date(shownUpdatedAt).toLocaleTimeString("fr-FR", { timeZone: "Indian/Reunion" })}</span>}
          {shownReadAt && <span className="badge">Lu par le pont à {shownReadAt.slice(11, 19)}</span>}
        </div>
        {(() => {
          const bal = num(shownAccount?.balance);
          const flo = num(shownAccount?.floating);
          if (bal === null) return null;
          const cur = shownAccount?.currency === "USD" || !shownAccount?.currency ? "$" : String(shownAccount.currency);
          const fmt = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          const sgn = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v));
          return (
            <div
              className="spike-solde"
              title={"Solde et flottant du compte " + selected + " entier (tous les robots du compte, pas seulement le robot spike)"}
            >
              <span className="muted">Compte {selected}</span>
              <strong>Solde {fmt(bal)} {cur}</strong>
              {flo !== null && (
                <span className={"spike-flo " + (flo > 0 ? "pos" : flo < 0 ? "neg" : "zero")}>
                  flottant {sgn(flo)} {cur}
                </span>
              )}
            </div>
          );
        })()}
        {error && <p className="erreur">Lecture impossible : {error}</p>}
      </header>

      <SpidermanSpikeBilan bilan={entryBilan} />

      <DalilaPanel
        markets={shownMarkets as unknown as DalilaMarket[]}
        prices={prices}
        m5bars={m5bars}
        m1bars={m1bars}
        nowMs={nowMs}
        accountLabel={selected}
        tradesBySymbol={Object.fromEntries(ORDER.map((s) => [s, tradesFor(chartTrades, selected, s, "spike_counter")]))}
        entryBilan={entryBilan}
      />

      {/* CDC-195 : boutons PAUSE / PLAY du compteur de spikes (bloque seulement les nouveaux trades) */}
      <PausePlayControl robot="spike" />

      {/* CDC-200 : choix du compte + mise a jour du lot du compteur de spikes */}
      <SpikeLotControl />

      <div className="spike-beside">
      <section className="spike-grid">
        {ORDER.map((sym) => {
          const m = bySymbol.get(sym);
          const ref = REF[sym];
          const live = Boolean(m?.disponible);
          const count = live ? num(m?.spikes_today) : null;
          const target = (live ? num(m?.target_spikes) : null) ?? ref.target;
          const dirRaw = String(m?.direction ?? ref.direction).toUpperCase();
          const dir: "VENTE" | "ACHAT" = dirRaw.includes("ACHAT") || dirRaw.includes("BUY") ? "ACHAT" : dirRaw.includes("VENTE") || dirRaw.includes("SELL") ? "VENTE" : ref.direction;
          const pct = count === null || target <= 0 ? 0 : Math.max(0, Math.min(100, (count / target) * 100));
          const remaining = count === null ? null : Math.max(0, target - count);
          const taken = live && (m?.trade_taken_today === true || Number(m?.trade_taken_today) === 1);
          const boom = sym.startsWith("BOOM");
          const tradingOn = live && (String(m?.trading_enabled) === "1" || (m?.trading_enabled as unknown) === true);
          return (
            <article key={sym} className={"spike-card " + (boom ? "boom" : "crash")}>
              <header>
                <h2>{sym.replace("_", " ")}</h2>
                <span className="spike-head-badges">
                <span
                  className={"badge spike-trading " + (tradingOn ? "on" : "off")}
                  title="Mode trading du robot spike sur ce marché"
                >
                  {tradingOn ? "● Trading actif" : "Affichage seul"}
                </span>
                <span className={taken ? "badge ok" : live ? "badge" : "badge warn"}>
                  {taken ? "Trade du jour déclenché" : live ? "En comptage" : "En attente du robot"}
                </span>
                </span>
              </header>
              <div className="spike-big">
                <strong>{count === null ? "—" : count}</strong>
                <span>/ {target}</span>
              </div>
              <div className="spike-bar" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
                <div className="spike-fill" style={{ width: pct + "%" }} />
              </div>
              <p className="small">
                {pct.toFixed(0)} % du seuil du jour
                {remaining !== null && (
                  <> · {remaining > 0 ? <>encore <strong>{remaining}</strong> spike{remaining > 1 ? "s" : ""} avant {dir}</> : <>seuil atteint</>}</>
                )}
              </p>
              <div className="badges">
                <span className={"badge " + (dir === "VENTE" ? "sell" : "buy")}>{dir} auto à {target}</span>
                <span className="badge">lot {fmtLot(m?.lot, FALLBACK_LOT[selected])} · TP {num(m?.tp_pts) ?? 200} · SL {num(m?.sl_pts) ?? 0}</span>
              </div>
              <dl className="spike-meta">
                <div>
                  <dt>Dernier spike</dt>
                  <dd className="spike-last">
                    {(() => {
                      const ep = live ? (num(m?.last_spike_epoch_ms) ?? fallbackEpoch(m)) : null;
                      if (ep === null) return null;
                      const el = Math.max(0, nowMs - ep);
                      return (
                        <span
                          className={"spike-chrono" + (el >= 5 * 60 * 1000 ? " over14" : "")}
                          title="Temps depuis le dernier spike (repère 05:00)"
                        >
                          ⏱ {fmtElapsed(el)}
                        </span>
                      );
                    })()}
                    {live && m?.last_spike_time_reu && m.last_spike_time_reu !== "0" ? m.last_spike_time_reu : "—"}
                    {live && num(m?.last_spike_pts) !== null ? " · " + num(m?.last_spike_pts) + " pts" : ""}
                  </dd>
                </div>
                <div>
                  <dt>Positions ouvertes (robot)</dt>
                  <dd>{live && num(m?.open_positions) !== null ? num(m?.open_positions) : "—"}</dd>
                </div>
                {taken && m?.last_trade_ticket ? (
                  <div>
                    <dt>Ticket du trade</dt>
                    <dd>{String(m.last_trade_ticket)}</dd>
                  </div>
                ) : null}
              </dl>
            </article>
          );
        })}
      </section>
      <aside className="level-alerts" aria-label="Alertes de niveau">
        <h2>Alertes de niveau</h2>
        <p className="muted small">À côté du compteur. Affichage seulement, le robot n’est pas modifié.</p>
        {(() => {
          const rows = ORDER.map((sym) => {
            const boom = sym.startsWith("BOOM");
            const level = boom ? (sym === "BOOM_100" ? 1468735 : 1384078) : (sym === "CRASH_100" ? 296107 : 511141);
            const bars = m1bars?.[sym] ?? [];
            let touched = false;
            let dayHigh: number | null = null;
            let dayLow: number | null = null;
            const today = dateReu(nowMs);
            for (const b of bars) {
              if (boom ? b[2] >= level : b[3] <= level) touched = true;
              const d = new Date(b[0] + 4 * 3600 * 1000);
              const key = [String(d.getUTCDate()).padStart(2, "0"), String(d.getUTCMonth() + 1).padStart(2, "0"), d.getUTCFullYear()].join("/");
              if (key !== today) continue;
              dayHigh = dayHigh === null ? b[2] : Math.max(dayHigh, b[2]);
              dayLow = dayLow === null ? b[3] : Math.min(dayLow, b[3]);
            }
            const last = bars.length ? bars[bars.length - 1] : null;
            const price = last ? last[4] : null;
            return { sym, boom, level, touched, dayHigh, dayLow, price };
          });
          const highHit = rows.some((r) => r.boom && r.touched);
          const lowHit = rows.some((r) => !r.boom && r.touched);
          const pose = highHit ? "up" : lowHit ? "down" : "scan";
          const phrase = highHit
            ? "Un plus haut est atteint."
            : lowHit
              ? "Un plus bas est atteint."
              : "Je scanne les niveaux. Aucun plus haut ni plus bas de la liste n’est atteint.";
          const fmt = (v: number | null) => (v === null ? "—" : Math.round(v).toLocaleString("fr-FR"));
          return (
            <div className={"level-robot pose-" + pose}>
              <svg className="level-robot-figure" viewBox="0 0 140 210" width="140" height="210" aria-hidden="true">
                <ellipse cx="70" cy="202" rx="36" ry="5" fill="#0b1220" opacity="0.55" />
                <g className="robot-body">
                <path d="M46 80 C42 112 48 132 52 148 L88 148 C92 132 98 112 94 80 C84 70 56 70 46 80 Z" fill="#c2416a" />
                <path d="M58 78 C64 94 76 94 82 78 L80 72 C74 78 66 78 60 72 Z" fill="#c9845a" />
                <path d="M52 148 L44 196 L64 196 L68 152 Z" fill="#1f3b6b" />
                <path d="M88 148 L96 196 L76 196 L72 152 Z" fill="#1f3b6b" />
                <path d="M42 196 L66 196 L66 203 L38 203 Z" fill="#e0b13a" />
                <path d="M74 196 L98 196 L102 203 L74 203 Z" fill="#e0b13a" />
                <g className="robot-arm left">
                  <path d="M47 82 C30 96 26 116 30 136" fill="none" stroke="#c9845a" strokeWidth="10" strokeLinecap="round" />
                  <circle cx="30" cy="138" r="5.5" fill="#c9845a" />
                </g>
                <g className="robot-arm right">
                  <path d="M93 82 C110 96 114 116 110 136" fill="none" stroke="#c9845a" strokeWidth="10" strokeLinecap="round" />
                  <circle cx="110" cy="138" r="5.5" fill="#c9845a" />
                </g>
                <rect x="63" y="60" width="14" height="16" rx="6" fill="#c9845a" />
                <ellipse cx="70" cy="40" rx="23" ry="27" fill="#d4926a" />
                <path d="M47 38 C44 12 96 10 95 40 C90 24 80 20 70 20 C56 20 50 26 47 38 Z" fill="#2a1810" />
                <path d="M47 34 C40 50 42 66 50 74" fill="none" stroke="#2a1810" strokeWidth="8" strokeLinecap="round" />
                <path d="M93 34 C100 50 98 66 90 74" fill="none" stroke="#2a1810" strokeWidth="8" strokeLinecap="round" />
                <path d="M45 38 C58 31 84 31 97 38" fill="none" stroke="#f0c14b" strokeWidth="2.4" />
                <rect x="48" y="34" width="19" height="13" rx="4" fill="#123044" stroke="#5ee0ff" strokeWidth="1.4" />
                <rect x="73" y="34" width="19" height="13" rx="4" fill="#123044" stroke="#5ee0ff" strokeWidth="1.4" />
                <path d="M67 40 H73" stroke="#5ee0ff" strokeWidth="1.4" />
                <g className="robot-eye">
                  <ellipse cx="57.5" cy="40.5" rx="3" ry="3.4" fill="#e8fbff" />
                  <circle cx="58.2" cy="41" r="1.6" fill="#147a96" />
                </g>
                <g className="robot-eye">
                  <ellipse cx="82.5" cy="40.5" rx="3" ry="3.4" fill="#e8fbff" />
                  <circle cx="83.2" cy="41" r="1.6" fill="#147a96" />
                </g>
                <path d="M60 55 Q70 64 80 55" fill="none" stroke="#a33b45" strokeWidth="2.2" strokeLinecap="round" />
                <circle cx="53" cy="50" r="3" fill="#e07a6a" opacity="0.85" />
                <circle cx="87" cy="50" r="3" fill="#e07a6a" opacity="0.85" />
                </g>
              </svg>
              <p className="level-robot-name">Sentinelle</p>
              <p className="level-robot-say">{phrase}</p>
              <button
                type="button"
                className="chip"
                onClick={() => {
                  const daily = rows.map((r) => r.sym.replace("_", " ") + ", haut du jour " + fmt(r.dayHigh) + ", bas du jour " + fmt(r.dayLow)).join(". ");
                  const speak = (text: string) => {
                    try {
                      window.speechSynthesis.cancel();
                      const u = new SpeechSynthesisUtterance(text);
                      u.lang = "fr-FR";
                      u.pitch = 0.35;
                      u.rate = 0.85;
                      const voices = window.speechSynthesis.getVoices();
                      const deep = voices.find((v) => v.lang.toLowerCase().startsWith("fr") && /male|homme|thomas|nicolas|paul/i.test(v.name));
                      const fr = deep ?? voices.find((v) => v.lang.toLowerCase().startsWith("fr"));
                      if (fr) u.voice = fr;
                      window.speechSynthesis.speak(u);
                    } catch {
                      /* ignore */
                    }
                  };
                  const tone = (up: boolean) => new Promise<void>((resolve) => {
                    try {
                      const ctx = new AudioContext();
                      const osc = ctx.createOscillator();
                      const gain = ctx.createGain();
                      osc.type = "sawtooth";
                      const t0 = ctx.currentTime;
                      osc.frequency.setValueAtTime(up ? 180 : 820, t0);
                      osc.frequency.exponentialRampToValueAtTime(up ? 820 : 180, t0 + 0.8);
                      gain.gain.setValueAtTime(0.0001, t0);
                      gain.gain.exponentialRampToValueAtTime(0.18, t0 + 0.05);
                      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.85);
                      osc.connect(gain);
                      gain.connect(ctx.destination);
                      osc.start(t0);
                      osc.stop(t0 + 0.9);
                      osc.onended = () => { void ctx.close(); resolve(); };
                    } catch {
                      resolve();
                    }
                  });
                  const todayIso = (() => {
                    const d = new Date(nowMs + 4 * 3600 * 1000);
                    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
                  })();
                  void (async () => {
                    let money = "";
                    try {
                      const res = await fetch("/api/telemetry", { cache: "no-store" });
                      if (res.ok) {
                        const data = (await res.json()) as {
                          accounts?: { meta?: { login?: string; id?: string }; trades?: { time?: string; pnl?: number | null; status?: string }[]; live?: { account?: { floating?: number | string | null } } }[];
                        };
                        const acc = data.accounts?.find((a) => a.meta?.login === selected || a.meta?.id === selected);
                        const closed = (acc?.trades ?? []).filter((t) => String(t.time ?? "").startsWith(todayIso) && t.status !== "Ouvert" && typeof t.pnl === "number");
                        const flo = num(shownAccount?.floating) ?? num(acc?.live?.account?.floating) ?? 0;
                        if (closed.length) {
                          const day = closed.reduce((sum, t) => sum + (t.pnl ?? 0), 0) + flo;
                          if (day > 0) money = "Salut, on a gagné de l’argent aujourd’hui. ";
                          else if (day < 0) money = "Salut, on est en train de perdre aujourd’hui. ";
                        }
                      }
                    } catch {
                      /* ignore */
                    }
                    if (highHit) await tone(true);
                    else if (lowHit) await tone(false);
                    else {
                      await tone(true);
                      await tone(false);
                    }
                    const alert = highHit || lowHit ? "Attention, danger. " : "";
                    speak(money + alert + phrase + " Aujourd’hui : " + daily + ".");
                  })();
                }}
              >
                Faire parler Sentinelle
              </button>
              <div className="level-daily">
                {rows.map((r) => (
                  <span key={r.sym}>{r.sym.replace("_", " ")} · haut du jour {fmt(r.dayHigh)} · bas du jour {fmt(r.dayLow)}</span>
                ))}
              </div>
            </div>
          );
        })()}
        {ORDER.map((sym) => {
          const boom = sym.startsWith("BOOM");
          const level = boom
            ? (sym === "BOOM_100" ? 1468735 : 1384078)
            : (sym === "CRASH_100" ? 296107 : 511141);
          const bars = m1bars?.[sym] ?? [];
          const last = bars.length ? bars[bars.length - 1] : null;
          const price = last ? last[4] : null;
          let touched = false;
          for (const b of bars) {
            if (boom ? b[2] >= level : b[3] <= level) touched = true;
          }
          const dist = price === null ? null : (boom ? level - price : price - level);
          const fmt = (v: number) => Math.round(v).toLocaleString("fr-FR");
          return (
            <div key={sym} className={"level-alert " + (touched ? "hit" : "")}>
              <strong>{sym.replace("_", " ")}</strong>
              <span>{boom ? "Plus haut" : "Plus bas"} {fmt(level)}</span>
              <span>Prix {price === null ? "—" : fmt(price)}</span>
              <span>{dist === null ? "" : dist <= 0 ? "Niveau atteint" : "Écart " + fmt(dist)}</span>
            </div>
          );
        })}
      </aside>
      </div>
      <p className="muted small">Seuils de référence : moyenne des spikes par jour sur 50 semaines de 2026 (BOOM 100 : 103,3 · BOOM 200 : 161,1 · CRASH 100 : 103,8 · CRASH 200 : 163,3). Compteur remis à zéro à minuit, heure de La Réunion.</p>
    </main>
  );
}
