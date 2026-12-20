import SpikesPage from "./spikes-view";
import { loadSpikesPayload, type SpikesPayload } from "@/lib/spikes-payload";

export const runtime = "nodejs";
// Rendu a chaque requete : le HTML envoye contient l'heure et les compteurs du moment,
// au lieu d'une page prerendue figee a l'heure du dernier deploiement.
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function Page() {
  const renderedAt = Date.now();
  let initial: SpikesPayload | null = null;
  try {
    initial = await loadSpikesPayload();
  } catch {
    initial = null;
  }
  return <SpikesPage initial={initial as unknown as Parameters<typeof SpikesPage>[0]["initial"]} renderedAt={renderedAt} />;
}
