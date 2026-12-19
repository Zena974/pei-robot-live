import { errorResponse, json } from "@/lib/http";
import { getTelemetry } from "@/lib/store";
import type { AccountBundle } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ACCOUNT = "6736239";
const ACCOUNT_USD = "6002856";

type Snap = {
  balance?: unknown;
  equity?: unknown;
  floating?: unknown;
  currency?: unknown;
  openPositions?: unknown;
  updatedAt?: unknown;
} | null;

type SpikeBlock = {
  accountId?: string;
  lu_a?: string | null;
  markets?: unknown[];
  accounts?: Record<string, { accountId?: string; lu_a?: string | null; markets?: unknown[]; account?: Snap }>;
} | null;

function accountOf(bundle: AccountBundle | undefined) {
  return bundle?.live.account
    ? {
        balance: bundle.live.account.balance,
        equity: bundle.live.account.equity,
        floating: bundle.live.account.floating,
        currency: bundle.live.account.currency,
        openPositions: bundle.live.account.openPositions,
      }
    : null;
}

export async function GET() {
  try {
    const data = await getTelemetry();
    const bundle = data.accounts.find((a) => a.meta.id === ACCOUNT || a.meta.login === ACCOUNT);
    const bundle6 = data.accounts.find((a) => a.meta.id === ACCOUNT_USD || a.meta.login === ACCOUNT_USD);
    const spike = (bundle?.live.spike_counters ?? null) as SpikeBlock;
    const embedded6 = spike?.accounts?.[ACCOUNT_USD] ?? null;
    const own6 = (bundle6?.live.spike_counters ?? null) as SpikeBlock;
    const markets6 = embedded6?.markets ?? (own6 && own6.accountId === ACCOUNT_USD ? own6.markets : undefined) ?? [];
    const account6 = accountOf(bundle6) ?? embedded6?.account ?? null;
    return json({
      accountId: ACCOUNT,
      updatedAt: bundle?.live.updatedAt ?? null,
      stale: data.stale,
      account: accountOf(bundle),
      spike_counters: bundle?.live.spike_counters ?? null,
      // CDC-167 : les deux comptes (6736239 et 6002856) pour le selecteur de /spikes
      accounts: {
        [ACCOUNT]: {
          accountId: ACCOUNT,
          updatedAt: bundle?.live.updatedAt ?? null,
          account: accountOf(bundle),
          spike_counters: spike ? { accountId: ACCOUNT, lu_a: spike.lu_a ?? null, markets: spike.markets ?? [] } : null,
        },
        [ACCOUNT_USD]: {
          accountId: ACCOUNT_USD,
          updatedAt: bundle6?.live.updatedAt ?? (embedded6?.account as { updatedAt?: string } | null)?.updatedAt ?? null,
          account: account6,
          spike_counters: embedded6 || markets6.length ? { accountId: ACCOUNT_USD, lu_a: embedded6?.lu_a ?? own6?.lu_a ?? null, markets: markets6 } : null,
        },
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
