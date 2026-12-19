import { errorResponse, json } from "@/lib/http";
import { addNote } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as { accountId?: string; texte?: string; text?: string };
    const accountId = String(body.accountId ?? "");
    const text = String(body.texte ?? body.text ?? "");
    if (!accountId) return json({ erreur: "Compte requis." }, 400);
    const event = await addNote(accountId, text);
    return json({ ok: true, event }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
