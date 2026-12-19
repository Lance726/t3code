import type { ThreadPullRequestLink } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useSyncExternalStore } from "react";
import { MessageSquareTextIcon, UserRoundIcon, PencilLineIcon } from "lucide-react";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
import { connect } from "./endpoint";

const badge = Schema.Struct({
  parent: Schema.optionalKey(Schema.String),
  labels: Schema.Array(Schema.Struct({ name: Schema.String, hue: Schema.Int })),
  checks: Schema.Record(
    Schema.String,
    Schema.Struct({
      ci: Schema.optionalKey(Schema.String),
      review: Schema.optionalKey(Schema.String),
      draft: Schema.optionalKey(Schema.Boolean),
      approvalPending: Schema.optionalKey(Schema.Boolean),
      changesRequested: Schema.optionalKey(Schema.Boolean),
      unresolved: Schema.optionalKey(Schema.Int),
      moreThreads: Schema.optionalKey(Schema.Boolean),
      checksIncomplete: Schema.optionalKey(Schema.Boolean),
    }),
  ),
});
type Badge = typeof badge.Type;
const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      badges: Schema.Record(Schema.String, badge),
    }),
  ),
);

const listeners = new Set<() => void>();
let data: Readonly<Record<string, Badge>> = {};
let parents: readonly { child: string; parent: string }[] = [];
export function useLaunchLinks() {
  return useSyncExternalStore(subscribe, () => parents);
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
  void connect().then((client) => {
    if (!listeners.size || socket) {
      client.close();
      return;
    }
    socket = client;
    client.onclose = () => {
      if (socket === client) {
        socket = undefined;
        reconnect();
      }
    };
    client.onmessage = (event) => {
      if (socket !== client) return;
      try {
        const next = decode(event.data).badges;
        delay = 1000;
        const rows: Record<string, Badge> = {};
        for (const [key, value] of Object.entries(next)) {
          const old = data[key];
          rows[key] = old && JSON.stringify(old) === JSON.stringify(value) ? old : value;
        }
        const links = Object.entries(rows).flatMap(([child, row]) =>
          row.parent ? [{ child, parent: row.parent }] : [],
        );
        if (
          links.length !== parents.length ||
          links.some((link) => data[link.child]?.parent !== link.parent)
        )
          parents = links;
        data = rows;
        for (const notify of listeners) notify();
      } catch {
        client.close();
      }
    };
  }, reconnect);
}
function subscribe(notify: () => void) {
  if (!window.desktopBridge || window.location.protocol !== "t3code:") return () => {};
  listeners.add(notify);
  if (listeners.size === 1) start();
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      window.clearTimeout(retry);
      socket?.close();
      socket = undefined;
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
export function ThreadTag({ threadKey }: { threadKey: string }) {
  const value = useSyncExternalStore(subscribe, () => data[threadKey]);
  return value ? <Tag labels={value.labels} /> : null;
}

export function CheckBadges({
  checks,
  prs,
}: {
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
    const review = state.review ?? (state.approvalPending && !draft ? gt`Review required` : null);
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
      state.ci === "pending" && { tone: "pending", text: "…" },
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
  const summaries = statuses.map((s) => (statuses.length > 1 ? s.key + " · " : "") + s.details);
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            className="lite-check"
            data-state={tone}
            role="img"
            aria-label={summaries.join("; ")}
          />
        }
      >
        {Icon && <Icon aria-hidden />}
        <span className="truncate">
          {tone === "passing" || tone === "failing" || text === "…" ? <>CI {text}</> : text}
        </span>
      </TooltipTrigger>
      <TooltipPopup side="right">
        {summaries.map((summary) => (
          <div key={summary}>{summary}</div>
        ))}
      </TooltipPopup>
    </Tooltip>
  );
}

export function ThreadChecks({
  threadKey,
  prs,
}: {
  threadKey: string;
  prs: readonly ThreadPullRequestLink[];
}) {
  const value = useSyncExternalStore(subscribe, () => data[threadKey]);
  return value ? <CheckBadges checks={value.checks} prs={prs} /> : null;
}
