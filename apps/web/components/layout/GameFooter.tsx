import Link from "next/link";
import { peekSessionUserId } from "@/lib/session";

export default async function GameFooter() {
  if (!await peekSessionUserId()) return null;
  return (
    <footer className="theme-copy mx-auto w-full max-w-7xl px-4 py-5 text-center text-sm sm:px-6">
      <div className="flex flex-wrap items-center justify-center gap-x-2">
        <span>Help</span><span aria-hidden="true">·</span>
        <span>About</span><span aria-hidden="true">·</span>
        <span>Privacy</span><span aria-hidden="true">·</span>
        <Link href="/feedback" className="inline-block rounded py-2 underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">Send Feedback</Link>
      </div>
      <p>© {new Date().getFullYear()} ShowRing Game. All rights reserved.</p>
    </footer>
  );
}
