"use client";

import { useCallback, useEffect, useState } from "react";

// CDC-200 (Roland 22/12) : choix du compte + nouveau lot pour le compteur de spikes (PEI_SpikeCounter_v100).
// Confirmation obligatoire avec le compte et le lot exact avant l'envoi. Seul le lot des nouveaux trades change.

const ACCOUNTS: { id: string; label: string }[] = [
  { id: "6736239", label: "USD" },
  { id: "6096827", label: "EUR" },
  { id: "6695631", label: "EUR" },
  { id: "6002856", label: "USD" },
  { id: "6039575", label: "Cent" },
  { id: "6778180", label: "EUR" },
];

type ChartInfo = { symbol: string; lot: number | null; lot_chart: number | null; override: boolean; reader: boolean; fresh: boolean };
type AcctReport = { charts?: ChartInfo[]; fresh_charts?: number; reader_charts?: number; override_file?: string | null };
type LotResponse = {
  requested?: Record<string, { lot: number; updatedAt: string | null }>;
  report?: { lu_a?: string; accounts?: Record<string, AcctReport> } | null;
};

function parseLot(t: string): number | null {
  const s = t.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n < 0.01 || n > 1000) return null;
  return Math.round(n * 100) / 100;
}

function fmt(n: number | null | undefined): string {
  return n === null || n === undefined ? "—" : n.toFixed(2).replace(".", ",");
}

function currentLot(rep: AcctReport | undefined): number | null {
  const lots = (rep?.charts ?? []).filter((c) => c.fresh && c.lot !== null).map((c) => c.lot as number);
  if (!lots.length) return null;
  return lots[0];
}

export function SpikeLotControl() {
  const [data, setData] = useState<LotResponse | null>(null);
  const [account, setAccount] = useState<string>("6736239");
  const [value, setValue] = useState<string>("");
  const [touched, setTouched] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState<{ account: string; lot: number; at: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/spike-lot", { cache: "no-store" });
      if (!r.ok) throw new Error("HTTP " + r.status);
      setData((await r.json()) as LotResponse);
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

  const rep = data?.report?.accounts?.[account];
  const cur = currentLot(rep);
  const curKey = cur === null ? "" : cur.toFixed(2);

  // pre-remplit le champ avec le lot actuel du compte choisi tant que Roland n'a rien tape
  useEffect(() => {
    if (!touched && !confirming && curKey) setValue(curKey.replace(".", ","));
  }, [account, curKey, touched, confirming]);

  const parsed = parseLot(value);

  function chooseAccount(id: string) {
    setAccount(id);
    setTouched(false);
    setConfirming(false);
    setMsg(null);
    setPending(null);
  }

  async function send() {
    if (parsed === null) return;
    setBusy(true);
    try {
      const r = await fetch("/api/spike-lot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account, lot: parsed }),
      });
      const j = (await r.json().catch(() => ({}))) as { erreur?: string };
      if (!r.ok) throw new Error(j.erreur || "HTTP " + r.status);
      setPending({ account, lot: parsed, at: Date.now() });
      setMsg(`Demande envoyée : ${fmt(parsed)} lot sur ${account}. En attente de la confirmation du robot…`);
      setConfirming(false);
      setTouched(false);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  // etat de synchro
  const fresh = (rep?.charts ?? []).filter((c) => c.fresh);
  const readers = fresh.filter((c) => c.reader).length;
  const applied = pending && pending.account === account && fresh.length > 0 && fresh.every((c) => c.lot !== null && Math.abs((c.lot as number) - pending.lot) < 1e-9);
  const requested = data?.requested?.[account]?.lot ?? null;

  let sync = "";
  if (rep) {
    if (fresh.length === 0) sync = "Robot SpikeCounter pas lu sur ce compte pour l'instant.";
    else if (readers < fresh.length) sync = "Le robot de ce compte n'a pas encore la lecture du lot en direct (redémarrage nécessaire).";
    else sync = `Robot lu sur ${fresh.length} graphique${fresh.length > 1 ? "s" : ""}.`;
  }

  return (
    <section className="panel lot-control" aria-label="Réglage du lot du compteur de spikes" data-lot-control="spike">
      <div className="pause-head">
        <strong>Compteur Spikes — Lot par compte</strong>
        <span className="badge">
          {account} : lot actuel {fmt(cur)}
        </span>
      </div>

      <div className="lot-row">
        <label className="lot-field">
          <span>Compte</span>
          <select value={account} onChange={(e) => chooseAccount(e.target.value)} aria-label="Choisir le compte">
            {ACCOUNTS.map((a) => {
              const l = currentLot(data?.report?.accounts?.[a.id]);
              return (
                <option key={a.id} value={a.id}>
                  {a.id} · {a.label} · lot {fmt(l)}
                </option>
              );
            })}
          </select>
        </label>
        <label className="lot-field">
          <span>Nouveau lot</span>
          <input
            type="text"
            inputMode="decimal"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setTouched(true);
              setConfirming(false);
            }}
            aria-label="Nouveau lot"
            placeholder="ex. 0,50"
          />
        </label>
      </div>

      {!confirming && (
        <div className="pause-buttons">
          <button
            type="button"
            className="btn primary"
            disabled={busy || parsed === null || (cur !== null && Math.abs(parsed - cur) < 1e-9)}
            onClick={() => {
              setMsg(null);
              setConfirming(true);
            }}
          >
            Mettre à jour le lot
          </button>
        </div>
      )}

      {touched && value.trim() !== "" && parsed === null && <p className="erreur">Lot invalide : écris un nombre comme 0,50 ou 2.</p>}

      {confirming && parsed !== null && (
        <div className="lot-confirm" role="alertdialog" aria-label="Confirmation du lot">
          <p>
            <strong>
              Confirmer {fmt(parsed)} lot sur {account} ?
            </strong>
          </p>
          <p className="muted small">
            Lot actuel : {fmt(cur)}. Le nouveau lot s&apos;applique aux prochains trades du compteur de spikes de ce compte seulement.
          </p>
          <div className="pause-buttons">
            <button type="button" className="btn primary" disabled={busy} onClick={() => void send()}>
              Oui, mettre {fmt(parsed)} lot
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => setConfirming(false)}>
              Annuler
            </button>
          </div>
        </div>
      )}

      {pending && pending.account === account && (
        <p className={applied ? "lot-ok" : "muted"}>
          {applied
            ? `✅ Lot appliqué : ${fmt(pending.lot)} lot sur ${account} (confirmé par le robot sur ${fresh.length} graphique${fresh.length > 1 ? "s" : ""}).`
            : msg}
        </p>
      )}
      {!pending && requested !== null && cur !== null && Math.abs(requested - cur) > 1e-9 && (
        <p className="muted small">
          Dernière demande : {fmt(requested)} lot — le robot indique encore {fmt(cur)}.
        </p>
      )}
      {sync && <p className="muted small">{sync}</p>}
      <p className="muted small">Change seulement le lot des nouveaux trades du compteur de spikes du compte choisi. Les règles, le TP {account === "6778180" ? 62 : 63}, le SL et les positions ouvertes ne changent pas.</p>
      {err && <p className="erreur">Réglage du lot indisponible : {err}</p>}
    </section>
  );
}
