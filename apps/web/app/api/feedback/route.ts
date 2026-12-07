import { NextResponse } from "next/server";
import { getSessionUserId } from "@/lib/session";
import { getKennelForUser } from "@/server/services/kennel.service";
import { KennelMessagingError, normalizeKennelMessageBody, sendKennelMessage } from "@/server/services/kennelMessaging.service";

export async function POST(request: Request) {
  const userId = await getSessionUserId();
  if (!userId) return NextResponse.json({ error: "Sign in to send feedback." }, { status: 401 });
  const sender = await getKennelForUser(userId);
  if (!sender) return NextResponse.json({ error: "A kennel is required to send feedback." }, { status: 403 });
  const recipient = process.env.FEEDBACK_OWNER_KENNEL_ID;
  if (!recipient || recipient.trim() !== recipient) return NextResponse.json({ error: "Feedback is temporarily unavailable. Please try again later." }, { status: 503 });
  const payload = await request.json().catch(() => null) as { body?: unknown } | null;
  try {
    const body = normalizeKennelMessageBody(payload?.body);
    await sendKennelMessage({ senderKennelId: sender.id, recipientKennelId: recipient, body: `[Player Feedback]\n${body}`, feedback: true });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof KennelMessagingError) {
      if (error.code === "FEEDBACK_TOO_FREQUENT") return NextResponse.json({ error: error.message }, { status: 429 });
      if (error.code === "INVALID_MESSAGE" || error.code === "MESSAGE_TOO_LONG") return NextResponse.json({ error: error.message }, { status: 400 });
      return NextResponse.json({ error: "Feedback could not be delivered. Please check your messaging permissions or try again later." }, { status: 403 });
    }
    return NextResponse.json({ error: "Feedback could not be delivered. Please try again; your text is still here." }, { status: 503 });
  }
}
