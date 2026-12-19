import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type EnvironmentThreadShell,
  threadFollowsConnection,
} from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { CheckIcon, CircleAlertIcon, PlayIcon, ChevronRightIcon } from "lucide-react";
import { useEffect, useState } from "react";
import {
  readLocalStorageValue,
  writeLocalStorageValue,
  useLocalStorage,
} from "../hooks/useLocalStorage";
import { useQuietThreadVisibleTurnItems } from "../state/entities";
import { Button } from "../components/ui/button";
import { indexThreads, launchedKeys, keyOf, type Child } from "./relations";
import { resolveThreadLastVisitedAt } from "../components/Sidebar.logic";
import { resolveSidebarThreadStatus, TopStatusIcon } from "../components/sidebar/SidebarThreadRow";
import { useUiStateStore } from "../uiStateStore";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { ThreadTag, ThreadChecks, useLaunchLinks } from "./SidebarBadges";
import { useStableCallback } from "../hooks/useStableCallback";

const Links = Schema.Array(Schema.Struct({ parent: Schema.String, child: Schema.String }));
const empty: typeof Links.Type = [];

const storageKey = "t3.lite.launches.v1";

export function rememberLaunches(parent: string, children: readonly string[]) {
  if (!children.length) return;
  const links = readLocalStorageValue(storageKey, empty, Links);
  const known = new Set(links.map((link) => link.child));
  const added = children.filter((child) => !known.has(child)).map((child) => ({ parent, child }));
  if (added.length)
    writeLocalStorageValue(storageKey, [...links, ...added].slice(-512), empty, Links);
}

export function LaunchObserver({ current }: { current: ScopedThreadRef }) {
  const items = useQuietThreadVisibleTurnItems(current);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- retain launch IDs after the parent's projection unloads
  useEffect(() => {
    rememberLaunches(scopedThreadKey(current), launchedKeys(current, items));
  }, [current, items]);
  return null;
}

type Thread = EnvironmentThreadShell;
type Visits = Readonly<Record<string, string>>;

function activity(t: Thread, visits: Visits) {
  const lastVisitedAt = resolveThreadLastVisitedAt(t.lastVisitedAt, visits[keyOf(t)]);
  const row = t.lastVisitedAt === lastVisitedAt ? t : { ...t, lastVisitedAt };
  const status = resolveThreadListRowStatus(row);
  switch (status) {
    case "input":
    case "action":
    case "approval":
    case "request":
    case "failed":
    case "limited":
      return 1;
    case "working":
    case "preparing":
      return 2;
    case "waiting":
      if (row.runtime?.status !== "idle" || row.remoteWorking || threadFollowsConnection(row))
        return 2;
      return hasUnseenCompletion(row) ? 3 : 0;
    case "ready":
      return hasUnseenCompletion(row) ? 3 : 0;
    default:
      return 0;
  }
}

export function useSessionTree(
  threads: readonly Thread[],
  active: string | null,
  scope: ReadonlySet<string> | null,
  folders: boolean,
) {
  const [links] = useLocalStorage(storageKey, empty, Links);
  const launches = useLaunchLinks();
  const tree = indexThreads(
    threads,
    launches.length ? [...launches, ...links] : links,
    scope,
    folders,
  );
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const [overrides, setOverrides] = useState(new Map<string, boolean>());
  const [last, setLast] = useState(active);
  if (last !== active) {
    setLast(active);
    const root = active && tree.roots.get(active);
    if (root && overrides.has(root)) {
      const next = new Map(overrides);
      next.delete(root);
      setOverrides(next);
    }
  }
  const expanded = new Set<string>();
  for (const [key, rows] of tree.branches) {
    if (
      overrides.get(key) ??
      (key === active || rows.some((row) => row.key === active || activity(row.thread, visits)))
    )
      expanded.add(key);
  }
  const toggle = useStableCallback((key: string) =>
    setOverrides(new Map(overrides).set(key, !expanded.has(key))),
  );
  return { ...tree, expanded, toggle };
}

export function BranchSummary({ rows }: { rows: readonly Child[] }) {
  const gt = useGT();
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  let action = 0,
    working = 0,
    done = 0;
  for (const { thread } of rows) {
    const rank = activity(thread, visits);
    if (rank === 1) action++;
    else if (rank === 2) working++;
    else if (thread.latestRun?.status === "completed") done++;
  }
  const counts = [
    {
      count: action,
      label: gt`Needs attention`,
      Icon: CircleAlertIcon,
      color: "text-warning-foreground",
    },
    { count: working, label: gt`Running`, Icon: PlayIcon, color: "text-info-foreground" },
    { count: done, label: gt`Done`, Icon: CheckIcon, color: "text-secondary-label" },
  ].filter((item) => item.count);
  if (!counts.length) return null;
  const text = counts.map((item) => item.label + " " + item.count).join(" · ");
  return (
    <Tooltip>
      <TooltipTrigger render={<span className="lite-counts" role="img" aria-label={text} />}>
        {counts.map(({ count, label, Icon, color }) => (
          <span key={label} className={color}>
            <Icon aria-hidden />
            {count}
          </span>
        ))}
      </TooltipTrigger>
      <TooltipPopup>{text}</TooltipPopup>
    </Tooltip>
  );
}

export function BranchToggle({
  thread,
  rows,
  open,
  toggle,
}: {
  thread: Thread;
  rows: readonly Child[];
  open: boolean;
  toggle: (key: string) => void;
}) {
  const gt = useGT();
  const name = thread.title;
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const pending = !open && rows.some((row) => activity(row.thread, visits));
  return (
    <Button
      variant="ghost"
      size="icon-tiny"
      aria-expanded={open}
      aria-label={open ? gt`Collapse ${{ name }}` : gt`Expand ${{ name }}`}
      title={gt`Related threads` + " · " + rows.length}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        toggle(keyOf(thread));
      }}
    >
      <ChevronRightIcon
        className={
          open
            ? "size-3 rotate-90"
            : pending
              ? "size-3 text-info-foreground"
              : "size-3 text-secondary-label"
        }
      />
    </Button>
  );
}

type Navigation = { active: string | null; onOpen: (target: ScopedThreadRef) => void };
export function SessionRows({
  rows,
  active,
  onOpen,
  flat = false,
}: Navigation & { rows: readonly Child[]; flat?: boolean }) {
  const gt = useGT();
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  return rows.map(({ key, thread, depth }) => {
    const { topStatus } = resolveSidebarThreadStatus(
      thread,
      resolveThreadLastVisitedAt(thread.lastVisitedAt, visits[key]),
      null,
      gt,
    );
    return (
      <span
        key={key}
        data-lite-child={flat ? undefined : ""}
        className={key === active ? "flex rounded-md bg-sidebar-row-selected" : "flex"}
        style={{ paddingInlineStart: flat ? 0 : 14 + Math.min(depth, 4) * 12 }}
      >
        <Button
          size="xs-multiline"
          variant={flat || key === active ? "ghost" : "ghost-muted"}
          aria-current={key === active ? "page" : undefined}
          className="w-full justify-start"
          title={thread.title}
          onClick={() => onOpen(scopeThreadRef(thread.environmentId, thread.id))}
        >
          {flat ? null : (
            <span
              aria-hidden
              className="h-3 w-2.5 -translate-y-1 rounded-es border-s border-b border-sidebar-foreground/20"
            />
          )}
          <span className="min-w-0 flex-1 line-clamp-2 wrap-anywhere text-start">
            {thread.title}
          </span>
          <ThreadTag threadKey={key} />
          {thread.pullRequests.length > 0 && (
            <ThreadChecks threadKey={key} prs={thread.pullRequests} />
          )}
          {flat && thread.group ? (
            <span className="max-w-20 truncate text-xs text-secondary-label">
              {thread.group.name}
            </span>
          ) : null}
          {topStatus ? (
            <span
              role="img"
              aria-label={topStatus.label}

              className={topStatus.className}
            >
              <TopStatusIcon icon={topStatus.icon} />
            </span>
          ) : null}
        </Button>
      </span>
    );
  });
}

export function ActivityList({
  threads,
  ...nav
}: Navigation & { threads: ReadonlyMap<string, Thread> }) {
  const gt = useGT();
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const rows: (Child & { rank: number })[] = [];
  for (const [key, thread] of threads) {
    const rank = activity(thread, visits);
    if (rank) rows.push({ key, thread, depth: 0, rank });
  }
  rows.sort((a, b) => a.rank - b.rank || b.thread.updatedAt.localeCompare(a.thread.updatedAt));
  return rows.length ? (
    <SessionRows rows={rows} {...nav} flat />
  ) : (
    <div className="p-3 text-center text-xs text-secondary-label">{gt`No threads found`}</div>
  );
}
