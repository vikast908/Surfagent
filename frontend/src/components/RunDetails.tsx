import { hostOf } from "@/lib/protocol";
import type { RunView } from "@/lib/runState";

const CONFIDENCE_TONE: Record<string, string> = { high: "text-success", medium: "text-warning", low: "text-error" };

function Pages({ urls }: { urls: string[] }) {
  const hosts = Array.from(new Set(urls.map(hostOf)));
  return hosts.length > 0 ? <p className="break-words"><span className="font-semibold">Pages:</span> {hosts.join(", ")}</p> : null;
}

// What the agent intends, how sure it is, and what it has done, in one place.
export default function RunDetails({ run, isActive }: { run: RunView; isActive: boolean }) {
  const { plan, confidence, memory, correction, summary } = run;
  if (!isActive && !summary) return null;
  if (isActive && !plan && !correction) return null;
  return (
    <details open className="flex-shrink-0 max-h-panel overflow-y-auto px-4 py-2 border-b border-border-subtle text-xs text-text-secondary">
      <summary className="cursor-pointer min-h-control flex items-center gap-2 font-semibold text-text-primary">
        {isActive ? "Agent reasoning" : "What the agent did"}
        {isActive && confidence && (
          <span className={`ml-auto font-medium ${CONFIDENCE_TONE[confidence.level] ?? "text-text-muted"}`}>{confidence.level} confidence</span>
        )}
      </summary>
      <div className="space-y-1.5 pb-2">
        {isActive ? (
          <>
            {plan && <p className="break-words">{plan}</p>}
            {confidence?.risk && <p className="text-warning break-words"><span className="font-semibold">Risk:</span> {confidence.risk}</p>}
            {correction && <p role="status" className="text-warning break-words"><span className="font-semibold">Adjusting:</span> {correction}</p>}
            {memory && <Pages urls={memory.pagesVisited} />}
          </>
        ) : (
          <>
            {summary!.actions.length > 0
              ? <ul className="space-y-0.5 list-disc pl-4">{summary!.actions.map((action, index) => <li key={index} className="break-words">{action}</li>)}</ul>
              : <p>No page actions were needed.</p>}
            <Pages urls={summary!.pages} />
          </>
        )}
      </div>
    </details>
  );
}
