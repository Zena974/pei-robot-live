"use client";

// Spiderman v1 (Roland 27/12) : mascotte animee sur la page PI v1.02.
// Affiche uniquement les verdicts reels lus dans PEI_BoomCrash_v102/status.txt via le pont.
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChartTrade, ChartTradesByAccount } from "@/components/TradeDots";

export type SpidermanMarket = {
  symbol?: string;
  spiderman_verdict?: string;
  spiderman_reason?: string;
};

export type SpidermanAccount = {
  account?: string;
  present?: boolean;
  fresh?: boolean;
  local_time?: string;
  lot?: string;
  tp_pts?: string;
  sl_pts?: string;
  manual_pause?: string;
  entry_rule?: string;
  spiderman_active?: string;
  spiderman_verdict?: string;
  spiderman_reason?: string;
  spiderman_symbol?: string;
  spiderman_time?: string;
  markets?: SpidermanMarket[];
  decisions?: Record<string, string>;
};

export type SpidermanReport = {
  lu_a?: string;
  accounts?: Record<string, SpidermanAccount>;
} | null;

type LatestTrade = ChartTrade & { account: string; symbol: string };

const LEGS = [
  { x: 78, y: 118, cx: 28, cy: 70, ex: 18, ey: 28 },
  { x: 86, y: 132, cx: 22, cy: 128, ex: 8, ey: 150 },
  { x: 96, y: 146, cx: 40, cy: 176, ex: 24, ey: 214 },
  { x: 112, y: 154, cx: 78, cy: 206, ex: 62, ey: 236 },
  { x: 168, y: 154, cx: 202, cy: 206, ex: 218, ey: 236 },
  { x: 184, y: 146, cx: 240, cy: 176, ex: 256, ey: 214 },
  { x: 194, y: 132, cx: 258, cy: 128, ex: 272, ey: 150 },
  { x: 202, y: 118, cx: 252, cy: 70, ex: 262, ey: 28 },
];

function verdictLabel(v: string | undefined): string {
  const s = (v || "").toLowerCase();
  if (s === "valide") return "validé";
  if (s === "bloque") return "bloqué";
  return "aucune validation depuis le redémarrage";
}

function reunionMinutes(now: Date): number {
  const parts = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Indian/Reunion",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
  return h * 60 + m;
}

function latestPiTrades(all: ChartTradesByAccount): LatestTrade[] {
  const out: LatestTrade[] = [];
  if (!all) return out;
  for (const account of ["6736239", "6096827"]) {
    const bySym = all[account];
    if (!bySym) continue;
    for (const [symbol, list] of Object.entries(bySym)) {
      if (!Array.isArray(list)) continue;
      for (const t of list) {
        if (!t || t.robot !== "pi_v102") continue;
        out.push({ ...t, account, symbol });
      }
    }
  }
  out.sort((a, b) => Number(b.entry_time) - Number(a.entry_time));
  return out.slice(0, 6);
}

function hms(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  const r = new Date(ms + 4 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(r.getUTCHours())}:${p(r.getUTCMinutes())}`;
}

export function SpidermanV1({
  report,
  chartTrades,
}: {
  report: SpidermanReport;
  chartTrades: ChartTradesByAccount;
}) {
  const [now, setNow] = useState(() => new Date());
  const [musicOn, setMusicOn] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [musicError, setMusicError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 15000);
    return () => window.clearInterval(id);
  }, []);

  const a673 = report?.accounts?.["6736239"];
  const a609 = report?.accounts?.["6096827"];
  const mins = reunionMinutes(now);
  const dailyPause = mins >= 9 * 60 && mins < 14 * 60;
  const manualPause = a673?.manual_pause === "1" || a609?.manual_pause === "1";
  const paused = dailyPause || manualPause;

  const verdict = (a673?.spiderman_verdict || a609?.spiderman_verdict || "aucune").toLowerCase();
  const activeSignal = verdict === "valide" || verdict === "bloque";
  const mode = paused ? "paused" : activeSignal ? (verdict === "bloque" ? "block" : "reach") : "idle";

  const trades = useMemo(() => latestPiTrades(chartTrades), [chartTrades]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = volume;
  }, [volume]);

  function toggleMusic() {
    const audio = audioRef.current;
    if (!audio) {
      setMusicError("Le lecteur audio n'est pas prêt. Rechargez la page puis touchez Musique ON.");
      return;
    }
    if (musicOn) {
      audio.pause();
      setMusicOn(false);
      setMusicError(null);
      return;
    }
    audio.volume = volume;
    audio.muted = false;
    const started = audio.play();
    setMusicOn(true);
    setMusicError(null);
    if (started && typeof started.then === "function") {
      started.catch(() => {
        setMusicOn(false);
        setMusicError("Le téléphone a bloqué la lecture. Touchez encore Musique ON, et vérifiez que le son du téléphone n'est pas coupé.");
      });
    }
  }

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const cards = [
    {
      title: "MA 8 Scanner 81/60",
      text: "81 bougies M1 sur Boom, 60 sur Crash. Boom : sous 80 → monte à 80 → redescend à 79. Crash : au-dessus de 10 → touche 10 → remonte à 15.",
    },
    {
      title: "Validation Spiderman v1",
      text: "Même contrôle que Dalila : le pic des 81 bougies (Boom) ou le creux des 60 bougies (Crash) doit avoir été touché pendant la phase extrême de la MA 8, juste avant l'ordre.",
    },
    {
      title: "Ordre & TP 62",
      text: "TP 62 points · SL 0. Lots inchangés : 0,02 sur 6736239 et 2,00 sur 6096827.",
    },
    {
      title: "Statut / Pause 09h-14h",
      text: paused
        ? manualPause
          ? "Pause manuelle active : pas de nouvelle entrée."
          : "Pause quotidienne 09h00–14h00 (Réunion) : pas de nouvelle entrée."
        : "Hors pause 09h00–14h00. Les nouvelles entrées suivent la règle MA 8 et Spiderman v1.",
    },
    {
      title: "Comptes 6736239 & 6096827",
      text: `6736239 lot ${a673?.lot ?? "—"} · 6096827 lot ${a609?.lot ?? "—"}. Filtre RSI Crash > 50 conservé sur PI v1.02.`,
    },
  ];

  return (
    <section className={`spiderman-hub mode-${mode}`} aria-label="Spiderman v1">
      <div className="spiderman-head">
        <div>
          <div className="kicker">PI v1.02</div>
          <h2>Spiderman v1</h2>
          <p className="small muted">
            Validation comme Dalila, juste avant l&apos;ordre : pic des 81 bougies M1 sur Boom, creux des 60 bougies M1 sur Crash.
          </p>
        </div>
        <div className="spiderman-music">
          <audio ref={audioRef} src="/audio/spiderman-trader.mp3" loop playsInline preload="auto" />
          <button className={musicOn ? "btn danger spiderman-music-btn is-playing" : "btn primary spiderman-music-btn"} onClick={toggleMusic} type="button">
            {musicOn ? "Musique OFF" : "Musique ON"}
            {musicOn && (
              <span className="spiderman-eq" aria-hidden="true">
                <i /><i /><i /><i />
              </span>
            )}
          </button>
          <label className="spiderman-vol">
            Volume
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Volume de la musique Spiderman v1"
            />
          </label>
          {musicError && <p className="spiderman-music-error" role="alert">{musicError}</p>}
        </div>
      </div>

      <div className="spiderman-stage">
        <svg className="spiderman-svg" viewBox="0 0 280 250" role="img" aria-label="Mascotte Spiderman v1">
          <defs>
            <radialGradient id="spBody" cx="38%" cy="32%" r="70%">
              <stop offset="0%" stopColor="#4b5568" />
              <stop offset="45%" stopColor="#1f2937" />
              <stop offset="100%" stopColor="#05070c" />
            </radialGradient>
            <filter id="spGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.4" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {LEGS.map((leg, i) => {
            const side = leg.ex < 140 ? -1 : 1;
            const bend = 26 + (i % 3) * 6;
            const reach = 16 + (i % 2) * 6;
            const d0 = "M " + leg.x + " " + leg.y + " Q " + leg.cx + " " + leg.cy + " " + leg.ex + " " + leg.ey;
            const d1 = "M " + leg.x + " " + leg.y + " Q " + (leg.cx + side * bend) + " " + (leg.cy - bend * 0.55) + " " + (leg.ex + side * reach) + " " + (leg.ey - reach * 0.7);
            const d2 = "M " + leg.x + " " + leg.y + " Q " + (leg.cx - side * bend * 0.7) + " " + (leg.cy + bend * 0.45) + " " + (leg.ex - side * reach * 0.55) + " " + (leg.ey + reach * 0.65);
            const dur = (0.72 + (i % 4) * 0.14).toFixed(2) + "s";
            const begin = (-i * 0.11).toFixed(2) + "s";
            const motion = d0 + ";" + d1 + ";" + d2 + ";" + d0;
            return (
              <g key={i} className={"spiderman-leg leg-" + i}>
                <path d={d0} fill="none" stroke="#0f172a" strokeWidth="9" strokeLinecap="round">
                  <animate attributeName="d" values={motion} dur={dur} begin={begin} repeatCount="indefinite" calcMode="spline" keySplines="0.4 0 0.2 1; 0.4 0 0.2 1; 0.4 0 0.2 1" />
                </path>
                <path d={d0} fill="none" stroke="#67e8f9" strokeWidth="3.2" strokeLinecap="round" opacity="0.95">
                  <animate attributeName="d" values={motion} dur={dur} begin={begin} repeatCount="indefinite" calcMode="spline" keySplines="0.4 0 0.2 1; 0.4 0 0.2 1; 0.4 0 0.2 1" />
                </path>
                <circle r="3.4" fill="#a5f3fc" className="spiderman-spark">
                  <animateMotion dur={dur} begin={begin} repeatCount="indefinite" path={d0} />
                </circle>
              </g>
            );
          })}
          <ellipse cx="140" cy="128" rx="58" ry="50" fill="url(#spBody)" stroke="#0b1220" strokeWidth="2" />
          <ellipse cx="122" cy="108" rx="16" ry="10" fill="#ffffff" opacity="0.08" />
          <g filter="url(#spGlow)" className="spiderman-eyes">
            <ellipse cx="122" cy="126" rx="13" ry="18" fill="#f8fafc" />
            <ellipse cx="158" cy="126" rx="13" ry="18" fill="#f8fafc" />
            <ellipse className="spiderman-pupil" cx="124" cy="130" rx="5" ry="8" fill="#67e8f9" />
            <ellipse className="spiderman-pupil" cx="160" cy="130" rx="5" ry="8" fill="#67e8f9" />
          </g>
        </svg>

        <div className="spiderman-cards">
          {cards.map((c) => (
            <article key={c.title} className="spiderman-card">
              <strong>{c.title}</strong>
              <p>{c.text}</p>
            </article>
          ))}
        </div>
      </div>

      <div className="spiderman-live">
        <p>
          <strong>État :</strong>{" "}
          {paused ? (manualPause ? "en pause manuelle" : "pause 09h00–14h00") : activeSignal ? "validation récente" : "en surveillance"}
        </p>
        {[a673, a609].map((acc, idx) => {
          const id = idx === 0 ? "6736239" : "6096827";
          if (!acc) {
            return (
              <p key={id} className="small muted">
                Compte {id} : relevé Spiderman v1 pas encore reçu.
              </p>
            );
          }
          return (
            <div key={id} className="spiderman-account">
              <p>
                <strong>Compte {id}</strong> · lot {acc.lot ?? "—"} · verdict {verdictLabel(acc.spiderman_verdict)}
                {acc.spiderman_symbol && acc.spiderman_symbol !== "-" ? ` · ${acc.spiderman_symbol}` : ""}
                {acc.spiderman_time && acc.spiderman_time !== "-" ? ` · ${acc.spiderman_time}` : ""}
                {acc.fresh === false ? " · relevé ancien" : ""}
              </p>
              <p className="small">{acc.spiderman_reason ? acc.spiderman_reason : "Pas encore de signal MA 8 depuis le chargement de Spiderman v1."}</p>
              <ul className="spiderman-syms">
                {(acc.markets ?? []).map((m) => (
                  <li key={`${id}-${m.symbol}`}>
                    {m.symbol} : {verdictLabel(m.spiderman_verdict)}
                    {m.spiderman_reason && m.spiderman_reason !== "-" ? ` — ${m.spiderman_reason}` : ""}
                    {acc.decisions?.[m.symbol ?? ""] ? ` · décision ${acc.decisions[m.symbol ?? ""]}` : ""}
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        <div>
          <strong>Derniers trades PI v1.02</strong>
          {trades.length === 0 ? (
            <p className="small muted">Aucun trade PI v1.02 publié pour l&apos;instant.</p>
          ) : (
            <ul className="spiderman-syms">
              {trades.map((t) => (
                <li key={`${t.account}-${t.ticket}-${t.entry_time}`}>
                  {t.account} · {t.symbol} · {t.side === "sell" ? "vente" : "achat"} {t.lot} lot · entrée {t.entry_time_reu || hms(Number(t.entry_time))}
                  {t.closed ? ` · fermé ${t.close_time_reu || hms(Number(t.close_time))}` : " · encore ouvert"}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
