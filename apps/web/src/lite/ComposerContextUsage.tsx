import { Button } from "../components/ui/button";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { useGT, useMessages } from "gt-react";
import { formatContextWindowCompactionMessage } from "../components/chat/compaction.logic";
import { Popover, PopoverPopup, PopoverTrigger } from "../components/ui/popover";
import { useFormattingLocale } from "../i18n/I18nProvider";
import { formatContextWindowTokens } from "../lib/contextWindow";
import { cn } from "../lib/utils";

export function ComposerContextUsage({
  usage,
}: {
  usage: Pick<
    ContextWindowSnapshot,
    "usedTokens" | "maxTokens" | "usedPercentage" | "autoCompactThreshold"
  >;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useFormattingLocale();
  const { usedTokens, maxTokens, usedPercentage, autoCompactThreshold } = usage;
  const limit = maxTokens != null && maxTokens > 0 ? maxTokens : null;
  const percent = limit !== null && usedPercentage !== null ? Math.round(usedPercentage) : null;
  const exact =
    limit === null
      ? gt`${{ usedTokens: usedTokens.toLocaleString(locale) }} tokens used`
      : gt`${{ used: usedTokens.toLocaleString(locale) }} of ${{ max: limit.toLocaleString(locale) }} tokens`;
  const label = gt({ context: "context window row label" })`Context`;
  const compact =
    formatContextWindowTokens(usedTokens, locale) +
    (limit !== null ? ` / ${formatContextWindowTokens(limit, locale)}` : "");
  return (
    <Popover>
      <PopoverTrigger
        render={<Button variant="ghost-muted" type="button" size="xs" />}
        openOnHover
        data-testid="composer-context-usage"
        aria-label={label + " · " + exact}
        className="group-has-[[data-chat-composer-mobile-collapsed=true]]/composer-stack:hidden"
      >
        <span
          className={cn(
            "lite-usage",
            percent !== null && percent >= 80 ? "text-warning-foreground" : "text-secondary-label",
          )}
        >
          {percent === null ? (
            <span>{formatContextWindowTokens(usedTokens, locale)}</span>
          ) : (
            <>
              <svg
                aria-hidden
                viewBox="0 0 16 16"
                className="size-3 -rotate-90"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <circle cx="8" cy="8" r="6" opacity="0.2" />
                <circle cx="8" cy="8" r="6" pathLength="100" strokeDasharray={`${percent} 100`} />
              </svg>
              <span>{percent}%</span>
              {percent >= 80 && <span className="lite-usage-limit">{compact}</span>}
            </>
          )}
        </span>
      </PopoverTrigger>
      <PopoverPopup side="top" align="start" padding="compact" aria-label={label}>
        <div className="text-xs leading-5 tabular-nums">
          <div className="font-medium">
            {label} · {compact}
          </div>
          <div className="text-secondary-label">{exact}</div>
          {autoCompactThreshold != null && autoCompactThreshold > 0 && (
            <div className="text-muted-foreground">
              {formatContextWindowCompactionMessage(autoCompactThreshold, m, locale)}
            </div>
          )}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
