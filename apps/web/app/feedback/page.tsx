import { redirect } from "next/navigation";
import { getSessionUserId } from "@/lib/session";
import FeedbackForm from "@/components/messages/FeedbackForm";

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ dog?: string }> }) {
  if (!await getSessionUserId()) redirect("/login");
  const { dog } = await searchParams;
  const initialBody = typeof dog === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(dog) ? `Dog profile: /dogs/${dog}\n\n` : "";
  return <main className="mx-auto max-w-3xl px-4 py-8"><section className="theme-panel rounded-2xl p-6 sm:p-8"><h1 className="theme-heading text-3xl font-semibold">Send Feedback</h1><p className="theme-copy mt-3">Tell us about a problem, an unexpected outcome, or an idea for ShowRing. Your message will be sent to the owner’s inbox.</p><FeedbackForm initialBody={initialBody} /></section></main>;
}
