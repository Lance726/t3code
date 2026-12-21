import { PullRequestCheckStatus, type ThreadPullRequestLink } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useSyncExternalStore } from "react";
import {
  CircleAlertIcon,
  MessageSquareTextIcon,
  UserRoundIcon,
  PencilLineIcon,
} from "lucide-react";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { connect } from "./endpoint";

const badge = Schema.Struct({
  parent: Schema.optionalKey(Schema.String),
  labels: Schema.Array(Schema.Struct({ name: Schema.String, hue: Schema.Int })),
  checks: Schema.Record(
    Schema.String,
    Schema.Struct({
      ci: Schema.optionalKey(Schema.String),
      running: Schema.optionalKey(Schema.Boolean),
      review: Schema.optionalKey(Schema.String),
      draft: Schema.optionalKey(Schema.Boolean),
      approvalPending: Schema.optionalKey(Schema.Boolean),
      changesRequested: Schema.optionalKey(Schema.Boolean),
      unresolved: Schema.optionalKey(Schema.Int),
      moreThreads: Schema.optionalKey(Schema.Boolean),
      checksIncomplete: Schema.optionalKey(Schema.Boolean),
      shared: Schema.optionalKey(
        Schema.Struct({
          head: Schema.String,
          observedAt: Schema.Int,
          statuses: Schema.Record(Schema.String, PullRequestCheckStatus),
        }),
      ),
    }),
  ),
});
type Badge = typeof badge.Type;
const records = Schema.Record(Schema.String, badge);
const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Union([
      Schema.Struct({ badges: records }),
      Schema.Struct({ changed: records, removed: Schema.Array(Schema.String) }),
    ]),
  ),
);
export type Badges = Readonly<Record<string, Badge>>;
const listeners = new Map<() => void, string | undefined>();
let data: Badges = {};
let parents: readonly { child: string; parent: string }[] = [];
export function useLaunchLinks() {
  return useSyncExternalStore(subscribe, () => parents);
}
export function useActivityBadges() {
  return useSyncExternalStore(subscribe, () => data);
}
export function applyBadgeFrame(previous: Badges, payload: string) {
  const frame = decode(payload);
  if ("badges" in frame) return { next: frame.badges, keys: null };
  const next: Record<string, Badge> = { ...previous, ...frame.changed };
  for (const key of frame.removed) delete next[key];
  return { next, keys: new Set([...Object.keys(frame.changed), ...frame.removed]) };
}
type CheckState = Badge["checks"][string];
const byPullRequest = new Map<string, CheckState>();

export function useCheckState(key: string | null) {
  return useSyncExternalStore(subscribe, () => (key ? byPullRequest.get(key) : undefined));
}

function clearCheckStates() {
  if (!byPullRequest.size) return;
  byPullRequest.clear();
  for (const [notify, key] of listeners) if (!key) notify();
}

let socket: WebSocket | undefined;
let retry: number | undefined;
let delay = 1000;
function reconnect() {
  if (!listeners.size) return;
  retry = window.setTimeout(start, delay);
  delay = Math.min(delay * 2, 60000);
}
function start() {
  void connect("sidebar").then((client) => {
    if (!listeners.size || socket) {
      client.close();
      return;
    }
    socket = client;
    client.onclose = () => {
      if (socket === client) {
        socket = undefined;
        clearCheckStates();
        reconnect();
      }
    };
    client.onmessage = (event) => {
      if (socket !== client) return;
      try {
        const { next, keys } = applyBadgeFrame(data, event.data);
        delay = 1000;
        if (!keys || [...keys].some((key) => data[key]?.parent !== next[key]?.parent)) {
          parents = Object.entries(next).flatMap(([child, row]) =>
            row.parent ? [{ child, parent: row.parent }] : [],
          );
        }
        byPullRequest.clear();
        for (const [thread, row] of Object.entries(next)) {
          const prefix = thread.slice(0, thread.indexOf(":") + 1);
          for (const [pr, state] of Object.entries(row.checks)) {
            if (state.shared) byPullRequest.set(prefix + pr, state);
          }
        }
        data = next;
        for (const [notify, key] of listeners) if (!keys || !key || keys.has(key)) notify();
      } catch {
        client.close();
      }
    };
  }, reconnect);
}
function subscribe(notify: () => void, key?: string) {
  if (!window.desktopBridge || window.location.protocol !== "t3code:") return () => {};
  listeners.set(notify, key);
  if (listeners.size === 1) start();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      window.clearTimeout(retry);
      socket?.close();
      socket = undefined;
      clearCheckStates();
    }
  };
}

const colors = ["#18836c", "#af7112", "#386fc4", "#bb5023", "#737680", "#6855b2"];
export function Tag({ labels }: { labels: Badge["labels"] }) {
  const first = labels[0];
  if (!first) return null;
  return (
    <span
      className="lite-tag"
      aria-label={labels.map((t) => t.name).join(" · ")}
      style={{ color: `color-mix(in srgb, ${colors[first.hue]} 72%, var(--foreground))` }}
    >
      {labels
        .slice(0, 2)
        .map((t) => t.name)
        .join(" · ")}
      {labels.length > 2 && ` +${labels.length - 2}`}
    </span>
  );
}
export function ThreadTag({ threadKey, outline }: { threadKey: string; outline?: boolean }) {
  const value = useSyncExternalStore(
    (notify) => subscribe(notify, threadKey),
    () => data[threadKey],
  );
  if (!value) return null;
  const follow = outline && value.labels.find((label) => label.name === "待跟进");
  return (
    <>
      <Tag labels={value.labels} />
      {follow && <CircleAlertIcon className="lite-follow" role="img" aria-label={follow.name} />}
    </>
  );
}

function ciProgress(state: CheckState) {
  if (state.checksIncomplete || !state.shared) return "…";
  const jobs = Object.entries(state.shared.statuses).filter(
    ([name]) => name.toLowerCase() !== "app-center/human-approval",
  );
  const completed = jobs.filter(
    ([, status]) => status !== "pending" && status !== "action-required",
  ).length;
  return jobs.length ? completed + "/" + jobs.length : "…";
}

export function CheckBadges({
  inline,
  checks,
  prs,
}: {
  inline?: boolean;
  checks: Badge["checks"];
  prs: readonly (Pick<ThreadPullRequestLink, "repository" | "number"> & {
    snapshot: { state: string; isDraft?: boolean } | null;
  })[];
}) {
  const gt = useGT();
  const statuses = prs.flatMap((pr) => {
    if (pr.snapshot?.state !== "open") return [];
    const key = pr.repository.toLowerCase() + "#" + pr.number;
    const state = checks[key];
    if (!state) return [];
    const draft = state.draft ?? pr.snapshot.isDraft;
    const review = state.review ?? (state.approvalPending && !draft ? gt`Awaiting review` : null);
    const count = state.unresolved ?? 0;
    const notes = count > 0 ? String(count) + (state.moreThreads ? "+" : "") : null;
    const ci =
      state.ci === "failing"
        ? gt`Failed`
        : state.ci === "pending"
          ? gt`Pending`
          : state.ci === "passing"
            ? gt`Done`
            : null;
    const changes = state.changesRequested ? gt`Changes requested` : null;
    const details = [
      draft ? gt`Draft` : null,
      ci ? "CI · " + ci : null,
      notes ? gt`Unresolved discussions` + " · " + notes : null,
      changes,
      review,
      state.checksIncomplete || state.moreThreads ? gt`Partial results` : null,
    ]
      .filter(Boolean)
      .join(" · ");
    if (!details) return [];
    const badge = [
      state.ci === "failing" && { tone: "failing", text: "×" },
      notes && { tone: "attention", text: notes, Icon: MessageSquareTextIcon },
      changes && { tone: "attention", text: changes, Icon: PencilLineIcon },
      state.ci === "pending" && { tone: "pending", text: ciProgress(state), ciProgress: true },
      (state.checksIncomplete || state.moreThreads) && {
        tone: "pending",
        text: gt`Partial results`,
      },
      review && { tone: "review", text: review, Icon: UserRoundIcon },
      draft && { tone: "draft", text: gt`Draft` },
      state.ci === "passing" && { tone: "passing", text: "✓" },
    ];
    const priority = badge.findIndex(Boolean);
    const primary = badge[priority];
    if (!primary) return [];
    return [{ ...primary, priority, details, key }];
  });
  const primary = statuses.sort((a, b) => a.priority - b.priority)[0];
  if (!primary) return null;
  const { Icon, tone, text } = primary;
  const displayText =
    !inline && tone === "review" ? text.replace(/^待 (@\S+) review$/u, "$1") : text;
  const summaries = statuses.map((s) => (statuses.length > 1 ? s.key + " · " : "") + s.details);
  return (
    <SharedTooltipTrigger
      side="right"
      label={summaries.map((summary) => (
        <div key={summary}>{summary}</div>
      ))}
      render={
        <span
          className={inline ? "lite-reason" : "lite-check"}
          data-state={tone}
          role="img"
          aria-label={summaries.join("; ")}
        />
      }
    >
      {!inline && Icon && <Icon aria-hidden />}
      <span aria-hidden="true" className="truncate">
        {inline && tone === "failing" ? (
          gt`CI failed`
        ) : inline && Icon === MessageSquareTextIcon ? (
          gt`Unresolved · ${{ count: text }}`
        ) : tone === "passing" || tone === "failing" || primary.ciProgress ? (
          <>CI {text}</>
        ) : (
          displayText
        )}
      </span>
    </SharedTooltipTrigger>
  );
}

export function ThreadChecks({
  threadKey,
  prs,
}: {
  threadKey: string;
  prs: readonly ThreadPullRequestLink[];
}) {
  const value = useSyncExternalStore(
    (notify) => subscribe(notify, threadKey),
    () => data[threadKey],
  );
  return value ? <CheckBadges checks={value.checks} prs={prs} /> : null;
}
