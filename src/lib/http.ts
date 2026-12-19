export function json(data: unknown, status = 200): Response {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export function errorResponse(error: unknown): Response {
  const status = typeof error === "object" && error && "status" in error ? Number((error as { status: number }).status) : 500;
  const message = error instanceof Error ? error.message : "Erreur interne";
  const safe = status >= 500 ? "Le stockage des relevés est indisponible." : message;
  return json({ erreur: safe }, status || 500);
}
