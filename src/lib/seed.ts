import { reunionIso } from "./time";
import type { AccountBundle, AccountRecord, AgentEvent, MarketState, TradeRecord, VoiceLine } from "./types";

export const SEED_ACCOUNT_ID = "6736239";
export const SEED_AT = reunionIso("2026-12-19T16:26:00");
export const SEED_LABEL = "Relevé initial réel du 19 décembre 2026 à 16:26 (UTC+4)";

const markets: MarketState[] = [
  {
    symbol: "BOOM_100",
    direction: "VENTE seule",
    timeframe: "M5",
    lookback: 12,
    lot: 0.01,
    tp: 200,
    sl: 200,
    bid: 1453030,
    ask: 1453050,
    spread: 19,
    spreadMax: 40,
    positions: 0,
    close1: 1452910,
    niveau: 1451740,
    derniereAction: "Pas de cassure",
  },
  {
    symbol: "BOOM_200",
    direction: "VENTE seule",
    timeframe: "M5",
    lookback: 12,
    lot: 0.01,
    tp: 200,
    sl: 200,
    bid: 1361670,
    ask: 1361680,
    spread: 14,
    spreadMax: 40,
    positions: 1,
    close1: 1361660,
    niveau: 1361850,
    derniereAction: "VENTE 0.01 à 1361661 (ticket 1631533668)",
  },
  {
    symbol: "CRASH_100",
    direction: "ACHAT seul",
    timeframe: "M5",
    lookback: 12,
    lot: 0.01,
    tp: 200,
    sl: 200,
    bid: 349708,
    ask: 349721,
    spread: 13,
    spreadMax: 40,
    positions: 0,
    close1: 349593,
    niveau: 350187,
    derniereAction: "Pas de cassure",
  },
  {
    symbol: "CRASH_200",
    direction: "ACHAT seul",
    timeframe: "M5",
    lookback: 12,
    lot: 0.01,
    tp: 300,
    sl: 300,
    bid: 536100,
    ask: 536122,
    spread: 22,
    spreadMax: 40,
    positions: 0,
    close1: 535926,
    niveau: 537492,
    derniereAction: "Pas de cassure",
  },
];

const trade: TradeRecord = {
  ticket: "1631533668",
  time: reunionIso("2026-12-19T16:25:00"),
  market: "BOOM_200",
  side: "VENTE",
  lot: 0.01,
  entry: 1361661,
  sl: 1361861,
  tp: 1361461,
  status: "Ouvert",
  pnl: null,
  entryCheck: "Conforme (clôture M5 1361660 < niveau 1361850)",
  close1: 1361660,
  niveau: 1361850,
};

const events: AgentEvent[] = [
  {
    id: "seed-1623",
    accountId: SEED_ACCOUNT_ID,
    at: reunionIso("2026-12-19T16:23:00"),
    kind: "decision",
    text: "Déploiement isolé de PEI_CassureM5_Auto_v100 sur les 4 marchés M5 du compte 6736239 (lot 0,01 retenu pour 100 USD).",
    source: "agent",
  },
  {
    id: "seed-1625",
    accountId: SEED_ACCOUNT_ID,
    at: reunionIso("2026-12-19T16:25:00"),
    kind: "validation",
    text: "Validation du premier trade BOOM_200 (cassure M5 vérifiée, SL/TP 200/200 posés).",
    source: "agent",
  },
  {
    id: "seed-1629",
    accountId: SEED_ACCOUNT_ID,
    at: reunionIso("2026-12-19T16:29:00"),
    kind: "decision",
    text: "Mandat confirmé : gestion autonome des lots et réglages sur 6736239.",
    source: "agent",
  },
];

const voice: VoiceLine[] = [
  {
    id: "seed-voice-1",
    accountId: SEED_ACCOUNT_ID,
    at: SEED_AT,
    text: "Premier relevé en place. Je suis en vente sur Boom 200 à 0,01 lot, cassure M5 validée. Sur Boom 100, Crash 100 et Crash 200, le trade n'est pas encore bon : on patiente sans forcer.",
    speakNow: false,
    cue: "seed",
    market: "BOOM_200",
  },
];

export function seedAccount(): AccountRecord {
  return {
    id: SEED_ACCOUNT_ID,
    login: SEED_ACCOUNT_ID,
    label: "Compte principal",
    server: "Headway-Demo",
    currency: "USD",
    leverage: "1:2000",
    strategy: "PEI_CassureM5_Auto_v100",
    autonomous: true,
    status: "Connecté",
    createdAt: reunionIso("2026-12-19T16:23:00"),
  };
}

export function seedBundle(): AccountBundle {
  return {
    meta: seedAccount(),
    live: {
      account: {
        balance: 100,
        equity: 99.77,
        floating: -0.23,
        freeMargin: 89.77,
        openPositions: 1,
        connected: true,
        autoTrading: true,
        magic: 778100,
        leverage: "1:2000",
        currency: "USD",
        server: "Headway-Demo",
        login: SEED_ACCOUNT_ID,
      },
      markets,
      updatedAt: SEED_AT,
      seeded: true,
      seedLabel: SEED_LABEL,
    },
    trades: [trade],
    agentLog: events,
    voice,
  };
}
