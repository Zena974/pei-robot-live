import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";

// CDC-195 (Roland 21/12) : etat demande des boutons PAUSE / PLAY pour le compteur de spikes et le PI.
// pause = bloque seulement les NOUVELLES entrees ; les positions ouvertes restent ouvertes avec leur TP.
// Cassure M5 n'est pas concerne.

export type PauseRobot = "spike" | "pi";
export const PAUSE_ROBOTS: readonly PauseRobot[] = ["spike", "pi"];

export type PauseEntry = { paused: boolean; updatedAt: string | null };
export type PauseState = Record<PauseRobot, PauseEntry>;

const g = globalThis as typeof globalThis & { __peiPausePool?: Pool; __peiPauseReady?: Promise<void> };

function usePostgres(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function filePath(): string {
  const dir = process.env.PEI_DATA_DIR || path.join(process.cwd(), "data");
  return path.join(dir, "robot-pause.json");
}

function empty(): PauseState {
  return { spike: { paused: false, updatedAt: null }, pi: { paused: false, updatedAt: null } };
}

function pool(): Pool {
  if (!g.__peiPausePool) {
    g.__peiPausePool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL?.includes("localhost") ? undefined : { rejectUnauthorized: false },
      max: 2,
    });
  }
  return g.__peiPausePool;
}

async function ensure(): Promise<void> {
  if (!g.__peiPauseReady) {
    g.__peiPauseReady = pool()
      .query(
        `CREATE TABLE IF NOT EXISTS robot_pause (
          robot TEXT PRIMARY KEY,
          paused BOOLEAN NOT NULL DEFAULT FALSE,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
      )
      .then(() => undefined)
      .catch((e) => {
        g.__peiPauseReady = undefined;
        throw e;
      });
  }
  return g.__peiPauseReady;
}

async function readFileState(): Promise<PauseState> {
  try {
    const raw = JSON.parse(await readFile(filePath(), "utf8")) as Partial<PauseState>;
    const out = empty();
    for (const r of PAUSE_ROBOTS) {
      if (raw[r]) out[r] = { paused: Boolean(raw[r]?.paused), updatedAt: raw[r]?.updatedAt ?? null };
    }
    return out;
  } catch {
    return empty();
  }
}

export async function getPauseState(): Promise<PauseState> {
  if (!usePostgres()) return readFileState();
  await ensure();
  const res = await pool().query("SELECT robot, paused, updated_at FROM robot_pause");
  const out = empty();
  for (const row of res.rows as { robot: string; paused: boolean; updated_at: Date }[]) {
    if (row.robot === "spike" || row.robot === "pi") {
      out[row.robot] = { paused: Boolean(row.paused), updatedAt: new Date(row.updated_at).toISOString() };
    }
  }
  return out;
}

export async function setPause(robot: PauseRobot, paused: boolean): Promise<PauseState> {
  if (!usePostgres()) {
    const state = await readFileState();
    state[robot] = { paused, updatedAt: new Date().toISOString() };
    const file = filePath();
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file + ".tmp", JSON.stringify(state), "utf8");
    await rename(file + ".tmp", file);
    return state;
  }
  await ensure();
  await pool().query(
    `INSERT INTO robot_pause (robot, paused, updated_at) VALUES ($1, $2, NOW())
     ON CONFLICT (robot) DO UPDATE SET paused = EXCLUDED.paused, updated_at = NOW()`,
    [robot, paused],
  );
  return getPauseState();
}
