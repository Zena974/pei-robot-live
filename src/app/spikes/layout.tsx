import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "PEI Compteur Spikes Live",
  description: "Compteurs de spikes du jour sur BOOM 100, BOOM 200, CRASH 100 et CRASH 200, heure de La Réunion.",
};

export default function SpikesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
