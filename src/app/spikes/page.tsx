"use client";

import { useCallback, useEffect, useState } from "react";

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

function reunionNow(): Date {
  return new Date(Date.now() + 4 * 3600 * 1000);
}

function countdown(): string {
  const r = reunionNow();
  const elapsed = ((r.getUTCHours() * 60 + r.getUTCMinutes()) * 60 + r.getUTCSeconds());
  let left = 24 * 3600 - elapsed;
  if (left <= 0) left += 24 * 3600;
  const h = Math.floor(left / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  return [h, m, s].map((x) => String(x).padStart(2, "0")).join(":");
}

function clock(): string {
  const r = reunionNow();
  return [r.getUTCHours(), r.getUTCMinutes(), r.getUTCSeconds()].map((x) => String(x).padStart(2, "0")).join(":");
}

function dateReu(): string {
  const r = reunionNow();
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

function fmtLot(v: unknown): string {
  const n = num(v);
  return (n ?? 0.03).toFixed(2).replace(".", ",");
}

export default function SpikesPage() {
  const [markets, setMarkets] = useState<SpikeMarket[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [readAt, setReadAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [account, setAccount] = useState<AccountSnap | null>(null);
  const [, setTick] = useState(0);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/spikes", { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = (await res.json()) as {
        updatedAt: string | null;
        spike_counters: { markets?: SpikeMarket[]; lu_a?: string } | null;
        account?: AccountSnap | null;
      };
      setMarkets(data.spike_counters?.markets ?? []);
      setReadAt(data.spike_counters?.lu_a ?? null);
      setUpdatedAt(data.updatedAt);
      setAccount(data.account ?? null);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de lecture");
    }
  }, []);

  useEffect(() => {
    load();
    const a = setInterval(load, 5000);
    const t = setInterval(() => setTick((x) => x + 1), 1000);
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    return () => {
      clearInterval(a);
      clearInterval(t);
    };
  }, [load]);

  const bySymbol = new Map(markets.map((m) => [m.symbol, m]));
  const anyLive = ORDER.some((s) => bySymbol.get(s)?.disponible);

  return (
    <main className="app spikes-app">
      <header className="topbar">
        <div className="brandrow">
          <div>
            <div className="kicker">PEI Compteur Spikes</div>
            <h1>PEI Compteur Spikes Live</h1>
            <p className="muted small">
              Compte 6736239 · Headway-Demo · heure de La Réunion (UTC+4) · {dateReu()} {clock()}
            </p>
          </div>
          <div className="countdown" aria-live="off">
            <span className="muted small">Reset minuit dans</span>
            <strong>{countdown()}</strong>
          </div>
        </div>
        <nav className="viewnav" aria-label="Vues">
          <a className="chip" href="/">Robot MACD</a>
          <a className="chip active" href="/spikes">Compteur Spikes</a>
        </nav>
        <div className="badges">
          <span className="badge">lot 0,03 · TP 200 · SL 0</span>
          <span className={anyLive ? "badge ok" : "badge warn"}>
            {anyLive ? "Compteurs reçus du robot" : "En attente des fichiers du robot compteur"}
          </span>
          {updatedAt && <span className="badge">Dernier relevé {new Date(updatedAt).toLocaleTimeString("fr-FR", { timeZone: "Indian/Reunion" })}</span>}
          {readAt && <span className="badge">Lu par le pont à {readAt.slice(11, 19)}</span>}
        </div>
        {(() => {
          const bal = num(account?.balance);
          const flo = num(account?.floating);
          if (bal === null) return null;
          const cur = account?.currency === "USD" || !account?.currency ? "$" : String(account.currency);
          const fmt = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          const sgn = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "") + fmt(Math.abs(v));
          return (
            <div
              className="spike-solde"
              title="Solde et flottant du compte 6736239 entier (tous les robots du compte, pas seulement le robot spike)"
            >
              <span className="muted">Compte 6736239</span>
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
                <span className="badge">lot {fmtLot(m?.lot)} · TP {num(m?.tp_pts) ?? 200} · SL {num(m?.sl_pts) ?? 0}</span>
              </div>
              <dl className="spike-meta">
                <div>
                  <dt>Dernier spike</dt>
                  <dd className="spike-last">
                    {(() => {
                      const ep = live ? (num(m?.last_spike_epoch_ms) ?? fallbackEpoch(m)) : null;
                      if (ep === null) return null;
                      const el = Math.max(0, Date.now() - ep);
                      return (
                        <span
                          className={"spike-chrono" + (el >= 14 * 60 * 1000 ? " over14" : "")}
                          title="Temps depuis le dernier spike (repère 14:00)"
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
      <p className="muted small">Seuils de référence : moyenne des spikes par jour sur 50 semaines de 2026 (BOOM 100 : 103,3 · BOOM 200 : 161,1 · CRASH 100 : 103,8 · CRASH 200 : 163,3). Compteur remis à zéro à minuit, heure de La Réunion.</p>
    </main>
  );
}
