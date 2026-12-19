"use client";

import { alignmentReport, buildDialogueTurns, fmt1, verifierVerdict } from "@/lib/alignment";
import type { MarketState, TradeRecord } from "@/lib/types";

/** Radio v9 · Duo Robots : 2e robot « Vérificateur Alignement » (chien cyber) + dialogue en direct des 2 robots. */
export function VerifierRobot({
  markets,
  trades,
  speaking,
  accountLabel,
}: {
  markets: MarketState[];
  trades: TradeRecord[];
  speaking: boolean;
  accountLabel?: string;
}) {
  const report = alignmentReport(markets);
  const verdict = verifierVerdict(report);
  const turns = buildDialogueTurns(markets, trades);
  return (
    <div className={`verifier${speaking ? " is-speaking" : ""} tone-${verdict.tone}`}>
      <div className="verifier-head">
        <div className={`avatar-figure verifier-figure${speaking ? " is-speaking" : ""}`} role="img" aria-label="2e robot vérificateur alignement">
          <div className="avatar-ring verifier-ring">
            <img src="/robot-verificateur.jpg" alt="2e Robot · Vérificateur Alignement" loading="eager" />
            <span className="avatar-live-dot" title="En direct" />
          </div>
          <div className="avatar-wave" aria-hidden="true">
            {[0, 1, 2, 3, 4, 5, 6].map((i) => (
              <span key={i} className={`aw aw${i + 1}`} />
            ))}
          </div>
        </div>
        <div className="verifier-copy">
          <div className="kicker">2e Robot · Vérificateur Alignement</div>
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
        <div className="kicker">Dialogue des 2 robots</div>
        {turns.map((t, i) => (
          <div className={`duo-turn who-${t.who}`} key={i}>
            <img className="duo-avatar" src={t.who === 1 ? "/avatar-trader-974.jpg" : "/robot-verificateur.jpg"} alt="" aria-hidden="true" />
            <div className="duo-bubble">
              <span className="duo-who">{t.who === 1 ? "1er Robot" : "2e Robot · Vérificateur"}</span>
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
