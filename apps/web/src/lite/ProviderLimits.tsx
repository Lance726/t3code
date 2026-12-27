import { useAtomValue } from "@effect/atom-react";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
  type LimitPoolWindow,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";
import { useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import { ProviderInstanceIcon } from "../components/chat/ProviderInstanceIcon";
import { nextPoolReset } from "../components/chat/ThreadDetailsUsage.logic";
import { providerClients } from "../components/settings/providerDriverMeta";
import { Button } from "../components/ui/button";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useSidebarMobile } from "../components/ui/sidebar";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
} from "../components/usage/usagePagePreferences";
import { useHiddenNavigationEntries } from "../hooks/useHiddenNavigationEntries";
import { useNowMinute } from "../hooks/useNowMinute";
import { usePrimarySettings } from "../hooks/useSettings";
import { environmentPresentations } from "../state/presentation";
import { formatUpcomingTimestamp } from "../timestampFormat";
import { useUiStateStore } from "../uiStateStore";

function LimitDetails({
  label,
  windows,
  primary,
  now,
}: {
  label: string;
  windows: readonly LimitPoolWindow[];
  primary: LimitPoolWindow;
  now: number;
}) {
  const gt = useGT();
  const m = useMessages();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  return (
    <div className="grid grid-cols-[1fr_auto_auto] items-baseline gap-x-3 gap-y-1 text-xs tabular-nums">
      <span className="font-medium">{label}</span>
      <span className="text-right text-muted-foreground">{gt({
        context: "remaining usage",
      })`Left`}</span>
      <span className="text-right text-muted-foreground">{gt({
        context: "when the usage window resets",
      })`Resets`}</span>
      {windows.map((window) => {
        const next = nextPoolReset(window, now);
        return (
          <div
            key={`${window.kind}:${window.id}`}
            className={window === primary ? "contents font-semibold" : "contents"}
          >
            <span>{window.label}</span>
            <span className="text-right">{window.remainingPercent}%</span>
            <span className="text-right text-muted-foreground">
              {next
                ? formatUpcomingTimestamp(
                    new Date(next.at).toISOString(),
                    timestampFormat,
                    now,
                    undefined,
                    m,
                  )
                : gt`Unknown`}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function ProviderLimitStrip({
  presentations,
  now,
  onOpen,
}: {
  presentations: LimitPresentations;
  now: number;
  onOpen: () => void;
}) {
  const gt = useGT();
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  if (!pools.length) return null;
  return (
    <div className="lite-limits flex flex-wrap items-center empty:hidden">
      {pools.map((pool) => {
        const windows = displayLimitWindows(pool);
        const primary =
          windows.find((window) => window.id === "seven_day" && window.kind === "weekly") ??
          windows.find((window) => window.kind === "weekly") ??
          windows[0];
        if (!primary) return null;
        const label = providerClients.get(pool.driver)?.label ?? String(pool.driver);
        const left = primary.remainingPercent;
        return (
          <SharedTooltipTrigger
            key={pool.driver}
            label={<LimitDetails label={label} windows={windows} primary={primary} now={now} />}
            render={
              <Button
                className="w-1/4 min-w-13 max-w-16"
                variant="ghost-muted"
                size="compact"
                data-low={left <= 20 || undefined}
                aria-label={`${label} · ${primary.label} · ${gt({ context: "remaining usage" })`Left`} ${left}% · ${gt`Open usage`}`}
                onClick={onOpen}
              >
                <span className="inline-flex items-center gap-1.5 tabular-nums @max-[15rem]:gap-1 @max-[15rem]:text-2xs">
                  <ProviderInstanceIcon
                    driverKind={pool.driver}
                    displayName={label}
                    size="compact"
                    className="opacity-80"
                  />
                  <span
                    className={
                      left <= 10
                        ? "text-destructive"
                        : left <= 20
                          ? "text-warning-foreground"
                          : undefined
                    }
                  >
                    {left}%
                  </span>
                </span>
              </Button>
            }
          />
        );
      })}
    </div>
  );
}

export function ProviderLimits() {
  const [hidden] = useHiddenNavigationEntries();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const excluded = useUiStateStore((state) => state.sidebarExcludedEnvironmentIds);
  const now = Date.parse(`${useNowMinute()}:00Z`);
  const navigate = useNavigate();
  const { isMobile, setOpenMobile } = useSidebarMobile();
  if (hidden.includes("usage")) return null;
  return (
    <ProviderLimitStrip
      presentations={
        excluded.length
          ? new Map([...presentations].filter(([id]) => !excluded.includes(id)))
          : presentations
      }
      now={now}
      onOpen={() => {
        saveUsagePagePreferences({ ...readUsagePagePreferences(), metric: "limits" });
        if (isMobile) setOpenMobile(false);
        void navigate({ to: "/usage" });
      }}
    />
  );
}
