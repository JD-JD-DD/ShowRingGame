"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

export default function FeedbackForm({ initialBody = "" }: { initialBody?: string }) {
  const [body, setBody] = useState(initialBody);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true); setError(""); setSent(false);
    try {
      const response = await fetch("/api/feedback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }) });
      const result = await response.json().catch(() => null) as { error?: string; success?: boolean } | null;
      if (!response.ok || !result?.success) { setError(result?.error ?? "Feedback could not be delivered. Please try again."); return; }
      setBody(""); setSent(true);
    } catch { setError("Could not connect. Please try again; your text is still here."); }
    finally { setPending(false); }
  }

  return <form onSubmit={submit} className="mt-6 grid gap-4"><label htmlFor="feedback-body" className="theme-label font-semibold">Your feedback</label><textarea id="feedback-body" name="body" required value={body} onChange={(event) => setBody(event.target.value)} className="theme-control min-h-40 w-full rounded-xl px-3 py-2" /><p className="theme-copy text-sm">The usual message length limit applies, including the feedback label.</p>{error && <p role="alert" className="theme-status-danger rounded-xl p-3">{error}</p>}{sent && <p role="status" className="theme-status-success rounded-xl p-3">Your feedback has been sent. Thank you.</p>}<div className="flex flex-wrap gap-3"><button type="submit" disabled={pending} className="theme-primary-button rounded-xl px-5 py-3 font-semibold disabled:opacity-60">{pending ? "Sending…" : "Send Feedback"}</button><Link href="/" className="theme-secondary-button rounded-xl px-5 py-3 font-semibold">Cancel</Link></div></form>;
}
