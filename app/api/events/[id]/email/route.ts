import { bearer, emailLimited, fail, getEvent, humanCheck, json, tokenMatches } from "@/lib/server";
import { pollWhen, sendCreatedEmail, validEmail } from "@/lib/email";

type Ctx = { params: Promise<{ id: string }> };

/**
 * Organizer: email the poll and organizer links to an address. Sends from our
 * domain to any address, so it needs Turnstile on every send plus its own
 * per-IP and per-poll limit. The address is never stored.
 */
export async function POST(req: Request, { params }: Ctx) {
  const { id } = await params;
  const blocked = await emailLimited(req, id);
  if (blocked) return blocked;
  const event = await getEvent(id);
  if (!event) return fail(404, "This poll doesn't exist or has expired.");
  const token = bearer(req);
  if (!(await tokenMatches(token, event.admin_hash))) return fail(403, "Only the organizer can do that.");

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const email = validEmail(body?.email);
  if (!email) return fail(400, "That email address doesn't look right.");
  const notHuman = await humanCheck(req, body?.turnstile);
  if (notHuman) return notHuman;

  const origin = new URL(req.url).origin;
  try {
    await sendCreatedEmail(email, {
      title: event.title,
      when: pollWhen(event),
      shareUrl: `${origin}/e/${id}`,
      adminUrl: `${origin}/e/${id}#admin=${token}`,
    });
  } catch (err) {
    console.error("links-email send failed", (err as Error)?.message);
    return fail(502, "The email didn't send. Try again, or copy your organizer link instead.");
  }
  return json({ ok: true });
}
