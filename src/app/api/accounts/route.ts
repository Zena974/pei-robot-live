import { bearerAuthorized } from "@/lib/auth";
import { errorResponse, json } from "@/lib/http";
import { addAccount, listAccounts } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const accounts = await listAccounts();
    const pending = accounts.filter((a) => a.status === "En attente de connexion MT5");
    return json({
      accounts,
      enAttente: pending,
      accesPont: bearerAuthorized(request),
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const account = await addAccount(body ?? {});
    return json({ ok: true, account }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
