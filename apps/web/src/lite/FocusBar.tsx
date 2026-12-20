import { useGT } from "gt-react";
import { CircleAlertIcon, Clock3Icon, MailIcon, PlayIcon } from "lucide-react";
import { Toggle, ToggleGroup } from "../components/ui/toggle-group";
import "./focusBar.css";

const filters = [
  { key: "attention", Icon: CircleAlertIcon, color: "text-warning-foreground" },
  { key: "running", Icon: PlayIcon, color: "text-success-foreground" },
  { key: "unread", Icon: MailIcon, color: "text-info-foreground" },
  { key: "waiting", Icon: Clock3Icon, color: "text-secondary-label" },
] as const;

export type FocusFilter = (typeof filters)[number]["key"];

export function FocusBar({
  counts,
  selected,
  onSelect,
}: {
  counts: Record<FocusFilter, number>;
  selected: FocusFilter | "all" | null;
  onSelect: (filter: FocusFilter | null) => void;
}) {
  const gt = useGT();
  const labels = {
    attention: gt`Needs attention`,
    running: gt`Running`,
    unread: gt`Unread results`,
    waiting: gt`Waiting on others`,
  };
  const showWaiting = counts.waiting > 0 || selected === "waiting";
  return (
    <div
      data-lite-focus-bar=""
      className="mt-1 not-pointer-fine:mt-5 not-pointer-fine:mb-2"
      data-waiting={showWaiting || undefined}
    >
      <ToggleGroup
        variant="default"
        size="compact"
        className="w-full *:flex-auto *:shrink"
        aria-label={gt`Activity`}
        value={selected && selected !== "all" ? [selected] : []}
        onValueChange={(next) => onSelect(filters.find(({ key }) => key === next[0])?.key ?? null)}
      >
        {filters.map(({ key, Icon, color }) => {
          if (key === "waiting" && !showWaiting) return null;
          const count = counts[key];
          const description = labels[key] + " " + count;
          return (
            <Toggle key={key} value={key} aria-label={description} title={description}>
              <span className="flex min-w-0 items-center gap-1.5 text-xs">
                <span className={count || selected === key ? color : "text-icon-muted"}>
                  <Icon aria-hidden className="size-3.5 opacity-100" />
                </span>
                <span data-lite-focus-label="" className="truncate text-secondary-label">
                  {key === "waiting"
                    ? gt`Waiting`
                    : key === "attention"
                      ? gt`Attention`
                      : key === "unread"
                        ? gt`Unread`
                        : labels[key]}
                </span>
                <span className="tabular-nums">{count}</span>
              </span>
            </Toggle>
          );
        })}
      </ToggleGroup>
    </div>
  );
}
