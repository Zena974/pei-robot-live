import { getTelemetry } from "@/lib/store";
import type { AccountBundle } from "@/lib/types";

const ACCOUNT = "6736239";
const ACCOUNT_USD = "6002856";
// CDC-171 : comptes Cent 6039575 et EUR 6695631
const EXTRA_ACCOUNTS = ["6039575", "6695631", "6778180"] as const; // CDC-224 : 6778180 demo EUR, SpikeCounter seul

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

export async function loadSpikesPayload() {
  const data = await getTelemetry();
  const bundle = data.accounts.find((a) => a.meta.id === ACCOUNT || a.meta.login === ACCOUNT);
  const bundle6 = data.accounts.find((a) => a.meta.id === ACCOUNT_USD || a.meta.login === ACCOUNT_USD);
  const spike = (bundle?.live.spike_counters ?? null) as SpikeBlock;
  const embedded6 = spike?.accounts?.[ACCOUNT_USD] ?? null;
  const own6 = (bundle6?.live.spike_counters ?? null) as SpikeBlock;
  const markets6 = embedded6?.markets ?? (own6 && own6.accountId === ACCOUNT_USD ? own6.markets : undefined) ?? [];
  const account6 = accountOf(bundle6) ?? embedded6?.account ?? null;
  // CDC-171 : les comptes ajoutes sont lus dans spike_counters.accounts du releve 6736239.
  // Leur solde/equite vient du fichier de statut le plus recent publie par le pont
  // (le releve telemetrie de ces comptes vient du v1.02, retire, donc fige).
  const extra: Record<string, unknown> = {};
  for (const id of EXTRA_ACCOUNTS) {
    const bundleX = data.accounts.find((a) => a.meta.id === id || a.meta.login === id);
    const emb = spike?.accounts?.[id] ?? null;
    const snap = (emb?.account ?? null) as (Snap & { updatedAt?: unknown }) | null;
    const { updatedAt: snapUpdated, ...snapRest } = (snap ?? {}) as Record<string, unknown>;
    extra[id] = {
      accountId: id,
      updatedAt: emb?.lu_a ?? (snapUpdated as string | undefined) ?? bundleX?.live.updatedAt ?? null,
      account: snap ? snapRest : accountOf(bundleX),
      spike_counters: emb ? { accountId: id, lu_a: emb.lu_a ?? null, markets: emb.markets ?? [] } : null,
    };
  }
  // CDC-182 : prix recents (releves du pont, compte 6736239) pour les mini graphiques de bougies de Dalila
  const price_samples: Record<string, { t: string; bid: number }[]> = {};
  for (const mk of bundle?.live.markets ?? []) {
    const pts = (mk.history ?? [])
      .filter((pt) => pt && Number(pt.bid) > 0 && typeof pt.t === "string")
      .map((pt) => ({ t: pt.t, bid: Number(pt.bid) }));
    if (mk.symbol) price_samples[mk.symbol] = pts;
  }
  // CDC-187 : bougies M5 (PEI_Observer M1 agrege, publie par le pont) pour la fenetre MA 8 de Dalila, affichage seulement
  const m5_bars = ((spike as unknown as { m5_bars?: Record<string, unknown> } | null)?.m5_bars ?? null) as Record<string, [number, number, number, number, number][]> | null;
  // CDC-190 : bougies M1 (PEI_Observer) pour les graphiques M1 de /spikes, affichage seulement
  const m1_bars = ((spike as unknown as { m1_bars?: Record<string, unknown> } | null)?.m1_bars ?? null) as Record<string, [number, number, number, number, number][]> | null;
  return {
    accountId: ACCOUNT,
    updatedAt: bundle?.live.updatedAt ?? null,
    stale: data.stale,
    account: accountOf(bundle),
    spike_counters: bundle?.live.spike_counters ?? null,
    price_samples,
    m5_bars,
    m1_bars,
    // CDC-167 : les deux comptes (6736239 et 6002856) pour le selecteur de /spikes
    // CDC-171 : plus 6039575 et 6695631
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
      ...extra,
    },
  };
}

export type SpikesPayload = Awaited<ReturnType<typeof loadSpikesPayload>>;
