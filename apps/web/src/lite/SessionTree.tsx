import { FocusBar, type FocusFilter } from "./FocusBar";
import { ThreadProgress } from "./ThreadProgress";
import { sideThreadComposer, sideThreadKindOf } from "@t3tools/client-runtime/side-thread";
import { formatSelectedEffort } from "@t3tools/client-runtime/state/thread-execution";
import { formatModelSlugName } from "@t3tools/shared/model";
import { ProviderInstanceIcon } from "../components/chat/ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { shouldShowInstanceBadge } from "../providerInstances";
import { useFormattingLocale } from "../i18n/I18nProvider";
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
  CircleXIcon,
  MessageSquareTextIcon,
  ClockIcon,
  CheckIcon,
  BotIcon,
  CpuIcon,
  MessageCircleIcon,
  CircleAlertIcon,
  ChevronRightIcon,
} from "lucide-react";
import { useAtomMount } from "@effect/atom-react";
import { useEffect, useState } from "react";
import {
  readLocalStorageValue,
  writeLocalStorageValue,
  useLocalStorage,
} from "../hooks/useLocalStorage";
import { useQuietThreadVisibleTurnItems } from "../state/entities";
import { threadFamilies } from "../state/threads";
import { Button } from "../components/ui/button";
import { ImportantFlag, isImportant } from "./important";
import { indexThreads, launchedKeys, keyOf, type Child } from "./relations";
import { resolveThreadLastVisitedAt } from "../components/Sidebar.logic";
import {
  RelativeTimeLabel,
  type SidebarProviderEntry,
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
  const [overrides, setOverrides] = useState(new Map<string, boolean>());
  const [last, setLast] = useState(active);
  if (last !== active) {
    setLast(active);
    const root = active && tree.roots.get(active);
    if (root && overrides.get(root) === false) {
      const next = new Map(overrides);
      next.delete(root);
      setOverrides(next);
    }
  }
  const expanded = new Set<string>();
  const activeRoot = active && tree.roots.get(active);
  for (const key of tree.branches.keys()) {
    if (overrides.get(key) ?? key === activeRoot) expanded.add(key);
  }
  const toggle = useStableCallback((key: string) =>
    setOverrides(new Map(overrides).set(key, !expanded.has(key))),
  );
  return { ...tree, expanded, toggle };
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
  const badges = useActivityBadges();
  const totals = { attention: 0, running: 0, unread: 0, waiting: 0, done: 0 };
  const openCount = rows.filter((row) => !row.settled).length;
  for (const { thread, settled } of rows) {
    if (settled || thread.snoozedUntil) continue;
    const focus = focusOf(thread, badges[keyOf(thread)], visits);
    if (focus) totals[focus.filter]++;
    else if (thread.latestRun?.status === "completed") totals.done++;
  }
  const counts = [
    { count: totals.attention, label: gt`Needs attention`, color: "text-warning-foreground" },
    { count: totals.running, label: gt`Running`, color: "text-success-foreground" },
    { count: totals.unread, label: gt`Unread results`, color: "text-info-foreground" },
    { count: totals.waiting, label: gt`Waiting on others`, color: "text-secondary-label" },
    { count: totals.done, label: gt`Done`, color: "text-secondary-label" },
  ].filter((item) => item.count);
  // The server leaves idle subagents out until the branch opens, so a settled count would be wrong.
  const description = openCount
    ? [
        gt`Related threads` + " " + openCount,
        ...counts.map((item) => item.label + " " + item.count),
      ].join(" · ")
    : gt({ context: "thread status" })`Settled`;
  return (
    <Button
      variant="ghost"
      size="xs"
      className="shrink-0"
      data-lite-branch=""
      aria-expanded={open}
      aria-label={open ? gt`Collapse ${{ name }}` : gt`Expand ${{ name }}`}
      title={description}
      aria-description={description}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        toggle(keyOf(thread));
      }}
    >
      <span
        className={cn(
          "flex items-center gap-1 tabular-nums",
          counts[0]?.color ?? "text-secondary-label",
        )}
      >
        {openCount > 0 && (
          <>
            <MessageCircleIcon className="size-3" aria-hidden />
            {openCount}
          </>
        )}
        <ChevronRightIcon aria-hidden className={cn("size-2.5", open && "rotate-90")} />
      </span>
    </Button>
  );
}

type Navigation = { active: string | null; onOpen: (target: ScopedThreadRef) => void };
type ProviderMap = ReadonlyMap<string, SidebarProviderEntry>;

function SessionModel({
  thread,
  providers,
}: {
  thread: Thread;
  providers: ProviderMap | undefined;
}) {
  const selection = thread.modelSelection;
  const provider = providers?.get(selection.instanceId);
  const model = provider?.models.find((candidate) => candidate.slug === selection.model);
  const effort = formatSelectedEffort(selection, model?.capabilities?.optionDescriptors);
  const name = model?.name || formatModelSlugName(selection.model);
  const label = [provider?.displayName ?? selection.instanceId, name, effort]
    .filter(Boolean)
    .join(" · ");
  return (
    <SharedTooltipTrigger
      side="right"
      label={label}
      render={
        <span
          role="img"
          aria-label={label}
          className="lite-provider inline-flex shrink-0 items-center"
        />
      }
    >
      {provider && providers ? (
        <ProviderInstanceIcon
          driverKind={provider.driverKind}
          displayName={provider.displayName}
          accentColor={provider.accentColor}
          acpRegistryAgentId={provider.acpRegistryAgentId}
          acpRegistryIconUrl={provider.acpRegistryIconUrl}
          showBadge={shouldShowInstanceBadge(provider, providers.values())}
          size="compact"
          iconClassName="text-sidebar-foreground"
        />
      ) : (
        <CpuIcon aria-hidden className="size-3.5 text-secondary-label" />
      )}
    </SharedTooltipTrigger>
  );
}

type RowsProps = Navigation & {
  rows: readonly Child[];
  providers?: ReadonlyMap<string, ProviderMap> | undefined;
};

/** Loads the idle subagents that shells leave out, so the settled list is complete. */
export function BranchFamily({ thread }: { thread: Thread }) {
  useAtomMount(threadFamilies.mountAtom(thread.environmentId, thread.id, "lite-branch"));
  return null;
}

export function SessionRows({ rows, ...props }: RowsProps) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const settled = rows.filter((row) => row.settled);
  return (
    <>
      <RowList {...props} rows={rows.filter((row) => !row.settled)} />
      {settled.length > 0 && (
        <span
          data-lite-child=""
          className="relative flex min-w-0"
          style={{ paddingInlineStart: "calc(var(--lite-indent, 0px) + 38px)" }}
        >
          <span
            aria-hidden
            data-lite-guide=""
            className="pointer-events-none absolute inset-y-0 w-px bg-sidebar-foreground/15"
            style={{ insetInlineStart: "calc(var(--lite-indent, 0px) + 36px)" }}
          />
          <Button
            size="xs"
            variant="ghost-muted"
            aria-expanded={open}
            className="w-full min-w-0 justify-start"
            onClick={() => setOpen(!open)}
          >
            <ChevronRightIcon aria-hidden className={cn("size-2.5", open && "rotate-90")} />
            <span className="lite-settled">{gt({ context: "thread status" })`Settled`}</span>
          </Button>
        </span>
      )}
      {open && <RowList {...props} rows={settled} />}
    </>
  );
}

function RowList({ rows, active, onOpen, providers }: RowsProps) {
  const gt = useGT();
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const locale = useFormattingLocale();
  const readOnly = new Set<string>();
  const titles = new Set<string>();
  const duplicates = new Set<string>();
  for (const { key, thread } of rows) {
    const kind = sideThreadKindOf(thread.source);
    if (kind && sideThreadComposer(kind) === "read-only") readOnly.add(key);
    if (titles.has(thread.title)) duplicates.add(thread.title);
    titles.add(thread.title);
  }
  const timestamp = duplicates.size
    ? new Intl.DateTimeFormat(locale, {
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      })
    : null;
  // Keep descendants next to their parents when the tree has multiple levels.
  const split = readOnly.size > 0 && rows.every((row) => row.depth === 1);
  const ordered = split
    ? rows.toSorted((a, b) => Number(readOnly.has(a.key)) - Number(readOnly.has(b.key)))
    : rows;
  return ordered.map(({ key, thread, depth, shortcut, settled }, index) => {
    const previous = ordered[index - 1];
    const next = ordered[index + 1];
    const level = Math.min(depth, 4);
    const task = readOnly.has(key);
    const label =
      split && (!previous || task !== readOnly.has(previous.key))
        ? task
          ? gt`Read-only tasks`
          : gt`Conversations`
        : null;
    const stamp = duplicates.has(thread.title)
      ? timestamp?.format(new Date(thread.createdAt))
      : null;
    const repeatedGroup =
      previous?.shortcut &&
      previous.depth === depth &&
      previous.thread.group?.id === thread.group?.id;
    const { topStatus, status } = resolveSidebarThreadStatus(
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
        data-settled={settled || undefined}
        className="relative flex min-w-0 flex-col"
        style={{
          paddingInlineStart: `calc(var(--lite-indent, 0px) + ${26 + level * 12}px)`,
        }}
      >
        {Array.from({ length: level }, (_, i) => (
          <span
            key={i}
            aria-hidden
            data-lite-guide=""
            className="pointer-events-none absolute w-px bg-sidebar-foreground/15"
            style={{
              insetInlineStart: `calc(var(--lite-indent, 0px) + ${36 + i * 12}px)`,
              top: previous && previous.depth > i ? 0 : 5,
              bottom: next && next.depth > i ? 0 : 5,
            }}
          />
        ))}
        {label && (
          <span
            data-lite-section=""
            className="flex items-center gap-2 px-2 pt-1.5 pb-0.5 text-2xs text-secondary-label"
          >
            {label}
            <span className="h-px flex-1 bg-border/60" />
          </span>
        )}
        <span className={cn("flex min-w-0", current && "rounded-md bg-sidebar-row-selected")}>
          <Button
            size="xs-multiline"
            variant={current ? "ghost" : "ghost-muted"}
            aria-current={current ? "page" : undefined}
            className="w-full min-w-0 justify-start"
            onClick={() => onOpen(scopeThreadRef(thread.environmentId, thread.id))}
          >
            {task && (
              <BotIcon
                aria-label={gt`Read-only tasks`}
                className="size-3.5 shrink-0 text-secondary-label"
              />
            )}
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <SharedTooltipTrigger
                side="top"
                align="start"
                label={stamp ? thread.title + " · " + stamp : thread.title}
                render={
                  <span
                    className={cn(
                      "lite-child-copy min-w-0 grow basis-24 text-start",
                      !task && !settled && "text-sidebar-foreground",
                    )}
                  />
                }
              >
                <span
                  className={
                    stamp
                      ? "flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-1"
                      : undefined
                  }
                >
                  <span className="line-clamp-2 wrap-anywhere">{thread.title}</span>
                  {stamp && (
                    <time
                      dateTime={thread.createdAt}
                      className="truncate text-2xs text-secondary-label tabular-nums"
                    >
                      {stamp}
                    </time>
                  )}
                </span>
                {shortcut && (
                  <span
                    data-repeat={repeatedGroup || undefined}
                    className="lite-source mt-0.5 flex min-w-0 items-center gap-1 text-secondary-label"
                  >
                    <ArrowUpRightIcon aria-hidden className="size-3 shrink-0" />
                    <span className="truncate">{thread.group?.name ?? gt`Unassigned`}</span>
                  </span>
                )}
              </SharedTooltipTrigger>
              {!shortcut && (
                <>
                  <ThreadTag threadKey={key} />
                  {thread.pullRequests.length > 0 && (
                    <ThreadChecks threadKey={key} prs={thread.pullRequests} />
                  )}
                </>
              )}
            </span>
            {status === "working" || status === "preparing" || status === "waiting" ? (
              <span className="lite-progress">
                <ThreadProgress thread={thread} active={current} />
              </span>
            ) : null}
            {topStatus && !(settled && topStatus.icon === "done") ? (
              <span role="img" aria-label={topStatus.label} className={topStatus.className}>
                {topStatus.icon === "working" ? (
                  <span className="lite-orbit" />
                ) : topStatus.icon === "done" ? (
                  <span className="lite-unread" />
                ) : (
                  <TopStatusIcon icon={topStatus.icon} />
                )}
              </span>
            ) : null}
            {providers && (
              <SessionModel thread={thread} providers={providers.get(thread.environmentId)} />
            )}
          </Button>
        </span>
      </span>
    );
  });
}

type Scope = {
  threads: ReadonlyMap<string, Thread>;
  snoozed?: ReadonlySet<string>;
  settled?: ReadonlySet<string>;
};

type FocusReason =
  | "direct"
  | "failed"
  | "discussions"
  | "changes"
  | "plan"
  | "follow"
  | "running"
  | "unread"
  | "ci"
  | "review";
type FocusEntry = { thread: Thread; reason: FocusReason | "completed"; completedAt?: string };
type Groups = Record<FocusFilter | "completed", FocusEntry[]>;

function reviewSignal(thread: Thread, checks: Badges[string]["checks"] | undefined) {
  if (!checks || thread.pullRequests.length === 0) return null;
  const open = thread.pullRequests.flatMap((pr) => {
    if (pr.snapshot?.state !== "open" || pr.host.toLowerCase() !== "github.com") return [];
    const check = checks[pr.repository.toLowerCase() + "#" + pr.number];
    return check ? [{ ...check, draft: check.draft ?? pr.snapshot.isDraft }] : [];
  });
  if (open.some((c) => c.ci === "failing")) return "failed";
  if (open.some((c) => (c.unresolved ?? 0) > 0)) return "discussions";
  if (open.some((c) => c.changesRequested)) return "changes";
  if (open.some((c) => c.ci === "pending")) return "ci";
  return open.some((c) => !c.draft && (c.approvalPending || c.review)) ? "review" : null;
}

function focusOf(
  thread: Thread,
  badge: Badges[string] | undefined,
  visits: Visits,
): { filter: FocusFilter; reason: FocusReason } | null {
  const rank = activity(thread, visits);
  if (rank === 1) return { filter: "attention", reason: "direct" };
  const signal = reviewSignal(thread, badge?.checks);
  if (signal === "failed" || signal === "discussions" || signal === "changes")
    return { filter: "attention", reason: signal };
  if (thread.hasActionableProposedPlan) return { filter: "attention", reason: "plan" };
  if (rank === 2) return { filter: "running", reason: "running" };
  if (rank === 3) return { filter: "unread", reason: "unread" };
  if (signal) return { filter: "waiting", reason: signal };
  if (badge?.labels.some((label) => label.name === "待跟进"))
    return { filter: "attention", reason: "follow" };
  return null;
}

export function groupActivity(
  { threads, snoozed, settled }: Scope,
  badges: Badges,
  visits: Visits,
  today?: Date,
) {
  const groups: Groups = { attention: [], running: [], unread: [], waiting: [], completed: [] };
  const localDay = today?.toDateString();
  for (const [key, thread] of threads) {
    if (snoozed?.has(key) || settled?.has(key) || thread.settledOverride === "settled") continue;
    const focus = focusOf(thread, badges[key], visits);
    if (focus) groups[focus.filter].push({ thread, reason: focus.reason });
    else if (
      localDay &&
      thread.latestRun?.status === "completed" &&
      thread.latestRun.completedAt &&
      !thread.source?.latestRunQuiet &&
      new Date(thread.latestRun.completedAt).toDateString() === localDay
    ) {
      groups.completed.push({
        thread,
        reason: "completed",
        completedAt: thread.latestRun.completedAt,
      });
    }
  }
  return groups;
}

export function ActivityFilters(
  props: Scope & {
    selected: FocusFilter | "all" | null;
    onSelect: (value: FocusFilter | null) => void;
  },
) {
  const badges = useActivityBadges();
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const groups = groupActivity(props, badges, visits);
  return (
    <FocusBar
      selected={props.selected}
      onSelect={props.onSelect}
      counts={{
        attention: groups.attention.length,
        running: groups.running.length,
        unread: groups.unread.length,
        waiting: groups.waiting.length,
      }}
    />
  );
}

type InboxProps = Navigation & Scope & { filter?: FocusFilter | "all"; today?: Date };
export function ActivityList(props: InboxProps) {
  const badges = useActivityBadges();
  return <ActivityInbox {...props} badges={badges} />;
}

export function ActivityInbox(props: InboxProps & { badges: Badges }) {
  const { active, onOpen, badges, today, filter = "all" } = props;
  const gt = useGT();
  const visits = useUiStateStore((s) => s.threadLastVisitedAtById);
  const groups = groupActivity(props, badges, visits, today);
  const sections = [
    { title: gt`Needs attention`, rows: groups.attention },
    { title: gt`Running`, rows: groups.running },
    { title: gt`Unread results`, rows: groups.unread },
    { title: gt`Waiting on others`, rows: groups.waiting },
    { title: gt`Completed today`, rows: groups.completed },
  ].filter(({ rows }) => rows.length && (filter === "all" || rows === groups[filter]));
  const action = !today && (filter === "all" || filter === "attention") ? groups.attention : [];
  if (!sections.length)
    return (
      <div className="p-3 text-center text-xs text-secondary-label">
        {today ? gt`No activity yet.` : gt`No threads found`}
      </div>
    );
  const priority = (entry: FocusEntry) =>
    entry.reason === "direct" || entry.reason === "failed" ? 0 : entry.reason === "follow" ? 2 : 1;
  for (const { rows } of sections) {
    rows.sort((a, b) =>
      a.completedAt && b.completedAt
        ? Date.parse(b.completedAt) - Date.parse(a.completedAt)
        : Number(isImportant(b.thread)) - Number(isImportant(a.thread)) ||
          priority(a) - priority(b) ||
          b.thread.updatedAt.localeCompare(a.thread.updatedAt),
    );
  }
  const next = () => {
    const index = action.findIndex(({ thread }) => keyOf(thread) === active);
    const target = action[(index + 1) % action.length]?.thread;
    if (target) onOpen(scopeThreadRef(target.environmentId, target.id));
  };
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
      {sections.map(({ title, rows }) => {
        return (
          <section key={title} aria-label={title}>
            <div className="flex h-8 items-center gap-1.5 px-2 text-xs font-medium">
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
            {rows.map(({ thread, reason, completedAt }) => {
              const key = keyOf(thread);
              const checks = badges[key]?.checks;
              const { topStatus } = resolveSidebarThreadStatus(
                activityRow(thread),
                resolveThreadLastVisitedAt(thread.lastVisitedAt, visits[key]),
                null,
                gt,
              );
              const direct = reason === "direct" && topStatus;
              const failure = direct ? direct.icon === "failed" : reason === "failed";
              const showCheck =
                (reason === "failed" ||
                  reason === "changes" ||
                  reason === "discussions" ||
                  reason === "ci" ||
                  reason === "review") &&
                checks;
              const hint =
                reason === "plan" ? gt`Review plan` : reason === "follow" ? gt`Follow up` : null;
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
                    <span className="lite-inbox-row">
                      <span
                        className="lite-signal"
                        data-tone={
                          failure
                            ? "failed"
                            : rows === groups.attention
                              ? "attention"
                              : reason === "review" || reason === "ci"
                                ? "waiting"
                                : "normal"
                        }
                        aria-hidden
                      >
                        {direct ? (
                          <TopStatusIcon icon={direct.icon} />
                        ) : failure ? (
                          <CircleXIcon />
                        ) : reason === "discussions" ? (
                          <MessageSquareTextIcon />
                        ) : reason === "changes" ? (
                          <CircleAlertIcon />
                        ) : reason === "review" || reason === "ci" ? (
                          <ClockIcon />
                        ) : hint ? (
                          <CircleAlertIcon />
                        ) : reason === "running" ? (
                          <span className="lite-orbit" />
                        ) : reason === "completed" ? (
                          <CheckIcon className="text-secondary-label" />
                        ) : (
                          <span className="lite-unread" />
                        )}
                      </span>
                      <span data-lite-inbox-copy="" className="min-w-0 flex-1">
                        <span className="flex min-w-0 items-baseline gap-2">
                          <span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">
                            {isImportant(thread) && <ImportantFlag />}
                            {thread.title}
                          </span>
                          <span className="shrink-0 text-secondary-label tabular-nums">
                            <RelativeTimeLabel
                              timestamp={completedAt ?? resolveThreadActivityTimestamp(thread)}
                            />
                          </span>
                        </span>
                        <span className="lite-inbox-meta">
                          <span className="truncate">{thread.group?.name ?? gt`Unassigned`}</span>
                          {direct && (
                            <span
                              className="lite-reason"
                              data-state={failure ? "failing" : "attention"}
                            >
                              <span className="truncate">
                                {direct.icon === "input" ? gt`Needs input` : direct.label}
                              </span>
                            </span>
                          )}
                          {reason === "running" && (
                            <span className="lite-reason" data-state="running">
                              <ThreadProgress thread={thread} active={key === active} />
                            </span>
                          )}
                          {hint && <span className="lite-reason">{hint}</span>}
                          {showCheck && (
                            <CheckBadges inline checks={checks} prs={thread.pullRequests} />
                          )}
                        </span>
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
