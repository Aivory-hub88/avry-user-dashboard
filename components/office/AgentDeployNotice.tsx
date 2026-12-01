"use client"
/**
 * "This agent isn't deployed anywhere yet": a compact capsule under the header,
 * the whole of which is one link. Disappears on its own once a channel exists,
 * so it has no dismiss control and can't be dismissed while still true.
 */
import Link from "next/link"

interface AgentDeployNoticeProps {
  agentName: string
}

export default function AgentDeployNotice({ agentName }: AgentDeployNoticeProps) {
  return (
    <div role="status" className="flex w-full justify-center px-4 py-1.5 [animation:fadeUp_0.3s_cubic-bezier(0.23,1,0.32,1)_both]">
      <Link
        href="/agents"
        className="group flex max-w-full items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.04] py-1.5 pl-1.5 pr-3.5 text-[12.5px] leading-[1.4] text-white/70 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_8px_20px_-12px_rgba(0,0,0,0.8)] transition-[background-color,border-color,transform] duration-150 ease-out hover:border-white/20 hover:bg-white/[0.07] active:scale-[0.98]"
      >
        <span aria-hidden="true" className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[radial-gradient(circle_at_80%_85%,#c4562a_0%,transparent_62%),radial-gradient(circle_at_20%_15%,#6b909b_0%,#2b4a55_64%)] text-[12px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]">
          !
        </span>
        <span className="min-w-0">
          <span className="font-medium text-white">{agentName}{" "}isn&apos;t deployed anywhere yet</span>
          {" — connect it to Telegram or Slack to reach it outside Console."}
        </span>
        <span aria-hidden="true" className="text-white/40 transition-transform duration-150 ease-out group-hover:translate-x-0.5 group-hover:text-white/80">→</span>
      </Link>
    </div>
  )
}
