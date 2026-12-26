import type { ReactNode } from "react";
import { hostOf } from "@/lib/protocol";
import type { StepEntry } from "@/lib/protocol";
import { plainStep } from "@/lib/plainSteps";
import type { RunView } from "@/lib/runState";
import { Icon, Spinner } from "@/components/ui";

const STEP_ICON: Record<StepEntry["status"], ReactNode> = {
  running: <span className="text-accent-text"><Spinner /></span>,
  done: <Icon name="check" className="w-4 h-4 text-success animate-tick" />,
  failed: <Icon name="close" className="w-4 h-4 text-error" />,
  skipped: <Icon name="minus" className="w-4 h-4 text-text-muted" />,
};

export function StepList({ steps }: { steps: StepEntry[] }) {
  return (
    <ul className="space-y-1.5">
      {steps.map((step) => (
        <li key={step.id} className="flex items-start gap-2.5 text-sm animate-slide-in">
          <span className="flex w-4 h-5 items-center justify-center flex-shrink-0">{STEP_ICON[step.status]}</span>
          <span className="sr-only">{step.status}: </span>
          <span className={`min-w-0 break-words ${step.status === "failed" ? "text-error" : step.status === "running" ? "text-text-primary font-medium" : "text-text-secondary"}`} title={step.detail}>{plainStep(step.detail)}</span>
        </li>
      ))}
    </ul>
  );
}

function Pages({ urls }: { urls: string[] }) {
  const hosts = Array.from(new Set(urls.map(hostOf)));
  return hosts.length > 0 ? <p className="break-words"><span className="font-semibold">Pages:</span> {hosts.join(", ")}</p> : null;
}

const heading = "mb-2 text-sm font-semibold text-text-primary";

// What the agent is doing and why, under the strap. The newest step comes first so it is always in view.
export default function StepFeed({ run, isActive, showReason }: { run: RunView | null; isActive: boolean; showReason: boolean }) {
  if (!run) {
    return (
      <div className="px-4 py-4 text-sm text-text-secondary">
        <h2 className={heading}>You stay in charge</h2>
        <ul className="space-y-1.5 max-w-prose">
          <li>Watch every step on the live page, or leave and come back.</li>
          <li>Take control at any time, then hand it back.</li>
          <li>It asks you first before steps that are hard to undo, such as buying or deleting.</li>
        </ul>
      </div>
    );
  }
  const { plan, confidence, memory, correction, summary, steps } = run;
  return (
    <div className="grid gap-x-8 gap-y-5 px-4 py-4 md:grid-cols-2">
      <section aria-label={isActive ? "Current steps" : "Steps taken"}>
        <h2 className={heading}>Steps</h2>
        {steps.length > 0 ? <StepList steps={[...steps].reverse()} /> : <p className="text-sm text-text-muted">{isActive ? "The first step will show here." : "No page actions were needed."}</p>}
      </section>
      {isActive ? showReason && (plan || correction || confidence?.risk) && (
        <section aria-label="Agent reasoning" className="space-y-2 text-sm text-text-secondary">
          <h2 className={heading}>Why it&apos;s doing this</h2>
          {plan && <p className="break-words">{plan}</p>}
          {confidence?.risk && <p className="text-warning break-words"><span className="font-semibold">Risk:</span> {confidence.risk}</p>}
          {correction && <p role="status" className="text-warning break-words"><span className="font-semibold">Adjusting:</span> {plainStep(correction)}</p>}
          {confidence && <p className={confidence.level === "low" ? "text-warning" : "text-text-muted"}>Confidence: {confidence.level}</p>}
          {memory && <Pages urls={memory.pagesVisited} />}
        </section>
      ) : summary && summary.pages.length > 0 && (
        <section aria-label="Pages visited" className="text-sm text-text-secondary">
          <h2 className={heading}>Where it went</h2>
          <ul className="space-y-1.5">{Array.from(new Set(summary.pages)).map((url) => <li key={url} className="break-all">{url}</li>)}</ul>
        </section>
      )}
    </div>
  );
}
