"use client";

import { useEffect, useRef } from "react";
import { alignmentReport, buildDialogueTurns, fmt1, verifierVerdict } from "@/lib/alignment";
import type { MarketState, TradeRecord } from "@/lib/types";

/** Radio v10 · Dialogue Duo : 2e robot « Vérificateur MACD (12, 26, 9) » (chien cyber) avec bouche animée synchronisée à sa parole. */
// Affichage seulement : dialogue affiche pour le compte 6736239, aligne sur PI v1.02 (aucun signal ajoute).
const PI_DIALOGUE: { who: 1 | 2; text: string }[] = [
  { who: 1, text: "PI v1.02 sur les 4 marchés en M1 : lot 0,02, TP 62 pts, pas de stop loss." },
  { who: 2, text: "PI v1.02 · entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · lot 0,02 · TP 62 pts · pas de stop loss · M1 · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché." },
];

// CDC-259 (Roland 30/12/2026) : sur la vue du compte 6778180, le 2e robot parle d'Ichimoku v105 (affichage seulement).
const V105_DIALOGUE: { who: 1 | 2; text: string }[] = [
  { who: 1, text: "Ichimoku v105 sur Boom 100 et Crash 100 en M1 : 1 position de 0,01 lot, TP 62 pts, pas de stop loss." },
  { who: 2, text: "Ichimoku v105 · retournements des deux lignes sur la même bougie M1 clôturée : Boom 100 vend quand la verte et la rouge redescendent ensemble (verte ≥ 84 et rouge ≥ 74 sur la bougie précédente) ; Crash 100 achète quand la verte et la rouge remontent ensemble (verte ≤ 15 et rouge ≤ 26 sur la bougie précédente). Une entrée par sommet ou creux." },
];
const V105_TEXT = "Ichimoku (30, 2, 40) · retournements des deux lignes sur la même bougie M1 clôturée · Boom 100 vend quand la verte et la rouge redescendent ensemble (verte ≥ 84 et rouge ≥ 74 sur la bougie précédente) · Crash 100 achète quand la verte et la rouge remontent ensemble (verte ≤ 15 et rouge ≤ 26 sur la bougie précédente) · une entrée par sommet ou creux · 1 position de 0,01 lot · TP 62 pts · pas de stop loss · M1";

export function VerifierRobot({
  markets,
  trades,
  speaking,
  activeSpeaker,
  accountLabel,
  onPlayDialogue,
  dialoguePlaying = false,
  piLabels = false,
  v105Labels = false,
}: {
  markets: MarketState[];
  trades: TradeRecord[];
  speaking: boolean;
  activeSpeaker?: 1 | 2 | null;
  accountLabel?: string;
  onPlayDialogue?: () => void;
  dialoguePlaying?: boolean;
  piLabels?: boolean;
  v105Labels?: boolean;
}) {
  const robotLabels = piLabels || v105Labels;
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
        <div className={`avatar-figure verifier-figure${speaking ? " is-speaking" : ""}`} role="img" aria-label="2e robot vérificateur MACD">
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
              aria-label="2e Robot · Vérificateur MACD animé"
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
            {v105Labels ? "2e Robot · Ichimoku v105 · retournements 84/74 et 15/26" : robotLabels ? "2e Robot · PI v1.02 · MA 8" : "2e Robot · Vérificateur MACD (12, 26, 9)"}
            {speaking && <span className="speaking-tag">🗣️ En train de parler</span>}
          </div>
          {v105Labels ? (
            <p className="muted small">Ichimoku v105 (PEI_Ichimoku_v105) · compte 6778180 · magic 778520 · {V105_TEXT}{accountLabel ? ` · ${accountLabel}` : ""}</p>
          ) : robotLabels ? (
            <p className="muted small">PI v1.02 (PEI_BoomCrash_Auto_v102) · lot 0,02 · TP 62 pts · pas de stop loss · M1 · entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché{accountLabel ? ` · ${accountLabel}` : ""}</p>
          ) : (
            <p className="muted small">Rôle : confirme au 1er robot le signal MACD (pic/creux + croisement){accountLabel ? ` · ${accountLabel}` : ""}</p>
          )}
          <span className={`verifier-pill ${verdict.tone}`} aria-live="polite">{v105Labels ? "Ichimoku v105 · retournements aux niveaux" : robotLabels ? "PI v1.02 · MA 8 seule" : verdict.pill}</span>
          <p className="verifier-msg">{v105Labels ? `Conditions Ichimoku v105 : ${V105_TEXT}.` : robotLabels ? "Conditions PI v1.02 : lot 0,02 · TP 62 pts · pas de stop loss · M1 · entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché." : verdict.message}</p>
          {!robotLabels && verdict.details.map((d) => (
            <p className="small verifier-detail" key={d}>{d}</p>
          ))}
        </div>
      </div>

      {!robotLabels && <div className="verifier-markets" aria-label="Alignement des 4 marchés">
        {report.rows.map((r) => (
          <div className={`vm ${robotLabels ? "wait" : r.aligned ? "ok" : "wait"}`} key={r.symbol} title={robotLabels ? "PI v1.02 · lot 0,02 · TP 62 pts · pas de stop loss · M1 · entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché" : r.known ? `${r.side === "VENTE" ? "Pic" : "Creux"} MACD ${fmt1(r.waveExtreme)} · seuil ${r.side === "VENTE" ? "" : "-"}${fmt1(r.threshold)}` : "Données pas encore reçues"}>
            <strong>{robotLabels ? r.symbol : `${r.aligned ? "✅" : "⏳"} ${r.symbol}`}</strong>
            {robotLabels ? (
              <>
                <span>PI v1.02 · lot 0,02</span>
                <span className="muted">TP 62 pts · pas de stop loss · M1</span>
              </>
            ) : (
              <>
                <span>{r.side === "VENTE" ? "Vente" : "Achat"} · {r.known ? `${r.passed}/3` : "—"}</span>
                <span className="muted">{r.side === "VENTE" ? "Pic" : "Creux"} {fmt1(r.waveExtreme)}</span>
              </>
            )}
          </div>
        ))}
        {report.rows.length === 0 && <p className="muted small">Aucun marché reçu pour le moment.</p>}
      </div>}
      {v105Labels ? (
        <p className="muted small verifier-rules">Ichimoku v105 sur BOOM_100 et CRASH_100 · {V105_TEXT}.</p>
      ) : robotLabels ? (
        <p className="muted small verifier-rules">PI v1.02 sur BOOM_100, BOOM_200, CRASH_100 et CRASH_200 · Lot 0,02 · TP 62 pts · pas de stop loss · M1 · entrée immédiate MA 8 (Crash : achat dès que la MA 8 atteint 0 ; Boom : vente dès que la MA 8 atteint 94 ou plus ; bougies M1 clôturées) · échelle 0-100 sur 70 bougies M1 sur Boom, 60 sur Crash · Pause 30 min après 425 points de gain (≈ 20 € sur le petit compte), par marché.</p>
      ) : (
        <p className="muted small verifier-rules">Vérifications MACD (12, 26, 9) : 1) sens de la vague · 2) BOOM : pic vers le haut au-dessus du seuil (Boom 100 : 101,5 · Boom 200 : 146,1), CRASH : creux vers le bas sous le seuil (Crash 100 : -100,4 · Crash 200 : -120,0) · 3) croisement MACD/Signal (baissier pour vendre BOOM, haussier pour acheter CRASH). Lot 0,01 · TP 200 points · sans SL.</p>
      )}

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
        {(v105Labels ? V105_DIALOGUE : robotLabels ? PI_DIALOGUE : turns).map((t, i) => (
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
