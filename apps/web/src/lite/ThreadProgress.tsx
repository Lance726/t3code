import { toServerClock } from "@t3tools/client-runtime/clock";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type EnvironmentThreadShell,
  type ThreadStructureTurnItem,
  formatWorkingDurationLabel,
  resolveThreadWorkingStartedAt,
} from "@t3tools/client-runtime/state/models";
import { msg, part, plural, useGT, useMessages } from "gt-react";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { tickTextContent } from "../lib/tickTextContent";
import { useQuietThreadVisibleTurnItems } from "../state/entities";

function workLabel(item: ThreadStructureTurnItem) {
  switch (item.type) {
    case "command_execution":
      return msg("Running command");
    case "file_change":
      return msg("File change");
    case "file_search":
      return msg("File search");
    case "web_search":
      return msg("Web search");
    case "compaction":
      return msg("Compacting context");
    case "reasoning":
      return msg("Thinking");
    case "dynamic_tool":
      return msg("Tool call");
  }
}

export function ThreadProgress({
  thread,
  active,
}: {
  thread: EnvironmentThreadShell;
  active?: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const { environmentId, id, runtime, runningSubagentCount: count = 0 } = thread;
  // Only the open conversation already has a live detail subscription.
  const latest = useQuietThreadVisibleTurnItems(
    active && runtime?.activeRunId ? scopeThreadRef(environmentId, id) : null,
  ).at(-1);
  const label = (() => {
    if (runtime?.status === "queued") return m(msg({ context: "agent status" })`Queued`);
    if (runtime?.status === "preparing") return gt`Preparing`;
    if (runtime?.status === "starting") return m(msg("Starting"));
    if (count > 0)
      return gt`${plural({ count }, { one: part`${{ count }} active agent`, other: part`${{ count }} active agents` })}`;
    if (thread.blockedOnThreadWait) return m(msg("Waiting"));
    if (
      latest?.sourceThreadId === id &&
      latest.item.runId === runtime?.activeRunId &&
      latest.item.status === "running"
    ) {
      const work = workLabel(latest.item);
      if (work) return m(work);
    }
    // An unawaited background command might be a dev server from an earlier run.
    const task = thread.pendingBackgroundTasks.find((task) => task.awaited);
    if (task?.kind === "command") return m(msg("Waiting on a command"));
    if (task?.kind === "monitor") {
      return { text: gt`Monitoring`, tooltip: m(msg("Waiting on a monitor")) };
    }
    if (task || runtime?.status === "waiting" || runtime?.status === "idle")
      return m(msg("Waiting"));
    return null;
  })();
  const startedAt = label === null ? resolveThreadWorkingStartedAt(thread) : null;
  const display = label ?? gt`Running`;
  const text = typeof display === "string" ? display : display.text;
  const tooltip = typeof display === "string" ? display : display.tooltip;
  const start = startedAt ? Date.parse(startedAt) : null;
  return (
    <SharedTooltipTrigger render={<span className="block truncate tabular-nums" />} label={tooltip}>
      {start === null ? (
        text
      ) : (
        <span
          ref={tickTextContent(
            (now) => formatWorkingDurationLabel(toServerClock(environmentId, now) - start, m),
            true,
          )}
        />
      )}
    </SharedTooltipTrigger>
  );
}
