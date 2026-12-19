"use client";

import { useEffect, useRef } from "react";
import { alignmentReport, buildDialogueTurns, fmt1, verifierVerdict } from "@/lib/alignment";
import type { MarketState, TradeRecord } from "@/lib/types";

/** Radio v10 · Dialogue Duo : 2e robot « Vérificateur Alignement » (chien cyber) avec bouche animée synchronisée à sa parole. */
export function VerifierRobot({
  markets,
  trades,
  speaking,
  activeSpeaker,
  accountLabel,
  onPlayDialogue,
  dialoguePlaying = false,
}: {
  markets: MarketState[];
  trades: TradeRecord[];
  speaking: boolean;
  activeSpeaker?: 1 | 2 | null;
  accountLabel?: string;
  onPlayDialogue?: () => void;
  dialoguePlaying?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const report = alignmentReport(markets);
  const verdict = verifierVerdict(report);
  const turns = buildDialogueTurns(markets, trades);

  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (speaking) v.play().catch(() => undefined);
  }, [speaking]);

  return (
    <div className={`verifier${speaking ? " is-speaking" : ""} tone-${verdict.tone}`}>
      <div className="verifier-head">
        <div className={`avatar-figure verifier-figure${speaking ? " is-speaking" : ""}`} role="img" aria-label="2e robot vérificateur alignement">
          <div className="avatar-ring verifier-ring">
            <video
              ref={videoRef}
              data-speaker-video="2"
              className="avatar-video object-cover"
              src="/robot-verificateur.mp4?v=1"
              poster="/robot-verificateur.jpg?v=1"
              autoPlay
              loop
              muted
              playsInline
              preload="auto"
              aria-label="2e Robot · Vérificateur Alignement animé"
            />
            <img
              className="avatar-still verifier-still"
              src="/robot-verificateur.jpg?v=1"
              alt=""
              aria-hidden="true"
            />
            <span className="avatar-live-dot" title="En direct" />
          </div>
          <div className="avatar-wave" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <span key={i} className={`aw aw${i + 1}`} />
            ))}
          </div>
        </div>
        <div className="verifier-copy">
          <div className="kicker">
            2e Robot · Vérificateur Alignement
            {speaking && <span className="speaking-tag">🗣️ En train de parler</span>}
          </div>
          <p className="muted small">Rôle : confirme au 1er robot quand tout est aligné{accountLabel ? ` · ${accountLabel}` : ""}</p>
          <span className={`verifier-pill ${verdict.tone}`} aria-live="polite">{verdict.pill}</span>
          <p className="verifier-msg">{verdict.message}</p>
          {verdict.details.map((d) => (
            <p className="small verifier-detail" key={d}>{d}</p>
          ))}
        </div>
      </div>

      <div className="verifier-markets" aria-label="Alignement des 4 marchés">
        {report.rows.map((r) => (
          <div className={`vm ${r.aligned ? "ok" : "wait"}`} key={r.symbol} title={r.known ? `ADX ${fmt1(r.adx)} · +DI ${fmt1(r.plusDi)} · -DI ${fmt1(r.minusDi)}` : "Données pas encore reçues"}>
            <strong>{r.aligned ? "✅" : "⏳"} {r.symbol}</strong>
            <span>{r.side === "VENTE" ? "Vente" : "Achat"} · {r.known ? `${r.passed}/3` : "—"}</span>
            <span className="muted">ADX {fmt1(r.adx)}</span>
          </div>
        ))}
        {report.rows.length === 0 && <p className="muted small">Aucun marché reçu pour le moment.</p>}
      </div>
      <p className="muted small verifier-rules">Règles vérifiées : ADX(14) ≥ 25 · BOOM vente : -DI &gt; +DI et MACD baissier · CRASH achat : +DI &gt; -DI et MACD haussier.</p>

      <div className="duo-dialogue" aria-label="Dialogue des 2 robots">
        <div className="duo-dialogue-head">
          <div className="kicker">Dialogue des 2 robots</div>
          {onPlayDialogue && (
            <button
              type="button"
              className={dialoguePlaying ? "btn danger small-btn" : "btn primary small-btn"}
              onClick={onPlayDialogue}
            >
              {dialoguePlaying ? "⏹️ Arrêter le dialogue" : "🎙️ Écouter le dialogue des 2 robots"}
            </button>
          )}
        </div>
        {turns.map((t, i) => (
          <div className={`duo-turn who-${t.who}${activeSpeaker === t.who ? " is-active" : ""}`} key={i}>
            <img className="duo-avatar" src={t.who === 1 ? "/avatar-trader-974.jpg" : "/robot-verificateur.jpg"} alt="" aria-hidden="true" />
            <div className="duo-bubble">
              <span className="duo-who">
                {t.who === 1 ? "1er Robot" : "2e Robot · Vérificateur"}
                {activeSpeaker === t.who ? " · 🗣️" : ""}
              </span>
              {t.text.split("\n").map((line, j) => (
                <p key={j}>{line}</p>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
