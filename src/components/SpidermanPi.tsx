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


const LEGS_HUB = [
  { symbol: "BOOM_100", crash: false, scan: "M 176 250 Q 140 210 118 188", scanWave: "M 176 250 Q 128 196 96 168", touch: "M 176 250 Q 120 190 78 150", pull: "M 176 250 Q 158 228 150 214" },
  { symbol: "BOOM_100", crash: false, scan: "M 168 268 Q 128 250 104 236", scanWave: "M 168 268 Q 112 236 84 214", touch: "M 168 268 Q 110 246 70 214", pull: "M 168 268 Q 150 258 142 250" },
  { symbol: "CRASH_100", crash: true, scan: "M 168 292 Q 128 312 104 330", scanWave: "M 168 292 Q 112 326 86 350", touch: "M 168 292 Q 112 330 72 372", pull: "M 168 292 Q 150 302 142 310" },
  { symbol: "CRASH_100", crash: true, scan: "M 176 310 Q 140 350 120 372", scanWave: "M 176 310 Q 128 366 100 396", touch: "M 176 310 Q 120 372 80 418", pull: "M 176 310 Q 158 332 150 346" },
  { symbol: "CRASH_200", crash: true, scan: "M 224 310 Q 260 350 280 372", scanWave: "M 224 310 Q 272 366 300 396", touch: "M 224 310 Q 280 372 320 418", pull: "M 224 310 Q 242 332 250 346" },
  { symbol: "CRASH_200", crash: true, scan: "M 232 292 Q 272 312 296 330", scanWave: "M 232 292 Q 288 326 314 350", touch: "M 232 292 Q 288 330 328 372", pull: "M 232 292 Q 250 302 258 310" },
  { symbol: "BOOM_200", crash: false, scan: "M 232 268 Q 272 250 296 236", scanWave: "M 232 268 Q 288 236 316 214", touch: "M 232 268 Q 290 246 330 214", pull: "M 232 268 Q 250 258 258 250" },
  { symbol: "BOOM_200", crash: false, scan: "M 224 250 Q 260 210 282 188", scanWave: "M 224 250 Q 272 196 304 168", touch: "M 224 250 Q 280 190 322 150", pull: "M 224 250 Q 242 228 250 214" },
];

const TOUCH_POINT: Record<string, [number, number]> = {
  tl: [74, 148],
  tr: [326, 148],
  bl: [76, 420],
  br: [324, 420],
};


type Pt = { x: number; y: number };

function parseQuad(d: string): [Pt, Pt, Pt] {
  const n = d.match(/-?\d+(?:\.\d+)?/g)?.map(Number) ?? [];
  return [
    { x: n[0] ?? 0, y: n[1] ?? 0 },
    { x: n[2] ?? 0, y: n[3] ?? 0 },
    { x: n[4] ?? 0, y: n[5] ?? 0 },
  ];
}

function quadPoint(p0: Pt, p1: Pt, p2: Pt, t: number): Pt {
  const u = 1 - t;
  return {
    x: u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x,
    y: u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y,
  };
}

function quadTangent(p0: Pt, p1: Pt, p2: Pt, t: number): Pt {
  return {
    x: 2 * (1 - t) * (p1.x - p0.x) + 2 * t * (p2.x - p1.x),
    y: 2 * (1 - t) * (p1.y - p0.y) + 2 * t * (p2.y - p1.y),
  };
}

function tentacleOutline(center: string, baseWidth: number, inset = 0): string {
  const [p0, p1, p2] = parseQuad(center);
  const steps = 18;
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const pt = quadPoint(p0, p1, p2, t);
    const tan = quadTangent(p0, p1, p2, t);
    const len = Math.hypot(tan.x, tan.y) || 1;
    const nx = -tan.y / len;
    const ny = tan.x / len;
    const taper = Math.pow(1 - t, 0.72);
    const w = Math.max(0.6, (baseWidth * taper) / 2 - inset);
    left.push({ x: pt.x + nx * w, y: pt.y + ny * w });
    right.push({ x: pt.x - nx * w, y: pt.y - ny * w });
  }
  const tip = quadPoint(p0, p1, p2, 1);
  const fmt = (pt: Pt) => pt.x.toFixed(1) + " " + pt.y.toFixed(1);
  let d = "M " + fmt(left[0]);
  for (let i = 1; i < left.length; i++) d += " L " + fmt(left[i]);
  d += " L " + fmt(tip);
  for (let i = right.length - 1; i >= 0; i--) d += " L " + fmt(right[i]);
  d += " Z";
  return d;
}

function tentacleSuckers(center: string): Pt[] {
  const [p0, p1, p2] = parseQuad(center);
  return [0.22, 0.38, 0.54, 0.68].map((t) => quadPoint(p0, p1, p2, t));
}

// Visage de Spiderman v1 (Roland 27/12/2026) : souriant quand PI v1.02 passe un trade, serieux sinon.
// Affichage seulement : aucune regle, aucun reglage du robot n'est touche.
const SMILE_AFTER_ENTRY_MS = 5 * 60 * 1000;

function piTradeJustPassed(all: ChartTradesByAccount, now: number): boolean {
  if (!all) return false;
  for (const bySym of Object.values(all)) {
    if (!bySym) continue;
    for (const list of Object.values(bySym)) {
      if (!Array.isArray(list)) continue;
      for (const t of list) {
        if (!t || t.robot !== "pi_v102") continue;
        if (!t.closed) return true;
        const entry = Number(t.entry_time);
        if (Number.isFinite(entry) && entry > 0 && now - entry >= -60_000 && now - entry <= SMILE_AFTER_ENTRY_MS) return true;
      }
    }
  }
  return false;
}

function SpidermanFace({ smile }: { smile: boolean }) {
  return (
    <svg
      className={"spiderman-body spiderman-face " + (smile ? "face-smile" : "face-serious")}
      data-face={smile ? "smile" : "serious"}
      viewBox="0 0 160 140"
      role="img"
      aria-label={smile ? "Spiderman v1 souriant : un trade PI v1.02 vient de passer" : "Spiderman v1 sérieux : aucun trade en cours"}
    >
      <defs>
        <radialGradient id="spBody" cx="34%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#64748b" />
          <stop offset="28%" stopColor="#1f2937" />
          <stop offset="68%" stopColor="#0b1220" />
          <stop offset="100%" stopColor="#020617" />
        </radialGradient>
      </defs>
      <ellipse cx="80" cy="74" rx="60" ry="52" fill="#020617" opacity="0.55" />
      <ellipse cx="80" cy="72" rx="58" ry="50" fill="url(#spBody)" stroke="#1e293b" strokeWidth="1.6" />
      <ellipse cx="58" cy="48" rx="22" ry="12" fill="#ffffff" opacity="0.16" />
      <ellipse cx="50" cy="42" rx="8" ry="4" fill="#ffffff" opacity="0.28" />
      <path d="M 34 78 Q 80 112 126 78" fill="none" stroke="#67e8f9" strokeWidth="1.2" opacity="0.25" />

      {/* Yeux serieux : petits, ronds, regard calme, clignement doux */}
      <g className="sp-eyes-serious">
        <g className="sp-blink">
          <circle cx="64" cy="68" r="8.4" fill="#f1f5f9" />
          <circle cx="96" cy="68" r="8.4" fill="#f1f5f9" />
          <circle cx="64.5" cy="69.4" r="4.3" fill="#1e3a8a" />
          <circle cx="96.5" cy="69.4" r="4.3" fill="#1e3a8a" />
          <circle cx="64.5" cy="69.6" r="2.1" fill="#0b1220" />
          <circle cx="96.5" cy="69.6" r="2.1" fill="#0b1220" />
          <circle cx="66.3" cy="67" r="1.7" fill="#ffffff" />
          <circle cx="98.3" cy="67" r="1.7" fill="#ffffff" />
        </g>
      </g>

      {/* Yeux souriants : petits arcs joyeux */}
      <g className="sp-eyes-smile">
        <path d="M 55.5 70.5 Q 64 60.5 72.5 70.5" fill="none" stroke="#f1f5f9" strokeWidth="3.4" strokeLinecap="round" />
        <path d="M 87.5 70.5 Q 96 60.5 104.5 70.5" fill="none" stroke="#f1f5f9" strokeWidth="3.4" strokeLinecap="round" />
      </g>

      {/* Joues roses quand il sourit */}
      <g className="sp-cheeks">
        <ellipse cx="52" cy="81" rx="5.2" ry="2.8" fill="#fb7185" opacity="0.5" />
        <ellipse cx="108" cy="81" rx="5.2" ry="2.8" fill="#fb7185" opacity="0.5" />
      </g>

      {/* Bouche : trait calme (serieux) ou sourire */}
      <path className="sp-mouth-serious" d="M 72 90.5 Q 80 91.6 88 90.5" fill="none" stroke="#e2e8f0" strokeWidth="2.2" strokeLinecap="round" />
      <path className="sp-mouth-smile" d="M 66 86.5 Q 80 99.5 94 86.5" fill="none" stroke="#fde68a" strokeWidth="2.8" strokeLinecap="round" />
    </svg>
  );
}

function verdictLabel(v: string | undefined): string {
  const s = (v || "").toLowerCase();
  if (s === "valide") return "validé";
  if (s === "bloque") return "bloqué";
  return "aucune validation depuis le redémarrage";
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

export function SpidermanPi({
  report,
  chartTrades,
}: {
  report: SpidermanReport;
  chartTrades: ChartTradesByAccount;
}) {
  const [musicOn, setMusicOn] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [musicError, setMusicError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const a673 = report?.accounts?.["6736239"];
  const a609 = report?.accounts?.["6096827"];
  // Pause quotidienne 09h00-14h00 de PI v1.02 retiree (Roland 27/12/2026) : trading 24h/24.
  // Seule la pause manuelle (bouton PAUSE / PLAY) peut encore mettre Spiderman v1 en pause.
  const manualPause = a673?.manual_pause === "1" || a609?.manual_pause === "1";
  const paused = manualPause;

  const verdict = (a673?.spiderman_verdict || a609?.spiderman_verdict || "aucune").toLowerCase();
  const activeSignal = verdict === "valide" || verdict === "bloque";
  const mode = paused ? "paused" : activeSignal ? (verdict === "bloque" ? "block" : "reach") : "idle";

  const trades = useMemo(() => latestPiTrades(chartTrades), [chartTrades]);

  // Sourire quand un trade PI v1.02 est ouvert, ou ouvert il y a moins de 5 minutes ; serieux sinon.
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [faceOverride, setFaceOverride] = useState<"smile" | "serious" | null>(null);
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    // ?spiderman_face=smile ou serious : apercu de test seulement
    const forced = new URLSearchParams(window.location.search).get("spiderman_face");
    if (forced === "smile" || forced === "serious") setFaceOverride(forced);
    return () => window.clearInterval(id);
  }, []);
  const tradeJustPassed = useMemo(() => piTradeJustPassed(chartTrades, nowMs), [chartTrades, nowMs]);
  const smile = faceOverride ? faceOverride === "smile" : tradeJustPassed;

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


  const MARKETS_HUB = [
    { symbol: "BOOM_100", corner: "tl", crash: false },
    { symbol: "BOOM_200", corner: "tr", crash: false },
    { symbol: "CRASH_100", corner: "bl", crash: true },
    { symbol: "CRASH_200", corner: "br", crash: true },
  ] as const;

  function marketState(symbol: string): "valide" | "bloque" | "scan" {
    let blocked = false;
    for (const acc of [a673, a609]) {
      const m = acc?.markets?.find((x) => x.symbol === symbol);
      const v = (m?.spiderman_verdict || "").toLowerCase();
      const dec = (acc?.decisions?.[symbol] || "").toUpperCase();
      const acct = acc?.account || "";
      const open = (chartTrades?.[acct]?.[symbol] || []).some((t) => t && t.robot === "pi_v102" && !t.closed);
      if (v === "valide" || dec.startsWith("ORDRE") || open) return "valide";
      if (v === "bloque") blocked = true;
    }
    return blocked ? "bloque" : "scan";
  }

  return (
    <section className={`spiderman-hub mode-${mode}`} aria-label="Spiderman v1">
      <div className="spiderman-head">
        <div>
          <div className="kicker">PI v1.02</div>
          <h2>Spiderman v1</h2>
          <p className="small muted">
            Spiderman v1 ne valide plus les entrées de PI v1.02 (Roland 29/12 22:39) : entrée immédiate MA 8, Crash achat dès que la MA 8 atteint 0, Boom vente dès que la MA 8 atteint 94 ou plus. Pause 30 min sur les 4 marchés après chaque trade gagnant.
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

      <div className="spiderman-cross">
        <svg className="spiderman-legs-layer" viewBox="0 0 400 560" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="spTentacle" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#6b778c" />
              <stop offset="42%" stopColor="#243044" />
              <stop offset="100%" stopColor="#0b1220" />
            </linearGradient>
            <linearGradient id="spTentacleShine" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.55" />
              <stop offset="45%" stopColor="#67e8f9" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#020617" stopOpacity="0" />
            </linearGradient>
          </defs>
          {LEGS_HUB.map((leg, i) => {
            const state = marketState(leg.symbol);
            const dur = (0.82 + (i % 4) * 0.12).toFixed(2) + "s";
            const begin = (-i * 0.11).toFixed(2) + "s";
            const centers = state === "valide"
              ? [leg.scan, leg.touch, leg.touch, leg.scan]
              : state === "bloque"
                ? [leg.scan, leg.pull, leg.scan]
                : [leg.scan, leg.scanWave, leg.scan];
            const bodyValues = centers.map((c) => tentacleOutline(c, 36)).join(";");
            const shineValues = centers.map((c) => tentacleOutline(c, 36, 9)).join(";");
            const baseCenter = state === "valide" ? leg.touch : leg.scan;
            const rim = state === "valide" ? (leg.crash ? "#34d399" : "#fbbf24") : state === "bloque" ? "#fb7185" : "#7dd3fc";
            const suckers = tentacleSuckers(baseCenter);
            return (
              <g key={i} className={"spiderman-leg state-" + state}>
                <path d={tentacleOutline(baseCenter, 36)} fill="url(#spTentacle)" stroke={rim} strokeWidth="0.6" strokeOpacity="0.55" strokeLinejoin="round">
                  <animate attributeName="d" values={bodyValues} dur={state === "valide" ? "1.1s" : dur} begin={begin} repeatCount="indefinite" />
                </path>
                <path d={tentacleOutline(baseCenter, 36, 9)} fill="url(#spTentacleShine)" opacity="0.85">
                  <animate attributeName="d" values={shineValues} dur={state === "valide" ? "1.1s" : dur} begin={begin} repeatCount="indefinite" />
                </path>
                {[0.22, 0.38, 0.54, 0.68].map((t, k) => {
                  const pts = centers.map((c) => {
                    const [p0, p1, p2] = parseQuad(c);
                    return quadPoint(p0, p1, p2, t);
                  });
                  const cxValues = pts.map((pt) => pt.x.toFixed(1)).join(";");
                  const cyValues = pts.map((pt) => pt.y.toFixed(1)).join(";");
                  return (
                    <circle key={k} cx={suckers[k].x} cy={suckers[k].y} r={3.1 - k * 0.45} fill="#0b1220" stroke="#cbd5e1" strokeWidth="0.7" opacity="0.85">
                      <animate attributeName="cx" values={cxValues} dur={state === "valide" ? "1.1s" : dur} begin={begin} repeatCount="indefinite" />
                      <animate attributeName="cy" values={cyValues} dur={state === "valide" ? "1.1s" : dur} begin={begin} repeatCount="indefinite" />
                    </circle>
                  );
                })}
                <circle r="3.2" fill={rim} className="spiderman-spark">
                  <animateMotion dur={state === "valide" ? "0.95s" : dur} begin={begin} repeatCount="indefinite" path={baseCenter} />
                </circle>
              </g>
            );
          })}
          {MARKETS_HUB.map((m) => {
            const state = marketState(m.symbol);
            if (state !== "valide") return null;
            const pt = TOUCH_POINT[m.corner];
            return <circle key={m.symbol} cx={pt[0]} cy={pt[1]} r="9" className={m.crash ? "spiderman-touch crash" : "spiderman-touch boom"} />;
          })}
        </svg>

        <div className="spiderman-cross-grid">
          {MARKETS_HUB.slice(0, 2).map((m) => {
            const state = marketState(m.symbol);
            return (
              <article key={m.symbol} className={"spiderman-market " + state}>
                <strong>{m.symbol}</strong>
                <span>PI v1.02 · lot 0,20 (6736239) · lot 2 (6096827)</span>
                <span className="muted">TP 62 pts · pas de stop loss · M1</span>
                <span className="spiderman-market-state">{state === "valide" ? "Spiderman v1 touche : analyse validée" : state === "bloque" ? "Spiderman v1 : bloqué" : "Récepteurs en analyse"}</span>
              </article>
            );
          })}
          <div className="spiderman-center">
            <SpidermanFace smile={smile} />
          </div>
          {MARKETS_HUB.slice(2).map((m) => {
            const state = marketState(m.symbol);
            return (
              <article key={m.symbol} className={"spiderman-market " + state}>
                <strong>{m.symbol}</strong>
                <span>PI v1.02 · lot 0,20 (6736239) · lot 2 (6096827)</span>
                <span className="muted">TP 62 pts · pas de stop loss · M1</span>
                <span className="spiderman-market-state">{state === "valide" ? "Spiderman v1 touche : analyse validée" : state === "bloque" ? "Spiderman v1 : bloqué" : "Récepteurs en analyse"}</span>
              </article>
            );
          })}
        </div>
      </div>

      <div className="spiderman-live">
        <p>
          <strong>État :</strong>{" "}
          {paused ? "en pause manuelle" : activeSignal ? "validation récente" : "en surveillance · trading 24h/24"}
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

// CDC-244 (Roland 28/12/2026) : bilan du jour des bonnes et mauvaises entrees SpikeCounter (affichage seul).
export const GOOD_ENTRY_THRESHOLD_PTS = 100;

export type SpikeEntryEval = {
  entry_time_reu: string;
  time_hm: string;
  side: "sell" | "buy";
  entry_price: number;
  extreme_price: number;
  extreme_time_hm: string;
  extreme_kind: "pic" | "creux";
  gap_pts: number;
  good: boolean;
};

export type SpikeMarketBilan = {
  symbol: string;
  good: number;
  bad: number;
  total: number;
  entries: SpikeEntryEval[];
};

export type SpikeEntryBilan = {
  date_reu?: string;
  threshold_pts?: number;
  updated_at_reu?: string;
  total?: { good: number; bad: number; total: number };
  markets?: Record<string, SpikeMarketBilan>;
} | null;

function fmtPts(v: number): string {
  return Math.round(v).toLocaleString("fr-FR");
}

function bilanCard(sym: string, mk: SpikeMarketBilan | undefined, threshold: number) {
  const good = mk?.good ?? 0;
  const bad = mk?.bad ?? 0;
  const entries = mk?.entries ?? [];
  const state: "valide" | "bloque" | "scan" =
    entries.length === 0 ? "scan" : bad === 0 ? "valide" : "bloque";
  return (
    <article key={sym} className={"spiderman-market spiderman-bilan-card " + state}>
      <strong>{sym}</strong>
      <div className="bilan-counts">
        <span className="bilan-good">✅ {good} bonne{good > 1 ? "s" : ""}</span>
        <span className="bilan-sep">·</span>
        <span className="bilan-bad">❌ {bad} mauvaise{bad > 1 ? "s" : ""}</span>
      </div>
      <span className="muted small">seuil {threshold} pts</span>
      {entries.length === 0 ? (
        <span className="muted small">Aucune entrée aujourd&apos;hui</span>
      ) : (
        <ul className="bilan-entries">
          {entries.map((e) => (
            <li
              key={e.entry_time_reu + "-" + e.entry_price}
              className={e.good ? "is-good" : "is-bad"}
              title={
                e.time_hm +
                " · entrée " +
                fmtPts(e.entry_price) +
                " · " +
                e.extreme_kind +
                " " +
                fmtPts(e.extreme_price) +
                " (" +
                e.extreme_time_hm +
                ") · écart " +
                fmtPts(e.gap_pts) +
                " pts"
              }
            >
              <span>{e.time_hm}</span>
              <span>{fmtPts(e.gap_pts)} pts</span>
              <span>{e.good ? "✅" : "❌"}</span>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
}

export function SpidermanSpikeBilan({ bilan }: { bilan: SpikeEntryBilan }) {
  const threshold = bilan?.threshold_pts ?? GOOD_ENTRY_THRESHOLD_PTS;
  const totGood = bilan?.total?.good ?? 0;
  const totBad = bilan?.total?.bad ?? 0;
  const totAll = bilan?.total?.total ?? 0;
  const smile = totGood > 0 && totBad === 0;
  const mode = totAll === 0 ? "idle" : totBad > 0 ? "block" : "reach";

  const MARKETS_HUB = [
    { symbol: "BOOM_100", corner: "tl", crash: false },
    { symbol: "BOOM_200", corner: "tr", crash: false },
    { symbol: "CRASH_100", corner: "bl", crash: true },
    { symbol: "CRASH_200", corner: "br", crash: true },
  ] as const;

  function cardState(symbol: string): "valide" | "bloque" | "scan" {
    const mk = bilan?.markets?.[symbol];
    if (!mk || mk.total === 0) return "scan";
    return mk.bad === 0 ? "valide" : "bloque";
  }

  return (
    <section className={"spiderman-hub spiderman-bilan-hub mode-" + mode} aria-label="Spiderman v1 — Bilan entrées SpikeCounter du jour">
      <div className="spiderman-head">
        <div>
          <div className="kicker">SpikeCounter</div>
          <h2>Spiderman v1 · Bilan des entrées du jour</h2>
          <p className="small muted">
            Affichage seulement : bonnes et mauvaises entrées du jour (seuil {threshold} pts du vrai pic sur Boom ou du vrai creux sur Crash). Aucune validation ni analyse.
          </p>
        </div>
        <div className="bilan-total-badges">
          <span className="badge ok">✅ {totGood} bonne{totGood > 1 ? "s" : ""}</span>
          <span className="badge err">❌ {totBad} mauvaise{totBad > 1 ? "s" : ""}</span>
          <span className="badge">seuil {threshold} pts</span>
        </div>
      </div>

      <div className="spiderman-cross">
        <svg className="spiderman-legs-layer" viewBox="0 0 400 560" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="spTentacleBilan" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#6b778c" />
              <stop offset="42%" stopColor="#243044" />
              <stop offset="100%" stopColor="#0b1220" />
            </linearGradient>
            <linearGradient id="spTentacleShineBilan" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.55" />
              <stop offset="45%" stopColor="#67e8f9" stopOpacity="0.18" />
              <stop offset="100%" stopColor="#020617" stopOpacity="0" />
            </linearGradient>
          </defs>
          {LEGS_HUB.map((leg, i) => {
            const state = cardState(leg.symbol);
            const dur = (0.82 + (i % 4) * 0.12).toFixed(2) + "s";
            const begin = (-i * 0.11).toFixed(2) + "s";
            const centers = state === "valide"
              ? [leg.scan, leg.touch, leg.touch, leg.scan]
              : state === "bloque"
                ? [leg.scan, leg.pull, leg.scan]
                : [leg.scan, leg.scanWave, leg.scan];
            const bodyValues = centers.map((c) => tentacleOutline(c, 36)).join(";");
            const shineValues = centers.map((c) => tentacleOutline(c, 36, 9)).join(";");
            const baseCenter = state === "valide" ? leg.touch : leg.scan;
            const rim = state === "valide" ? (leg.crash ? "#34d399" : "#fbbf24") : state === "bloque" ? "#fb7185" : "#7dd3fc";
            return (
              <g key={i} className={"spiderman-leg state-" + state}>
                <path d={tentacleOutline(baseCenter, 36)} fill="url(#spTentacleBilan)" stroke={rim} strokeWidth="0.6" strokeOpacity="0.55" strokeLinejoin="round">
                  <animate attributeName="d" values={bodyValues} dur={state === "valide" ? "1.1s" : dur} begin={begin} repeatCount="indefinite" />
                </path>
                <path d={tentacleOutline(baseCenter, 36, 9)} fill="url(#spTentacleShineBilan)" opacity="0.85">
                  <animate attributeName="d" values={shineValues} dur={state === "valide" ? "1.1s" : dur} begin={begin} repeatCount="indefinite" />
                </path>
                {[0.22, 0.38, 0.54, 0.68].map((t, k) => {
                  const pts = centers.map((c) => {
                    const [p0, p1, p2] = parseQuad(c);
                    return quadPoint(p0, p1, p2, t);
                  });
                  const cxValues = pts.map((pt) => pt.x.toFixed(1)).join(";");
                  const cyValues = pts.map((pt) => pt.y.toFixed(1)).join(";");
                  return (
                    <circle key={k} cx={pts[0].x.toFixed(1)} cy={pts[0].y.toFixed(1)} r={(3.6 - k * 0.55).toFixed(1)} fill="#1e293b" stroke={rim} strokeWidth="0.8" strokeOpacity="0.5">
                      <animate attributeName="cx" values={cxValues} dur={state === "valide" ? "1.1s" : dur} begin={begin} repeatCount="indefinite" />
                      <animate attributeName="cy" values={cyValues} dur={state === "valide" ? "1.1s" : dur} begin={begin} repeatCount="indefinite" />
                    </circle>
                  );
                })}
                <circle r="3.2" fill={rim} className="spiderman-spark">
                  <animateMotion dur={state === "valide" ? "0.95s" : dur} begin={begin} repeatCount="indefinite" path={baseCenter} />
                </circle>
              </g>
            );
          })}
          {MARKETS_HUB.map((m) => {
            const state = cardState(m.symbol);
            if (state !== "valide") return null;
            const pt = TOUCH_POINT[m.corner];
            return <circle key={m.symbol} cx={pt[0]} cy={pt[1]} r="9" className={m.crash ? "spiderman-touch crash" : "spiderman-touch boom"} />;
          })}
        </svg>

        <div className="spiderman-cross-grid">
          {MARKETS_HUB.slice(0, 2).map((m) => bilanCard(m.symbol, bilan?.markets?.[m.symbol], threshold))}
          <div className="spiderman-center">
            <SpidermanFace smile={smile} />
          </div>
          {MARKETS_HUB.slice(2).map((m) => bilanCard(m.symbol, bilan?.markets?.[m.symbol], threshold))}
        </div>
      </div>
    </section>
  );
}

export function SpikeEntryBilanBox({ sym, bilan }: { sym: string; bilan: SpikeEntryBilan }) {
  const threshold = bilan?.threshold_pts ?? GOOD_ENTRY_THRESHOLD_PTS;
  const mk = bilan?.markets?.[sym];
  const good = mk?.good ?? 0;
  const bad = mk?.bad ?? 0;
  const entries = mk?.entries ?? [];
  return (
    <div className="spike-bilan-box">
      <div className="spike-bilan-head">
        <strong>Bilan entrées SpikeCounter du jour</strong>
        <span className="bilan-counts">
          <span className="bilan-good">✅ {good} bonne{good > 1 ? "s" : ""}</span>
          <span className="bilan-sep">·</span>
          <span className="bilan-bad">❌ {bad} mauvaise{bad > 1 ? "s" : ""}</span>
          <span className="muted small"> · seuil {threshold} pts</span>
        </span>
      </div>
      {entries.length === 0 ? (
        <p className="muted small" style={{ margin: "4px 0 0" }}>Aucune entrée SpikeCounter aujourd&apos;hui sur {sym.replace("_", " ")}.</p>
      ) : (
        <ul className="spike-bilan-list">
          {entries.map((e) => (
            <li key={e.entry_time_reu + "-" + e.entry_price} className={e.good ? "is-good" : "is-bad"}>
              <span className="sb-time">{e.time_hm}</span>
              <span className="sb-px">{e.side === "sell" ? "vente" : "achat"} {fmtPts(e.entry_price)}</span>
              <span className="sb-ext">{e.extreme_kind} {fmtPts(e.extreme_price)} ({e.extreme_time_hm})</span>
              <span className="sb-gap">écart {fmtPts(e.gap_pts)} pts</span>
              <span className="sb-tag">{e.good ? "✅ bonne" : "❌ mauvaise"}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
