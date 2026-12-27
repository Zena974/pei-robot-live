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
  const [volume, setVolume] = useState(0.28);
  const ctxRef = useRef<AudioContext | null>(null);
  const masterRef = useRef<GainNode | null>(null);
  const timerRef = useRef<number | null>(null);
  const stepRef = useRef(0);
  const lastVerdictRef = useRef<string>("");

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

  const filterRef = useRef<BiquadFilterNode | null>(null);

  function ensureAudio(): AudioContext | null {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    if (!ctxRef.current) {
      const ctx = new AC();
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 2400;
      filter.Q.value = 0.7;
      const master = ctx.createGain();
      master.gain.value = volume;
      filter.connect(master);
      master.connect(ctx.destination);
      ctxRef.current = ctx;
      filterRef.current = filter;
      masterRef.current = master;
    }
    return ctxRef.current;
  }

  function dest(): AudioNode | null {
    return filterRef.current;
  }

  function playNote(freq: number, when: number, dur: number, type: OscillatorType, gainValue: number, attack = 0.04) {
    const ctx = ctxRef.current;
    const out = dest();
    if (!ctx || !out) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    g.gain.setValueAtTime(0.0001, when);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gainValue), when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(g);
    g.connect(out);
    osc.start(when);
    osc.stop(when + dur + 0.05);
  }

  function playHat(when: number, gainValue: number) {
    const ctx = ctxRef.current;
    const out = dest();
    if (!ctx || !out) return;
    const len = Math.floor(ctx.sampleRate * 0.06);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 4500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainValue, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + 0.05);
    src.connect(hp);
    hp.connect(g);
    const master = masterRef.current;
    if (!master) return;
    g.connect(master);
    src.start(when);
    src.stop(when + 0.07);
  }

  function scheduleLoop() {
    const ctx = ctxRef.current;
    if (!ctx) return;
    // Synthwave / deep chill : pads mineur 7/9, sub pulse, arpege, hats doux. Une mesure ~ 2,6 s.
    const chords = [
      [220.0, 261.63, 329.63, 392.0, 493.88], // Am9
      [174.61, 220.0, 261.63, 329.63, 392.0], // Fmaj9
      [146.83, 174.61, 220.0, 261.63, 329.63], // Dm9
      [164.81, 196.0, 246.94, 293.66, 369.99], // Em9
    ];
    const roots = [55.0, 43.65, 36.71, 41.2];
    const idx = stepRef.current % chords.length;
    const chord = chords[idx];
    const beat = 0.652; // ~92 BPM
    const t = ctx.currentTime + 0.04;
    chord.forEach((f, i) => {
      playNote(f, t + i * 0.015, beat * 3.7, "sine", 0.028, 0.35);
      playNote(f * 1.003, t + i * 0.015, beat * 3.7, "triangle", 0.012, 0.4);
    });
    for (let b = 0; b < 4; b++) {
      const tb = t + b * beat;
      playNote(roots[idx], tb, beat * 0.72, "sine", 0.09, 0.03);
      playNote(roots[idx] * 2, tb + beat * 0.5, beat * 0.28, "sine", 0.025, 0.02);
    }
    const arp = [chord[1], chord[2], chord[3], chord[4], chord[3], chord[2], chord[4], chord[2]];
    for (let k = 0; k < 8; k++) {
      playNote(arp[k] * 2, t + k * (beat / 2), beat * 0.42, "triangle", 0.018, 0.015);
    }
    for (let k = 0; k < 8; k++) {
      playHat(t + k * (beat / 2) + beat / 4, k % 2 === 0 ? 0.012 : 0.02);
    }
    stepRef.current += 1;
  }

  function cue() {
    const ctx = ctxRef.current;
    if (!ctx || !musicOn) return;
    const t = ctx.currentTime + 0.02;
    playNote(659.25, t, 0.16, "sine", 0.035, 0.01);
    playNote(783.99, t + 0.1, 0.2, "sine", 0.028, 0.01);
  }

  async function toggleMusic() {
    const ctx = ensureAudio();
    if (!ctx) return;
    if (ctx.state === "suspended") await ctx.resume();
    if (musicOn) {
      if (timerRef.current) window.clearInterval(timerRef.current);
      timerRef.current = null;
      if (masterRef.current) masterRef.current.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
      setMusicOn(false);
      return;
    }
    if (masterRef.current) masterRef.current.gain.setTargetAtTime(volume, ctx.currentTime, 0.05);
    scheduleLoop();
    timerRef.current = window.setInterval(scheduleLoop, 2500);
    setMusicOn(true);
  }

  useEffect(() => {
    if (masterRef.current && ctxRef.current && musicOn) {
      masterRef.current.gain.setTargetAtTime(Math.max(0.0001, volume), ctxRef.current.currentTime, 0.05);
    }
  }, [volume, musicOn]);

  useEffect(() => {
    const key = `${a673?.spiderman_time || ""}|${a673?.spiderman_verdict || ""}|${a609?.spiderman_time || ""}|${a609?.spiderman_verdict || ""}`;
    if (lastVerdictRef.current && key !== lastVerdictRef.current && musicOn && activeSignal) cue();
    lastVerdictRef.current = key;
  }, [a673?.spiderman_time, a673?.spiderman_verdict, a609?.spiderman_time, a609?.spiderman_verdict, musicOn, activeSignal]);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
      void ctxRef.current?.close();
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
          <button className={musicOn ? "btn danger" : "btn primary"} onClick={() => void toggleMusic()} type="button">
            {musicOn ? "Musique OFF" : "Musique ON"}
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
          {LEGS.map((leg, i) => (
            <path
              key={i}
              className={`spiderman-leg leg-${i}`}
              d={`M ${leg.x} ${leg.y} Q ${leg.cx} ${leg.cy} ${leg.ex} ${leg.ey}`}
              fill="none"
              stroke="#111827"
              strokeWidth="7"
              strokeLinecap="round"
            />
          ))}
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
