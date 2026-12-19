import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { useGT, useMessages } from "gt-react";
import { formatContextWindowCompactionMessage } from "../components/chat/compaction.logic";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../components/ui/tooltip";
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
  return (
    <div className="pointer-events-none flex justify-end px-2 pb-1 group-has-[[data-chat-composer-mobile-collapsed=true]]/composer-stack:hidden">
      <Tooltip>
        <TooltipTrigger
          render={<span tabIndex={0} />}
          data-testid="composer-context-usage"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-md bg-background/95 px-1.5 text-xs leading-4 text-secondary-label tabular-nums select-none"
        >
          {gt({ context: "context window row label" })`Context`}
          <span>
            {formatContextWindowTokens(usedTokens, locale)}
            {limit !== null ? ` / ${formatContextWindowTokens(limit, locale)}` : null}
          </span>
          {percent !== null && (
            <span
              className={cn(
                "inline-flex items-center gap-1",
                percent >= 90
                  ? "text-error-foreground"
                  : percent >= 80 && "text-warning-foreground",
              )}
            >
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
              {percent}%
            </span>
          )}
        </TooltipTrigger>
        <TooltipPopup side="top">
          {exact}
          {autoCompactThreshold != null && autoCompactThreshold > 0 && (
            <div className="text-muted-foreground">
              {formatContextWindowCompactionMessage(autoCompactThreshold, m, locale)}
            </div>
          )}
        </TooltipPopup>
      </Tooltip>
    </div>
  );
}
