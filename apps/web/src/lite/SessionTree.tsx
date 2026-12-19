import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  type EnvironmentThreadShell,
  threadFollowsConnection,
} from "@t3tools/client-runtime/state/models";
import type { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import {
  ArrowUpRightIcon,
  CheckIcon,
  CircleAlertIcon,
  PlayIcon,
  ChevronRightIcon,
} from "lucide-react";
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
import {
  RelativeTimeLabel,
  resolveSidebarThreadStatus,
  TopStatusIcon,
} from "../components/sidebar/SidebarThreadRow";
import { useUiStateStore } from "../uiStateStore";
import {
  hasUnseenCompletion,
  resolveThreadListRowStatus,
} from "@t3tools/client-runtime/state/thread-status";
import { cn } from "../lib/utils";
import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import {
  type Badges,
  CheckBadges,
  useActivityBadges,
  ThreadTag,
  ThreadChecks,
  useLaunchLinks,
} from "./SidebarBadges";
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

function activityRow(t: Thread) {
  // A finished provider may still have an idle runtime. Keep real background waits visible.
  return t.runtime?.status === "idle" && !threadFollowsConnection(t) ? { ...t, runtime: null } : t;
}

function activity(t: Thread, visits: Visits) {
  const lastVisitedAt = resolveThreadLastVisitedAt(t.lastVisitedAt, visits[keyOf(t)]);
  const base = activityRow(t);
  const row = base.lastVisitedAt === lastVisitedAt ? base : { ...base, lastVisitedAt };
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
    case "waiting":
      return 2;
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
export function SessionRows({ rows, active, onOpen }: Navigation & { rows: readonly Child[] }) {
  const gt = useGT();
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  return rows.map(({ key, thread, depth, shortcut }) => {
    const { topStatus } = resolveSidebarThreadStatus(
      activityRow(thread),
      resolveThreadLastVisitedAt(thread.lastVisitedAt, visits[key]),
      null,
      gt,
    );
    const current = !shortcut && key === active;
    return (
      <span
        key={key}
        data-lite-child=""
        data-shortcut={shortcut || undefined}
        className={current ? "flex rounded-md bg-sidebar-row-selected" : "flex"}
        style={{ paddingInlineStart: 14 + Math.min(depth, 4) * 12 }}
      >
        <Button
          size="xs-multiline"
          variant={current ? "ghost" : "ghost-muted"}
          aria-current={current ? "page" : undefined}
          className="w-full min-w-0 justify-start"
          title={thread.title}
          onClick={() => onOpen(scopeThreadRef(thread.environmentId, thread.id))}
        >
          <span
            aria-hidden
            className="h-3 w-2.5 shrink-0 -translate-y-1 rounded-es border-s border-b border-sidebar-foreground/20"
          />
          <span className="min-w-0 flex-1 line-clamp-2 wrap-anywhere text-start">
            {thread.title}
          </span>
          {shortcut ? (
            <span className="inline-flex max-w-[38%] shrink-0 items-center gap-0.5 text-xs text-secondary-label">
              <span className="truncate">{thread.group?.name ?? gt`Unassigned`}</span>
              <ArrowUpRightIcon aria-hidden className="size-3 shrink-0" />
            </span>
          ) : (
            <>
              <ThreadTag threadKey={key} />
              {thread.pullRequests.length > 0 && (
                <ThreadChecks threadKey={key} prs={thread.pullRequests} />
              )}
            </>
          )}
          {topStatus ? (
            <span role="img" aria-label={topStatus.label} className={topStatus.className}>
              <TopStatusIcon icon={topStatus.icon} />
            </span>
          ) : null}
        </Button>
      </span>
    );
  });
}

type InboxProps = Navigation & {
  threads: ReadonlyMap<string, Thread>;
  snoozed?: ReadonlySet<string>;
};

export function ActivityList(props: InboxProps) {
  const badges = useActivityBadges();
  return <ActivityInbox {...props} badges={badges} />;
}

export function ActivityInbox({
  threads,
  active,
  onOpen,
  snoozed,
  badges,
}: InboxProps & { badges: Badges }) {
  const gt = useGT();
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const action: Thread[] = [],
    running: Thread[] = [],
    unread: Thread[] = [];
  for (const [key, thread] of threads) {
    if (snoozed?.has(key) || thread.settledOverride === "settled") continue;
    const rank = activity(thread, visits);
    const checks = badges[key]?.checks;
    const needsReview =
      checks &&
      thread.pullRequests.some((pr) => {
        if (pr.snapshot?.state !== "open") return false;
        const check = checks[pr.repository.toLowerCase() + "#" + pr.number];
        return (
          check &&
          (check.ci === "failing" ||
            check.changesRequested ||
            (check.unresolved ?? 0) > 0 ||
            (!(check.draft ?? pr.snapshot.isDraft) &&
              check.ci !== "pending" &&
              (check.approvalPending || check.review)))
        );
      });
    if (rank === 1 || needsReview) action.push(thread);
    else if (rank === 2) running.push(thread);
    else if (rank === 3) unread.push(thread);
  }
  if (!action.length && !running.length && !unread.length)
    return (
      <div className="p-3 text-center text-xs text-secondary-label">{gt`No threads found`}</div>
    );
  const next = () => {
    const index = action.findIndex((t) => keyOf(t) === active);
    const target = action[(index + 1) % action.length];
    if (target) onOpen(scopeThreadRef(target.environmentId, target.id));
  };
  const sections = [
    {
      title: gt`Needs attention`,
      rows: action,
      Icon: CircleAlertIcon,
      color: "text-warning-foreground",
    },
    { title: gt`Running`, rows: running, Icon: PlayIcon, color: "text-info-foreground" },
    { title: gt`Unread results`, rows: unread, Icon: CheckIcon, color: "text-secondary-label" },
  ];
  return (
    <div
      className="lite-inbox"
      role="group"
      aria-label={gt`Activity`}
      onKeyDown={(e) => {
        if (
          action.length > 1 &&
          e.key === "n" &&
          !e.metaKey &&
          !e.altKey &&
          !e.ctrlKey &&
          !e.nativeEvent.isComposing
        ) {
          e.preventDefault();
          e.stopPropagation();
          next();
        }
      }}
    >
      {sections.map(({ title, rows, Icon, color }) => {
        if (!rows.length) return null;
        rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return (
          <section key={title} aria-label={title}>
            <div className="flex h-8 items-center gap-1.5 px-2 text-xs font-medium">
              <Icon aria-hidden className={cn("size-3.5", color)} />
              <h3>{title}</h3>
              <span className="text-secondary-label tabular-nums">{rows.length}</span>
              {rows === action && rows.length > 1 && (
                <Button
                  size="xs"
                  variant="ghost-muted"
                  className="ms-auto"
                  aria-keyshortcuts="N"
                  onClick={next}
                >
                  {gt`Next`}
                  <kbd className="text-2xs opacity-75">N</kbd>
                </Button>
              )}
            </div>
            {rows.map((thread) => {
              const key = keyOf(thread);
              const checks = badges[key]?.checks;
              const { topStatus } = resolveSidebarThreadStatus(
                activityRow(thread),
                resolveThreadLastVisitedAt(thread.lastVisitedAt, visits[key]),
                null,
                gt,
              );
              const rank = activity(thread, visits);
              return (
                <div
                  key={key}
                  className={cn("rounded-md", active === key && "bg-sidebar-row-selected")}
                >
                  <Button
                    variant="ghost"
                    size="xs-multiline"
                    className="w-full min-w-0 justify-start"
                    aria-current={active === key ? "page" : undefined}
                    onClick={() => onOpen(scopeThreadRef(thread.environmentId, thread.id))}
                  >
                    <span className="lite-inbox-row flex w-full min-w-0 flex-col items-stretch gap-0.5 text-start">
                      <span className="flex min-w-0 items-baseline gap-2">
                        <span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">
                          {thread.title}
                        </span>
                        <span className="shrink-0 text-2xs text-secondary-label tabular-nums">
                          <RelativeTimeLabel timestamp={resolveThreadActivityTimestamp(thread)} />
                        </span>
                      </span>
                      <span className="flex min-w-0 items-center gap-1.5 text-xs text-secondary-label">
                        <span className="min-w-0 flex-1 truncate">
                          {thread.group?.name ?? gt`Unassigned`}
                        </span>
                        {rank !== 0 && topStatus && (
                          <span
                            className={cn(
                              "inline-flex min-w-0 items-center gap-1",
                              topStatus.className,
                            )}
                          >
                            <TopStatusIcon icon={topStatus.icon} />
                            {rank === 1 && <span className="truncate">{topStatus.label}</span>}
                          </span>
                        )}
                        {checks && thread.pullRequests.length > 0 && (
                          <CheckBadges checks={checks} prs={thread.pullRequests} />
                        )}
                      </span>
                    </span>
                  </Button>
                </div>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
