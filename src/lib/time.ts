const REUNION = "Indian/Reunion";

export function formatReunion(iso: string | null | undefined, withDate = true): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const options: Intl.DateTimeFormatOptions = {
    timeZone: REUNION,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  };
  if (withDate) {
    options.day = "2-digit";
    options.month = "2-digit";
    options.year = "numeric";
  }
  return new Intl.DateTimeFormat("fr-FR", options).format(date) + " (UTC+4)";
}

export function formatReunionShort(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return (
    new Intl.DateTimeFormat("fr-FR", {
      timeZone: REUNION,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).format(date) + " UTC+4"
  );
}

export function isStale(iso: string | null | undefined, now = Date.now()): boolean {
  if (!iso) return true;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return true;
  return now - t > 2 * 60 * 1000;
}

export function reunionIso(local: string): string {
  // local like "2026-12-19T16:26:00" interpreted as UTC+4
  return new Date(local + "+04:00").toISOString();
}
