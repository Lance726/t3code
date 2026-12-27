import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import { isListedThreadLineage } from "@t3tools/contracts/orchestrationV2";

type Thread = EnvironmentThreadShell;
export type Child = {
  key: string;
  thread: Thread;
  depth: number;
  shortcut?: boolean;
  settled?: boolean;
};
export function keyOf(t: Thread) {
  return scopedThreadKey(scopeThreadRef(t.environmentId, t.id));
}

export function indexThreads(
  threads: readonly Thread[],
  projectScope: ReadonlySet<string> | null = null,
  folders = false,
) {
  const byKey = new Map<string, Thread>();
  const parents = new Map<string, string>();
  for (const t of threads) {
    if (
      t.deletedAt ||
      t.archivedAt ||
      (projectScope && !projectScope.has(t.environmentId + ":" + t.projectId))
    )
      continue;
    const key = keyOf(t);
    byKey.set(key, t);
    const local = t.forkedFrom?.type === "run" ? t.forkedFrom.threadId : t.lineage.parentThreadId;
    const parent = local ? scopeThreadRef(t.environmentId, local) : t.delegatedFrom;
    if (parent) parents.set(key, scopedThreadKey(parent));
  }
  const children = new Map<string, string[]>();
  const nested = new Set<string>();
  const shortcuts = new Set<string>();
  const independent = (t: Thread) =>
    t.pinnedAt != null || t.snoozedUntil != null || t.settledOverride === "settled";
  for (const [child, parent] of parents) {
    const t = byKey.get(child)!;
    const p = byKey.get(parent);
    if (!p || child === parent) continue;
    if (isListedThreadLineage(t.lineage) && !t.delegatedFrom) {
      if (t.group?.id !== p.group?.id) shortcuts.add(child);
      else if (folders || independent(t) || independent(p)) continue;
      else nested.add(child);
    }
    const list = children.get(parent);
    if (list) list.push(child);
    else children.set(parent, [child]);
  }
  const branches = new Map<string, Child[]>();
  const roots = new Map<string, string>();
  for (const root of children.keys()) {
    if (
      nested.has(root) ||
      !isListedThreadLineage(byKey.get(root)!.lineage) ||
      byKey.get(root)!.delegatedFrom
    )
      continue;
    const rows: Child[] = [];
    const settledRows: Child[] = [];
    const pending = [{ key: root, depth: 0 }];
    while (pending.length) {
      const { key, depth } = pending.pop()!;
      let settled = false;
      if (depth) {
        if (key === root || roots.has(key)) continue;
        const thread = byKey.get(key)!;
        settled = thread.settledOverride === "settled";
        const row = settled ? { key, depth: 1, thread, settled } : { key, depth, thread };
        const list = settled ? settledRows : rows;
        // A shortcut must not claim the original row or recursively duplicate its branch.
        if (shortcuts.has(key)) {
          list.push({ ...row, shortcut: true });
          continue;
        }
        roots.set(key, root);
        list.push(row);
      }
      const next = children.get(key);
      if (next)
        for (let i = next.length - 1; i >= 0; i--)
          // Open descendants of a settled thread take its place, since it moves to the settled list.
          pending.push({ key: next[i]!, depth: settled ? depth : depth + 1 });
    }
    rows.push(...settledRows);
    if (rows.length) branches.set(root, rows);
  }
  // A cycle or missing ancestor must never remove the last navigable row.
  for (const key of nested) if (!roots.has(key)) nested.delete(key);
  const listed = nested.size ? threads.filter((t) => !nested.has(keyOf(t))) : threads;
  // A manual move can reunite siblings even when different groups keep them apart in the tree.
  function relatedForGrouping(root: string) {
    const result: Thread[] = [];
    const family = new Set([root]);
    for (const parent of family) {
      for (const [child, source] of parents) {
        if (source !== parent || family.has(child)) continue;
        const thread = byKey.get(child);
        if (
          !thread ||
          thread.delegatedFrom ||
          !isListedThreadLineage(thread.lineage) ||
          thread.settledOverride === "settled"
        )
          continue;
        family.add(child);
        result.push(thread);
      }
    }
    return result;
  }
  return { byKey, branches, roots, listed, relatedForGrouping };
}
