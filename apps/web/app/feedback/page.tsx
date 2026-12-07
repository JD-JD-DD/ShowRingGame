import { redirect } from "next/navigation";
import { getSessionUserId } from "@/lib/session";
import FeedbackForm from "@/components/messages/FeedbackForm";
import { feedbackPrefill } from "@/lib/feedbackPrefill";

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ dog?: string; mode?: string }> }) {
  if (!await getSessionUserId()) redirect("/login");
  const { dog, mode } = await searchParams;
  const initialBody = feedbackPrefill(dog, mode);
  return <main className="mx-auto max-w-3xl px-4 py-8"><section className="theme-panel rounded-2xl p-6 sm:p-8"><h1 className="theme-heading text-3xl font-semibold">Send Feedback</h1><p className="theme-copy mt-3">Tell us about a problem, an unexpected outcome, or an idea for ShowRing. Your message will be sent to the owner’s inbox.</p><FeedbackForm initialBody={initialBody} /></section></main>;
}
