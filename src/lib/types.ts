export type MarketSymbol = "BOOM_100" | "BOOM_200" | "CRASH_100" | "CRASH_200";

export type TradeSide = "VENTE" | "ACHAT";

export type TradeStatus = "Ouvert" | "TP" | "SL" | "Fermé";

export type AccountStatus = "Connecté" | "En attente de connexion MT5" | "Déconnecté";

export interface AccountRecord {
  id: string;
  login: string;
  label: string;
  server: string;
  currency: string;
  leverage: string;
  strategy: string;
  autonomous: boolean;
  status: AccountStatus;
  createdAt: string;
}

export interface LiveAccount {
  balance: number;
  equity: number;
  floating: number;
  freeMargin: number;
  openPositions: number;
  connected: boolean;
  autoTrading: boolean;
  magic: number;
  leverage: string;
  currency: string;
  server: string;
  login: string;
}

export interface PricePoint {
  t: string;
  bid: number;
  niveau: number;
}

export interface MarketState {
  history?: PricePoint[];
  symbol: MarketSymbol;
  direction: "VENTE seule" | "ACHAT seul";
  timeframe: "M5";
  lookback: number;
  lot: number;
  tp: number;
  sl: number;
  bid: number;
  ask: number;
  spread: number;
  spreadMax: number;
  positions: number;
  close1: number;
  niveau: number;
  derniereAction: string;
}

export interface TradeRecord {
  ticket: string;
  time: string;
  market: MarketSymbol;
  side: TradeSide;
  lot: number;
  entry: number;
  sl: number;
  tp: number;
  status: TradeStatus;
  pnl: number | null;
  entryCheck: string;
  close1?: number;
  niveau?: number;
}

export interface AgentEvent {
  id: string;
  accountId: string;
  at: string;
  kind: "decision" | "validation" | "lot" | "risque" | "note" | "voix";
  text: string;
  source: "agent" | "roland" | "systeme";
}

export type VoiceCue =
  | "idle"
  | "wait"
  | "spread"
  | "approach"
  | "breakout"
  | "open"
  | "tp"
  | "sl"
  | "close"
  | "seed"
  | "custom";

export interface VoiceLine {
  id: string;
  accountId: string;
  at: string;
  text: string;
  speakNow: boolean;
  cue?: VoiceCue;
  market?: string;
}

export interface AccountSnapshot {
  account: LiveAccount | null;
  markets: MarketState[];
  updatedAt: string | null;
  seeded: boolean;
  seedLabel: string | null;
}

export interface AccountBundle {
  meta: AccountRecord;
  live: AccountSnapshot;
  trades: TradeRecord[];
  agentLog: AgentEvent[];
  voice: VoiceLine[];
}

export interface TelemetryResponse {
  updatedAt: string | null;
  stale: boolean;
  accounts: AccountBundle[];
}

export const MARKETS: MarketSymbol[] = ["BOOM_100", "BOOM_200", "CRASH_100", "CRASH_200"];
