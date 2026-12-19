import { connect } from "./endpoint";
import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { useState, useSyncExternalStore } from "react";
import { SettingsRow, SettingsSection } from "../components/settings/settingsLayout";
import { Button } from "../components/ui/button";
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from "../components/ui/select";
import { Switch } from "../components/ui/switch";
import { useFormattingLocale } from "../i18n/I18nProvider";

const config = Schema.Struct({
  enabled: Schema.Boolean,
  minutes: Schema.Number,
  automatic: Schema.optionalKey(Schema.Boolean),
});
const run = Schema.Struct({
  status: Schema.String,
  last: Schema.optionalKey(Schema.Number),
  next: Schema.optionalKey(Schema.Number),
});
const decode = Schema.decodeUnknownSync(
  Schema.fromJsonString(
    Schema.Struct({
      settings: Schema.Struct({ organizer: config, ci: config, model: Schema.String }),
      intervals: Schema.Array(Schema.Number),
      models: Schema.Array(Schema.String),
      error: Schema.Boolean,
      organizer: run,
      ci: run,
    }),
  ),
);

type Connection = { socket: WebSocket; state: ReturnType<typeof decode> };

function taskFeed(open: () => Promise<WebSocket>) {
  let current: Connection | null | undefined;
  return {
    snapshot: () => current,
    subscribe(notify: () => void) {
      let closed = false;
      let client: WebSocket | undefined;
      function update(value: Connection | null) {
        if (closed) return;
        current = value;
        notify();
      }
      void open().then(
        (socket) => {
          if (closed) {
            socket.close();
            return;
          }
          client = socket;
          socket.onclose = () => update(null);
          socket.onmessage = (event) => {
            try {
              update({ socket, state: decode(event.data) });
            } catch {
              socket.close();
            }
          };
        },
        () => update(null),
      );
      return () => {
        closed = true;
        client?.close();
      };
    },
  };
}

export function LocalTasks({ open = connect }: { open?: () => Promise<WebSocket> }) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const [feed, setFeed] = useState(() => taskFeed(open));
  const connection = useSyncExternalStore(feed.subscribe, feed.snapshot);
  const heading = gt`This device`;
  if (!connection) {
    return (
      <SettingsSection title={heading}>
        <SettingsRow
          title={connection === null ? gt`Offline` : gt`Connecting`}
          control={
            connection === null ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setFeed(taskFeed(open));
                }}
              >{gt`Retry`}</Button>
            ) : null
          }
        />
      </SettingsSection>
    );
  }
  const { socket, state } = connection;
  const send = (change: object) => {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(change));
  };
  const minutes = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "minute",
    unitDisplay: "short",
  });
  const time = new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" });
  const working = state.organizer.status === "running" || state.ci.status === "running";
  return (
    <SettingsSection
      title={heading}
      description={state.error ? gt`Could not update this task. Try again.` : undefined}
    >
      {(["organizer", "ci"] as const).map((job) => {
        const title = job === "organizer" ? gt`Organize threads` : gt`Sync pull request checks`;
        const { enabled, minutes: interval, automatic } = state.settings[job];
        const { last, next, status } = state[job];
        const busy = status === "running";
        const detail =
          status === "failed"
            ? gt`Failed`
            : status === "theme"
              ? gt`Quiet Reading is inactive`
              : status === "orbit"
                ? gt`Quit Orbit to resume`
                : status === "offline"
                  ? gt`Offline`
                  : busy
                    ? gt`Running`
                    : !enabled
                      ? gt`Paused`
                      : null;
        return (
          <SettingsRow
            key={job}
            title={title}
            description={
              <span className="flex flex-wrap gap-x-3 tabular-nums">
                {detail && (
                  <span
                    className={status === "failed" ? "text-error-foreground" : "text-foreground"}
                  >
                    {detail}
                  </span>
                )}
                {last && (
                  <span>
                    {gt`Last run`} {time.format(last)}
                  </span>
                )}
                {next && (
                  <span>
                    {gt`Next run`} {time.format(next)}
                  </span>
                )}
              </span>
            }
            control={
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost-muted"
                  disabled={working}
                  onClick={() => send({ job, action: "run" })}
                >{gt`Run now`}</Button>
                <Select
                  value={automatic ? 0 : interval}
                  disabled={busy}
                  onValueChange={(value) =>
                    send(
                      value === 0
                        ? { job, action: "automatic" }
                        : { job, action: "interval", minutes: value },
                    )
                  }
                >
                  <SelectTrigger size="sm" className="min-w-24" aria-label={title}>
                    <SelectValue>
                      {automatic ? gt`Automatic` : minutes.format(interval)}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectPopup>
                    {job === "ci" && <SelectItem value={0}>{gt`Automatic`}</SelectItem>}
                    {state.intervals.map((n) => (
                      <SelectItem key={n} value={n}>
                        {minutes.format(n)}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
                <Switch
                  aria-label={title}
                  checked={enabled}
                  disabled={busy}
                  onCheckedChange={(value) => send({ job, action: "enable", enabled: value })}
                />
              </div>
            }
          />
        );
      })}
      <SettingsRow
        title="OpenCode Go"
        description={gt`For organization, send up to 100 title characters and 700 characters of the latest user message per eligible thread.`}
        control={
          <Select
            value={state.settings.model}
            disabled={state.organizer.status === "running"}
            onValueChange={(model) => send({ job: "organizer", action: "model", model })}
          >
            <SelectTrigger size="sm" aria-label="OpenCode Go">
              <SelectValue>{state.settings.model}</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {state.models.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        }
      />
    </SettingsSection>
  );
}
