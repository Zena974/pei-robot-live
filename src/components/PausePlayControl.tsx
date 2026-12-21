"use client";

import { useCallback, useEffect, useState } from "react";

// CDC-195 (Roland 21/12) : boutons PAUSE / PLAY.
// PAUSE bloque seulement les NOUVELLES entrees du robot ; les positions ouvertes restent ouvertes avec leur TP.
// PLAY relance les nouveaux trades.

type Robot = "spike" | "pi";

type PauseResponse = {
  requested?: Record<Robot, { paused: boolean; updatedAt: string | null }>;
  report?: {
    lu_a?: string;
    robots?: Record<Robot, { paused_instances?: number; total_instances?: number; accounts?: Record<string, { paused: number; total: number }> }>;
  } | null;
};

const LABEL: Record<Robot, string> = { spike: "Compteur Spikes", pi: "PI" };

export function PausePlayControl({ robot }: { robot: Robot }) {
  const [data, setData] = useState<PauseResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/pause", { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      setData((await r.json()) as PauseResponse);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  }, []);

  useEffect(() => {
    void load();
    const id = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(id);
  }, [load]);

  async function send(paused: boolean) {
    setBusy(true);
    try {
      const r = await fetch("/api/pause", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ robot, paused }),
      });
      if (!r.ok) throw new Error("HTTP " + r.status);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  const requested = data?.requested?.[robot]?.paused ?? null;
  const rep = data?.report?.robots?.[robot];
  const total = rep?.total_instances ?? 0;
  const pausedN = rep?.paused_instances ?? 0;
  let robotState = "état du robot pas encore reçu";
  let robotPaused: boolean | null = null;
  if (total > 0) {
    if (pausedN === total) {
      robotState = "le robot confirme : PAUSE (pas de nouvelle entrée)";
      robotPaused = true;
    } else if (pausedN === 0) {
      robotState = "le robot confirme : trading actif";
      robotPaused = false;
    } else {
      robotState = `le robot confirme : pause sur ${pausedN} / ${total} graphiques`;
    }
  }
  const accounts = rep?.accounts ? Object.entries(rep.accounts) : [];

  return (
    <section className="panel pause-control" aria-label={`Pause et play ${LABEL[robot]}`} data-pause-robot={robot}>
      <div className="pause-head">
        <strong>{LABEL[robot]} — Pause / Play</strong>
        <span className={requested === null ? "badge" : requested ? "badge warn" : "badge ok"}>
          {requested === null ? "…" : requested ? "⏸ Pause demandée" : "▶ Trading autorisé"}
        </span>
        <span className={robotPaused === null ? "badge" : robotPaused ? "badge warn" : "badge ok"}>{robotState}</span>
      </div>
      <div className="pause-buttons">
        <button type="button" className="btn pause-btn" disabled={busy || requested === true} onClick={() => void send(true)}>
          ⏸ Pause
        </button>
        <button type="button" className="btn primary play-btn" disabled={busy || requested === false} onClick={() => void send(false)}>
          ▶ Play
        </button>
      </div>
      <p className="muted small">
        Pause bloque seulement les nouveaux trades de {LABEL[robot]}. Les positions déjà ouvertes restent ouvertes et gardent leur TP. Play relance les nouveaux trades.
        {robot === "pi" ? " Cassure M5 n'est pas concerné." : ""} Le robot applique le changement en quelques secondes.
      </p>
      {accounts.length > 0 && (
        <p className="muted small">
          {accounts.map(([id, a]) => `${id} : ${a.paused > 0 ? `pause ${a.paused}/${a.total}` : `actif ${a.total - a.paused}/${a.total}`}`).join(" · ")}
        </p>
      )}
      {err && <p className="erreur">Commande pause indisponible : {err}</p>}
    </section>
  );
}
