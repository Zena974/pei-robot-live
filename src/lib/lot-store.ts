import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";

// CDC-200 (Roland 22/12) : lot demande pour le compteur de spikes (PEI_SpikeCounter_v100), par compte.
// Le pont MT5 lit ces demandes et ecrit MQL5/Files/PEI_SpikeCounter_lot_override.txt dans le terminal du compte.
// Le robot lit ce fichier chaque seconde : seul le lot des NOUVEAUX trades change, aucune regle de trading.

export const LOT_ACCOUNTS = ["6736239", "6096827", "6695631", "6002856", "6039575", "6778180"] as const;
export type LotAccount = (typeof LOT_ACCOUNTS)[number];

export type LotEntry = { lot: number; updatedAt: string | null };
export type LotState = Record<string, LotEntry>;

export const LOT_MIN = 0.01;
export const LOT_MAX = 1000;

const g = globalThis as typeof globalThis & { __peiLotPool?: Pool; __peiLotReady?: Promise<void> };

function usePostgres(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function filePath(): string {
  const dir = process.env.PEI_DATA_DIR || path.join(process.cwd(), "data");
  return path.join(dir, "spike-lot.json");
}

function pool(): Pool {
  if (!g.__peiLotPool) {
    g.__peiLotPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL?.includes("localhost") ? undefined : { rejectUnauthorized: false },
      max: 2,
    });
  }
  return g.__peiLotPool;
}

async function ensure(): Promise<void> {
  if (!g.__peiLotReady) {
    g.__peiLotReady = pool()
      .query(
        `CREATE TABLE IF NOT EXISTS spike_lot (
          account TEXT PRIMARY KEY,
          lot DOUBLE PRECISION NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
      )
      .then(() => undefined)
      .catch((e) => {
        g.__peiLotReady = undefined;
        throw e;
      });
  }
  return g.__peiLotReady;
}

export function isLotAccount(v: unknown): v is LotAccount {
  return typeof v === "string" && (LOT_ACCOUNTS as readonly string[]).includes(v);
}

/** Accepte un nombre ou une chaine ("0,50" ou "0.50"). Renvoie null si invalide. */
export function parseLot(v: unknown): number | null {
  let n: number;
  if (typeof v === "number") n = v;
  else if (typeof v === "string") {
    const t = v.trim().replace(",", ".");
    if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
    n = Number(t);
  } else return null;
  if (!Number.isFinite(n) || n < LOT_MIN || n > LOT_MAX) return null;
  const r = Math.round(n * 100) / 100;
  if (Math.abs(r - n) > 1e-9) return null;
  return r;
}

async function readFileState(): Promise<LotState> {
  try {
    const raw = JSON.parse(await readFile(filePath(), "utf8")) as LotState;
    const out: LotState = {};
    for (const a of LOT_ACCOUNTS) {
      const e = raw?.[a];
      const lot = e ? parseLot(e.lot) : null;
      if (lot !== null) out[a] = { lot, updatedAt: e.updatedAt ?? null };
    }
    return out;
  } catch {
    return {};
  }
}

export async function getLotState(): Promise<LotState> {
  if (!usePostgres()) return readFileState();
  await ensure();
  const res = await pool().query("SELECT account, lot, updated_at FROM spike_lot");
  const out: LotState = {};
  for (const row of res.rows as { account: string; lot: number; updated_at: Date }[]) {
    if (isLotAccount(row.account)) out[row.account] = { lot: Number(row.lot), updatedAt: new Date(row.updated_at).toISOString() };
  }
  return out;
}

export async function setLot(account: LotAccount, lot: number): Promise<LotState> {
  if (!usePostgres()) {
    const state = await readFileState();
    state[account] = { lot, updatedAt: new Date().toISOString() };
    const file = filePath();
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file + ".tmp", JSON.stringify(state), "utf8");
    await rename(file + ".tmp", file);
    return state;
  }
  await ensure();
  await pool().query(
    `INSERT INTO spike_lot (account, lot, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (account) DO UPDATE SET lot = EXCLUDED.lot, updated_at = NOW()`,
    [account, lot],
  );
  return getLotState();
}
