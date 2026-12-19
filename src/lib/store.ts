import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";
import { buildCommentary } from "./commentary";
import { seedBundle, SEED_ACCOUNT_ID } from "./seed";
import { verifyEntry } from "./strategy";
import type {
  AccountBundle,
  AccountRecord,
  AccountSnapshot,
  AccountStatus,
  AgentEvent,
  LiveAccount,
  IndicatorPoint,
  MarketState,
  PricePoint,
  MarketSymbol,
  TelemetryResponse,
  TradeRecord,
  TradeStatus,
  VoiceLine,
} from "./types";
import { MARKETS } from "./types";
import { isStale } from "./time";

interface DurableState {
  accounts: AccountRecord[];
  bundles: Record<string, AccountBundle>;
}

const globalStore = globalThis as typeof globalThis & {
  __peiStore?: { ready: Promise<void>; pg?: Pool; memory?: DurableState; queue: Promise<unknown> };
};

function slot() {
  if (!globalStore.__peiStore) {
    globalStore.__peiStore = { ready: Promise.resolve(), queue: Promise.resolve() };
  }
  return globalStore.__peiStore;
}

function dataFile(): string {
  const dir = process.env.PEI_DATA_DIR || path.join(process.cwd(), "data");
  return path.join(dir, "pei-live.json");
}

function usePostgres(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

function productionWithoutDb(): boolean {
  return Boolean(process.env.CURSOR_APP_ID) && !process.env.DATABASE_URL;
}

async function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const state = slot();
  const run = state.queue.then(fn, fn);
  state.queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function emptyLive(): AccountSnapshot {
  return { account: null, markets: [], updatedAt: null, seeded: false, seedLabel: null };
}

function bundleFor(meta: AccountRecord, existing?: AccountBundle): AccountBundle {
  if (existing) return { ...existing, meta };
  return { meta, live: emptyLive(), trades: [], agentLog: [], voice: [] };
}

async function loadFile(): Promise<DurableState> {
  try {
    const raw = await readFile(dataFile(), "utf8");
    return JSON.parse(raw) as DurableState;
  } catch {
    const seeded = seedBundle();
    return { accounts: [seeded.meta], bundles: { [seeded.meta.id]: seeded } };
  }
}

async function saveFile(state: DurableState): Promise<void> {
  const file = dataFile();
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  await writeFile(tmp, JSON.stringify(state), "utf8");
  await rename(tmp, file);
}

function pgPool(): Pool {
  const state = slot();
  if (!state.pg) {
    state.pg = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DATABASE_URL?.includes("localhost") ? undefined : { rejectUnauthorized: false },
      max: 4,
    });
  }
  return state.pg;
}

async function ensurePostgres(): Promise<void> {
  const pool = pgPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY,
      login TEXT NOT NULL,
      label TEXT NOT NULL,
      server TEXT NOT NULL,
      currency TEXT NOT NULL,
      leverage TEXT NOT NULL DEFAULT '1:2000',
      strategy TEXT NOT NULL,
      autonomous BOOLEAN NOT NULL DEFAULT TRUE,
      status TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS snapshots (
      account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL
    );
    CREATE TABLE IF NOT EXISTS trades (
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      ticket TEXT NOT NULL,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL,
      PRIMARY KEY (account_id, ticket)
    );
    CREATE TABLE IF NOT EXISTS agent_events (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      at TIMESTAMPTZ NOT NULL,
      kind TEXT NOT NULL,
      text TEXT NOT NULL,
      source TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS voice_lines (
      id TEXT PRIMARY KEY,
      account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      at TIMESTAMPTZ NOT NULL,
      text TEXT NOT NULL,
      speak_now BOOLEAN NOT NULL DEFAULT FALSE,
      cue TEXT,
      market TEXT
    );
    ALTER TABLE voice_lines ADD COLUMN IF NOT EXISTS cue TEXT;
    ALTER TABLE voice_lines ADD COLUMN IF NOT EXISTS market TEXT;
  `);
  const count = await pool.query("SELECT COUNT(*)::int AS n FROM accounts");
  if (count.rows[0].n === 0) {
    await persistBundle(seedBundle(), true);
  }
}

async function persistBundle(bundle: AccountBundle, replaceMeta: boolean): Promise<void> {
  if (!usePostgres()) {
    const state = slot().memory ?? (await loadFile());
    const idx = state.accounts.findIndex((a) => a.id === bundle.meta.id);
    if (idx >= 0) state.accounts[idx] = bundle.meta;
    else state.accounts.push(bundle.meta);
    state.bundles[bundle.meta.id] = bundle;
    slot().memory = state;
    await saveFile(state);
    return;
  }
  const pool = pgPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (replaceMeta) {
      await client.query(
        `INSERT INTO accounts (id, login, label, server, currency, leverage, strategy, autonomous, status, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (id) DO UPDATE SET
           login = EXCLUDED.login,
           label = EXCLUDED.label,
           server = EXCLUDED.server,
           currency = EXCLUDED.currency,
           leverage = EXCLUDED.leverage,
           strategy = EXCLUDED.strategy,
           autonomous = EXCLUDED.autonomous,
           status = EXCLUDED.status`,
        [
          bundle.meta.id,
          bundle.meta.login,
          bundle.meta.label,
          bundle.meta.server,
          bundle.meta.currency,
          bundle.meta.leverage,
          bundle.meta.strategy,
          bundle.meta.autonomous,
          bundle.meta.status,
          bundle.meta.createdAt,
        ],
      );
    }
    if (bundle.live.updatedAt) {
      await client.query(
        `INSERT INTO snapshots (account_id, payload, updated_at)
         VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (account_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at`,
        [bundle.meta.id, JSON.stringify(bundle.live), bundle.live.updatedAt],
      );
    }
    for (const trade of bundle.trades) {
      await client.query(
        `INSERT INTO trades (account_id, ticket, payload, updated_at)
         VALUES ($1,$2,$3::jsonb,$4)
         ON CONFLICT (account_id, ticket) DO UPDATE SET payload = EXCLUDED.payload, updated_at = EXCLUDED.updated_at`,
        [bundle.meta.id, trade.ticket, JSON.stringify(trade), new Date().toISOString()],
      );
    }
    for (const event of bundle.agentLog) {
      await client.query(
        `INSERT INTO agent_events (id, account_id, at, kind, text, source)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (id) DO NOTHING`,
        [event.id, event.accountId, event.at, event.kind, event.text, event.source],
      );
    }
    for (const line of bundle.voice) {
      await client.query(
        `INSERT INTO voice_lines (id, account_id, at, text, speak_now, cue, market)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO UPDATE SET speak_now = EXCLUDED.speak_now, cue = EXCLUDED.cue, market = EXCLUDED.market`,
        [line.id, line.accountId, line.at, line.text, line.speakNow, line.cue ?? null, line.market ?? null],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

async function loadPostgres(): Promise<DurableState> {
  const pool = pgPool();
  const accounts = await pool.query("SELECT * FROM accounts ORDER BY created_at ASC");
  const snapshots = await pool.query("SELECT account_id, payload FROM snapshots");
  const trades = await pool.query("SELECT account_id, payload FROM trades");
  const events = await pool.query("SELECT * FROM agent_events ORDER BY at ASC");
  const voice = await pool.query("SELECT * FROM voice_lines ORDER BY at ASC");

  const bundles: Record<string, AccountBundle> = {};
  const metas: AccountRecord[] = accounts.rows.map((row) => ({
    id: row.id,
    login: row.login,
    label: row.label,
    server: row.server,
    currency: row.currency,
    leverage: row.leverage,
    strategy: row.strategy,
    autonomous: row.autonomous,
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
  }));
  for (const meta of metas) bundles[meta.id] = bundleFor(meta);
  for (const row of snapshots.rows) {
    if (bundles[row.account_id]) bundles[row.account_id].live = row.payload as AccountSnapshot;
  }
  for (const row of trades.rows) {
    if (bundles[row.account_id]) bundles[row.account_id].trades.push(row.payload as TradeRecord);
  }
  for (const row of events.rows) {
    if (!bundles[row.account_id]) continue;
    bundles[row.account_id].agentLog.push({
      id: row.id,
      accountId: row.account_id,
      at: new Date(row.at).toISOString(),
      kind: row.kind,
      text: row.text,
      source: row.source,
    });
  }
  for (const row of voice.rows) {
    if (!bundles[row.account_id]) continue;
    bundles[row.account_id].voice.push({
      id: row.id,
      accountId: row.account_id,
      at: new Date(row.at).toISOString(),
      text: row.text,
      speakNow: row.speak_now,
      cue: row.cue ?? undefined,
      market: row.market ?? undefined,
    });
  }
  for (const bundle of Object.values(bundles)) {
    bundle.trades.sort((a, b) => b.time.localeCompare(a.time));
  }
  return { accounts: metas, bundles };
}

export async function ensureStore(): Promise<void> {
  if (productionWithoutDb()) {
    throw new Error("DATABASE_URL manquant");
  }
  const state = slot();
  state.ready = state.ready.then(async () => {
    if (usePostgres()) await ensurePostgres();
    else if (!state.memory) {
      state.memory = await loadFile();
      if (!state.memory.bundles[SEED_ACCOUNT_ID]) {
        const seeded = seedBundle();
        state.memory.accounts.unshift(seeded.meta);
        state.memory.bundles[seeded.meta.id] = seeded;
      }
      await saveFile(state.memory);
    }
  });
  await state.ready;
}

async function readState(): Promise<DurableState> {
  await ensureStore();
  if (usePostgres()) return loadPostgres();
  return slot().memory ?? (await loadFile());
}

function latestUpdate(bundles: AccountBundle[]): string | null {
  const times = bundles.map((b) => b.live.updatedAt).filter((v): v is string => Boolean(v));
  if (times.length === 0) return null;
  return times.sort().at(-1) ?? null;
}

export async function getTelemetry(accountId?: string): Promise<TelemetryResponse> {
  const state = await readState();
  let bundles = state.accounts.map((meta) => bundleFor(meta, state.bundles[meta.id]));
  if (accountId) bundles = bundles.filter((b) => b.meta.id === accountId);
  const updatedAt = latestUpdate(bundles);
  return { updatedAt, stale: isStale(updatedAt), accounts: bundles };
}

export async function listAccounts(): Promise<AccountRecord[]> {
  const state = await readState();
  return state.accounts;
}

function asNumber(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function asBool(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1 || value === "1") return true;
  if (value === "false" || value === 0 || value === "0") return false;
  return fallback;
}

function normalizeMarket(raw: Record<string, unknown>, previous?: MarketState): MarketState | null {
  const symbol = String(raw.symbol || raw.marche || "") as MarketSymbol;
  if (!MARKETS.includes(symbol)) return null;
  const direction = symbol.startsWith("BOOM") ? "VENTE seule" : "ACHAT seul";
  const market: MarketState = {
    symbol,
    direction: (raw.direction as MarketState["direction"]) || previous?.direction || direction,
    timeframe: "M5",
    lookback: asNumber(raw.lookback, previous?.lookback ?? 12),
    lot: asNumber(raw.lot, previous?.lot ?? 0.01),
    tp: asNumber(raw.tp ?? raw.TP, previous?.tp ?? (symbol === "CRASH_200" ? 300 : 200)),
    sl: asNumber(raw.sl ?? raw.SL, previous?.sl ?? (symbol === "CRASH_200" ? 300 : 200)),
    bid: asNumber(raw.bid, previous?.bid ?? 0),
    ask: asNumber(raw.ask, previous?.ask ?? 0),
    spread: asNumber(raw.spread, previous?.spread ?? 0),
    spreadMax: asNumber(raw.spreadMax ?? raw.spread_max, previous?.spreadMax ?? 40),
    positions: asNumber(raw.positions, previous?.positions ?? 0),
    close1: asNumber(raw.close1, previous?.close1 ?? 0),
    niveau: asNumber(raw.niveau, previous?.niveau ?? 0),
    derniereAction: String(raw.derniere_action ?? raw.derniereAction ?? previous?.derniereAction ?? "—"),
  };
  const h1Keys = ["h1Open", "h1High", "h1Low", "h1Close", "h1Bars", "h1PrevOpen", "h1PrevHigh", "h1PrevLow", "h1PrevClose"] as const;
  for (const key of h1Keys) {
    const value = raw[key] !== undefined ? Number(raw[key]) : previous?.[key];
    if (typeof value === "number" && Number.isFinite(value)) market[key] = value;
  }
  const h1Start = typeof raw.h1Start === "string" ? raw.h1Start : previous?.h1Start;
  if (h1Start) market.h1Start = h1Start;
  const indKeys = ["macd", "macdSignal", "macdHist", "adx", "plusDi", "minusDi"] as const;
  for (const key of indKeys) {
    const value = raw[key] !== undefined && raw[key] !== null ? Number(raw[key]) : previous?.[key];
    if (typeof value === "number" && Number.isFinite(value)) market[key] = value;
  }
  const indicatorTf = typeof raw.indicatorTf === "string" ? raw.indicatorTf : previous?.indicatorTf;
  if (indicatorTf) market.indicatorTf = indicatorTf;
  const indicatorTime = typeof raw.indicatorTime === "string" ? raw.indicatorTime : previous?.indicatorTime;
  if (indicatorTime) market.indicatorTime = indicatorTime;
  const series = normalizeIndicatorSeries(raw.indicatorSeries);
  if (series) market.indicatorSeries = series;
  else if (previous?.indicatorSeries) market.indicatorSeries = previous.indicatorSeries;
  const history = normalizeHistory(raw.history ?? raw.historique);
  if (history) market.history = history;
  else if (previous?.history) market.history = previous.history;
  return market;
}

function normalizeIndicatorSeries(value: unknown): IndicatorPoint[] | null {
  if (!Array.isArray(value)) return null;
  const out: IndicatorPoint[] = [];
  for (const item of value) {
    let vals: unknown[] | null = null;
    if (Array.isArray(item)) vals = item;
    else if (item && typeof item === "object") {
      const rec = item as Record<string, unknown>;
      vals = [rec.hist ?? rec.macdHist, rec.macd, rec.signal ?? rec.macdSignal, rec.adx, rec.plusDi, rec.minusDi];
    }
    if (!vals || vals.length < 6) continue;
    const nums = vals.slice(0, 6).map((v) => Number(v));
    if (nums.some((v) => !Number.isFinite(v))) continue;
    out.push(nums as IndicatorPoint);
  }
  return out.length > 0 ? out.slice(-60) : null;
}

function normalizeHistory(value: unknown): PricePoint[] | null {
  if (!Array.isArray(value)) return null;
  const points: PricePoint[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    const bid = Number(rec.bid);
    if (!Number.isFinite(bid) || bid <= 0) continue;
    const niveau = Number(rec.niveau);
    points.push({ t: String(rec.t ?? rec.time ?? ""), bid, niveau: Number.isFinite(niveau) ? niveau : 0 });
  }
  return points.slice(-120);
}

function normalizeTrade(raw: Record<string, unknown>): TradeRecord | null {
  const ticket = String(raw.ticket ?? "");
  const market = String(raw.market ?? raw.marche ?? "") as MarketSymbol;
  if (!ticket || !MARKETS.includes(market)) return null;
  const statusRaw = String(raw.status ?? raw.statut ?? "Ouvert");
  const status: TradeStatus = ["Ouvert", "TP", "SL", "Fermé"].includes(statusRaw)
    ? (statusRaw as TradeStatus)
    : "Fermé";
  const sideRaw = String(raw.side ?? raw.sens ?? "VENTE").toUpperCase();
  const trade: TradeRecord = {
    ticket,
    time: String(raw.time ?? raw.heure ?? new Date().toISOString()),
    market,
    side: sideRaw.startsWith("A") ? "ACHAT" : "VENTE",
    lot: asNumber(raw.lot, 0.01),
    entry: asNumber(raw.entry ?? raw.entree ?? raw.prix, 0),
    sl: asNumber(raw.sl ?? raw.SL, 0),
    tp: asNumber(raw.tp ?? raw.TP, 0),
    status,
    pnl: raw.pnl === null || raw.pnl === undefined ? null : asNumber(raw.pnl),
    entryCheck: String(raw.entryCheck ?? raw.controle ?? raw.controle_entree ?? ""),
    close1: raw.close1 === undefined ? undefined : asNumber(raw.close1),
    niveau: raw.niveau === undefined ? undefined : asNumber(raw.niveau),
  };
  const ex = raw.entryExplanation;
  if (ex && typeof ex === "object") {
    const e = ex as Record<string, unknown>;
    const how = typeof e.how === "string" ? e.how.trim() : "";
    const why = typeof e.why === "string" ? e.why.trim() : "";
    if (how || why) {
      trade.entryExplanation = {
        strategy: typeof e.strategy === "string" ? e.strategy : "",
        source: typeof e.source === "string" ? e.source : "",
        how,
        why,
        facts: e.facts && typeof e.facts === "object" ? (e.facts as Record<string, unknown>) : undefined,
      };
    }
  }
  trade.entryCheck = verifyEntry(trade);
  return trade;
}

function normalizeAccount(raw: Record<string, unknown>, meta: AccountRecord, previous: LiveAccount | null): LiveAccount {
  const balance = asNumber(raw.balance ?? raw.solde, previous?.balance ?? 0);
  const equity = asNumber(raw.equity ?? raw.equite, previous?.equity ?? balance);
  return {
    balance,
    equity,
    floating: asNumber(raw.floating ?? raw.flottant, equity - balance),
    freeMargin: asNumber(raw.freeMargin ?? raw.marge_libre ?? raw.free_margin, previous?.freeMargin ?? 0),
    openPositions: asNumber(raw.openPositions ?? raw.positions_ouvertes ?? raw.positions, previous?.openPositions ?? 0),
    connected: asBool(raw.connected ?? raw.connecte, previous?.connected ?? true),
    autoTrading: asBool(raw.autoTrading ?? raw.autotrading, previous?.autoTrading ?? false),
    magic: asNumber(raw.magic, previous?.magic ?? 778100),
    leverage: String(raw.leverage ?? raw.levier ?? meta.leverage),
    currency: String(raw.currency ?? raw.devise ?? meta.currency),
    server: String(raw.server ?? raw.serveur ?? meta.server),
    login: String(raw.login ?? raw.account ?? meta.login),
  };
}

export async function ingestTelemetry(body: Record<string, unknown>): Promise<AccountBundle> {
  return withLock(async () => {
    const state = await readState();
    const accountId = String(body.accountId ?? body.account_id ?? body.login ?? SEED_ACCOUNT_ID);
    let meta = state.accounts.find((a) => a.id === accountId || a.login === accountId);
    if (!meta && /^\d{4,12}$/.test(accountId)) {
      // Auto-enregistrement d'un compte Headway numérique au premier relevé reçu.
      const acc = (body.account && typeof body.account === "object" ? body.account : body) as Record<string, unknown>;
      const serverRaw = String(acc.server ?? acc.serveur ?? "Headway-Demo");
      meta = {
        id: accountId,
        login: accountId,
        label: String(acc.label ?? acc.nom ?? `Compte ${accountId}`),
        server: serverRaw === "Headway-Real" ? "Headway-Real" : "Headway-Demo",
        currency: String(acc.currency ?? acc.devise ?? "USD"),
        leverage: String(acc.leverage ?? acc.levier ?? "1:2000"),
        strategy: String(acc.strategy ?? acc.strategie ?? "PEI_CassureM5_Auto_v100"),
        autonomous: true,
        status: "Connecté" as AccountStatus,
        createdAt: new Date().toISOString(),
      };
      state.accounts.push(meta);
    }
    if (!meta) {
      const error = new Error("Compte inconnu");
      (error as Error & { status: number }).status = 404;
      throw error;
    }
    const previous = bundleFor(meta, state.bundles[meta.id]);
    const accountRaw = (body.account && typeof body.account === "object" ? body.account : body) as Record<string, unknown>;
    const liveAccount = normalizeAccount(accountRaw, meta, previous.live.account);

    const marketsRaw = Array.isArray(body.markets) ? body.markets : Array.isArray(body.marches) ? body.marches : null;
    const prevMarkets = new Map(previous.live.markets.map((m) => [m.symbol, m]));
    let markets = previous.live.markets;
    if (marketsRaw) {
      const next: MarketState[] = [];
      for (const item of marketsRaw) {
        if (!item || typeof item !== "object") continue;
        const normalized = normalizeMarket(item as Record<string, unknown>, prevMarkets.get(String((item as Record<string, unknown>).symbol) as MarketSymbol));
        if (normalized) next.push(normalized);
      }
      if (next.length > 0) markets = next;
    }

    const tradesRaw = Array.isArray(body.trades) ? body.trades : Array.isArray(body.ordres) ? body.ordres : [];
    const tradeMap = new Map(previous.trades.map((t) => [t.ticket, t]));
    for (const item of tradesRaw) {
      if (!item || typeof item !== "object") continue;
      const trade = normalizeTrade(item as Record<string, unknown>);
      if (trade) tradeMap.set(trade.ticket, { ...tradeMap.get(trade.ticket), ...trade });
    }

    const updatedAt = String(body.updatedAt ?? body.updated_at ?? new Date().toISOString());
    const nextMeta: AccountRecord = {
      ...meta,
      status: liveAccount.connected ? "Connecté" : "Déconnecté",
      server: liveAccount.server || meta.server,
      currency: liveAccount.currency || meta.currency,
      leverage: liveAccount.leverage || meta.leverage,
    };

    let spikeCounters = previous.live.spike_counters ?? null;
    if (body.spike_counters && typeof body.spike_counters === "object") {
      spikeCounters = body.spike_counters as NonNullable<AccountSnapshot["spike_counters"]>;
    }

    const next: AccountBundle = {
      meta: nextMeta,
      live: {
        account: liveAccount,
        markets,
        updatedAt,
        seeded: false,
        seedLabel: null,
        spike_counters: spikeCounters ?? null,
      },
      trades: [...tradeMap.values()].sort((a, b) => b.time.localeCompare(a.time)),
      agentLog: [...previous.agentLog],
      voice: [...previous.voice],
    };

    const incomingEvents = Array.isArray(body.agentEvents)
      ? body.agentEvents
      : Array.isArray(body.agent_events)
        ? body.agent_events
        : Array.isArray(body.journal)
          ? body.journal
          : [];
    for (const item of incomingEvents) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const text = String(rec.text ?? rec.texte ?? "").trim();
      if (!text) continue;
      const id = String(rec.id ?? `evt-${nextMeta.id}-${rec.at ?? Date.now()}-${text.slice(0, 24)}`);
      if (next.agentLog.some((e) => e.id === id)) continue;
      next.agentLog.push({
        id,
        accountId: nextMeta.id,
        at: String(rec.at ?? rec.heure ?? updatedAt),
        kind: "decision",
        text,
        source: "agent",
      });
    }

    const spoken = buildCommentary(previous.live.updatedAt ? previous : null, next);
    const voiceMessage = typeof body.voiceMessage === "string" ? body.voiceMessage.trim() : "";
    const now = new Date().toISOString();
    for (const spokenLine of spoken) {
      const line: VoiceLine = {
        id: `voix-${nextMeta.id}-${now}-${next.voice.length}`,
        accountId: nextMeta.id,
        at: now,
        text: spokenLine.text,
        speakNow: true,
        cue: spokenLine.cue,
        market: spokenLine.market,
      };
      next.voice.push(line);
      next.agentLog.push({
        id: `log-${line.id}`,
        accountId: nextMeta.id,
        at: now,
        kind: "voix",
        text: spokenLine.text,
        source: "agent",
      });
    }
    if (voiceMessage) {
      const line: VoiceLine = {
        id: `voix-msg-${nextMeta.id}-${now}`,
        accountId: nextMeta.id,
        at: now,
        text: voiceMessage,
        speakNow: true,
        cue: "custom",
      };
      next.voice.push(line);
      next.agentLog.push({
        id: `log-${line.id}`,
        accountId: nextMeta.id,
        at: now,
        kind: "voix",
        text: voiceMessage,
        source: "agent",
      });
    }

    next.agentLog.sort((a, b) => a.at.localeCompare(b.at));
    await persistBundle(next, true);
    return next;
  });
}

export async function addAccount(input: Record<string, unknown>): Promise<AccountRecord> {
  return withLock(async () => {
    if ("password" in input || "motDePasse" in input || "mot_de_passe" in input || "masterPassword" in input) {
      const error = new Error("Les mots de passe MT5 ne sont pas acceptés.");
      (error as Error & { status: number }).status = 400;
      throw error;
    }
    const login = String(input.login ?? "").trim();
    if (!/^\d{4,12}$/.test(login)) {
      const error = new Error("Le numéro de compte doit contenir uniquement des chiffres.");
      (error as Error & { status: number }).status = 400;
      throw error;
    }
    const state = await readState();
    if (state.accounts.some((a) => a.id === login || a.login === login)) {
      const error = new Error("Ce compte est déjà enregistré.");
      (error as Error & { status: number }).status = 409;
      throw error;
    }
    const server = String(input.server ?? input.serveur ?? "Headway-Demo");
    if (server !== "Headway-Demo" && server !== "Headway-Real") {
      const error = new Error("Le serveur doit être Headway-Demo ou Headway-Real.");
      (error as Error & { status: number }).status = 400;
      throw error;
    }
    const meta: AccountRecord = {
      id: login,
      login,
      label: String(input.label ?? input.nom ?? input.libelle ?? `Compte ${login}`).trim() || `Compte ${login}`,
      server,
      currency: String(input.currency ?? input.devise ?? "USD").trim() || "USD",
      leverage: String(input.leverage ?? input.levier ?? "1:2000"),
      strategy: String(input.strategy ?? input.strategie ?? "PEI_CassureM5_Auto_v100"),
      autonomous: asBool(input.autonomous ?? input.modeAutonome ?? input.mode_autonome, true),
      status: "En attente de connexion MT5" as AccountStatus,
      createdAt: new Date().toISOString(),
    };
    const bundle = bundleFor(meta);
    bundle.agentLog.push({
      id: `note-${login}-${meta.createdAt}`,
      accountId: login,
      at: meta.createdAt,
      kind: "note",
      text: `Compte ${login} ajouté. Statut : En attente de connexion MT5. Chef de cabinet le connectera avec le mot de passe conservé dans le Vault.`,
      source: "systeme",
    });
    await persistBundle(bundle, true);
    return meta;
  });
}

export async function addNote(accountId: string, text: string): Promise<AgentEvent> {
  return withLock(async () => {
    const state = await readState();
    const meta = state.accounts.find((a) => a.id === accountId);
    if (!meta) {
      const error = new Error("Compte inconnu");
      (error as Error & { status: number }).status = 404;
      throw error;
    }
    const clean = text.trim();
    if (clean.length < 2 || clean.length > 500) {
      const error = new Error("La note doit contenir entre 2 et 500 caractères.");
      (error as Error & { status: number }).status = 400;
      throw error;
    }
    const bundle = bundleFor(meta, state.bundles[meta.id]);
    const event: AgentEvent = {
      id: `note-${accountId}-${Date.now()}`,
      accountId,
      at: new Date().toISOString(),
      kind: "note",
      text: clean,
      source: "roland",
    };
    bundle.agentLog.push(event);
    await persistBundle(bundle, false);
    return event;
  });
}

export async function markVoiceSpoken(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await withLock(async () => {
    const state = await readState();
    for (const bundle of Object.values(state.bundles)) {
      let changed = false;
      for (const line of bundle.voice) {
        if (ids.includes(line.id) && line.speakNow) {
          line.speakNow = false;
          changed = true;
        }
      }
      if (changed) await persistBundle(bundle, false);
    }
  });
}
