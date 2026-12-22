import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { threadGroups } from "@t3tools/client-runtime/state/thread-groups";
import { useGT } from "gt-react";
import { FlagIcon } from "lucide-react";

type Thread = EnvironmentThreadShell;

/** Saved on the thread, so renaming it drops the mark from every thread that has it. */
export const IMPORTANT_TAG = "重点";

// Settling keeps the tag but hides it, so a reopened thread is important again.
export function isImportant(thread: Thread) {
  return (
    thread.settledOverride !== "settled" && thread.source?.tags?.includes(IMPORTANT_TAG) === true
  );
}

/** Lists important threads first within each group, and within the ungrouped rows. */
export function importantFirst(threads: readonly Thread[]): readonly Thread[] {
  if (!threads.some(isImportant)) return threads;
  const lift = (rows: readonly Thread[]) => [
    ...rows.filter(isImportant),
    ...rows.filter((thread) => !isImportant(thread)),
  ];
  return [
    ...[...threadGroups(threads).values()].flatMap(lift),
    ...lift(threads.filter((thread) => !thread.group)),
  ];
}

export function ImportantFlag({ count }: { count?: number }) {
  const gt = useGT();
  const label = count === undefined ? gt`Important` : gt`Important: ${{ count }}`;
  return (
    <span role="img" aria-label={label} className="lite-important">
      <FlagIcon aria-hidden />
      {count}
    </span>
  );
}
