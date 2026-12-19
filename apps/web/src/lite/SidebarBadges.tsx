import type { ThreadPullRequestLink } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useSyncExternalStore } from "react";
import { connect } from "./endpoint";

const badge = Schema.Struct({
  labels: Schema.Array(Schema.Struct({ name: Schema.String, hue: Schema.Int })),
  checks: Schema.Record(
    Schema.String,
    Schema.Struct({
      ci: Schema.optionalKey(Schema.String),
      review: Schema.optionalKey(Schema.String),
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
    snapshot: { state: string } | null;
  })[];
}) {
  const gt = useGT();
  const statuses = prs.flatMap((pr) => {
    if (pr.snapshot?.state !== "open") return [];
    const status = checks[pr.repository.toLowerCase() + "#" + pr.number];
    return status ? [status] : [];
  });
  const ci = ["failing", "pending", "passing"].find((s) => statuses.some((v) => v.ci === s));
  const review = statuses.find((s) => s.review)?.review;
  const label = ci === "failing" ? gt`Failed` : ci === "pending" ? gt`Pending` : gt`Done`;
  return (
    <>
      {ci && (
        <span className="lite-check" data-state={ci} role="img" aria-label={label}>
          CI {ci === "failing" ? "×" : ci === "pending" ? "…" : "✓"}
        </span>
      )}
      {review && <span className="lite-review">{review}</span>}
    </>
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
