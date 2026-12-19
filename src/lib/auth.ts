import { timingSafeEqual } from "node:crypto";

export function ingestTokenConfigured(): boolean {
  return Boolean(process.env.TELEMETRY_INGEST_TOKEN && process.env.TELEMETRY_INGEST_TOKEN.length >= 16);
}

export function bearerAuthorized(request: Request): boolean {
  const expected = process.env.TELEMETRY_INGEST_TOKEN;
  if (!expected) return false;
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  const alt = (request.headers.get("x-telemetry-token") || "").trim();
  const given = match ? match[1].trim() : alt;
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
