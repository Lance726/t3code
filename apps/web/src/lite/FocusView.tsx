import { parseScopedThreadKey, scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { CornerUpLeftIcon, FocusIcon, ListTodoIcon, XIcon } from "lucide-react";
import { useRef } from "react";
import { createPortal } from "react-dom";
import { create } from "zustand";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { SharedTooltipTrigger } from "../components/ui/shared-tooltip";
import { useSidebar, useSidebarVisibility } from "../components/ui/sidebar";
import { Toggle } from "../components/ui/toggle";
import { requestWorkspaceContentFocus } from "../lib/workspaceFocus";
import { useQuietThreadShell, useQuietThreadShells } from "../state/entities";
import { textDirection } from "../textDirection";
import { buildThreadRouteParams } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import {
  enterFocusView,
  exitFocusView,
  NEXT_STEP_MAX_LENGTH,
  setNextStep,
  useFocusViewActive,
  useFocusViewStore,
} from "./focusViewStore";
import { keyOf } from "./relations";
import { type AlertCounts, detailAlerts, type Scope, threadAlerts } from "./SessionTree";
import { useActivityBadges } from "./SidebarBadges";

export function FocusViewToggle() {
  const gt = useGT();
  const active = useFocusViewActive();
  const sidebar = useSidebar();
  return (
    <SharedTooltipTrigger
      render={<span className="flex shrink-0 [-webkit-app-region:no-drag] max-sm:me-3" />}
      label={active ? gt`Leave focus view and restore the layout` : gt`Hide the sidebar and panels`}
      side="bottom"
    >
      <Toggle
        pressed={active}
        onPressedChange={() => (active ? exitFocusView(sidebar) : enterFocusView(sidebar))}
        aria-label={gt`Focus view`}
        variant="ghost"
        size="sm"
      >
        <FocusIcon className="size-4" />
        <span className="text-xs max-lg:hidden">{gt`Focus`}</span>
      </Toggle>
    </SharedTooltipTrigger>
  );
}

/** Counts on the corner of a collapsed entry: failures at the top, pending work below. */
function AlertBadges({ pending, failed }: AlertCounts) {
  const gt = useGT();
  const badge =
    "flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-0.5 text-3xs leading-none font-semibold tabular-nums";
  const text = (count: number) => (count > 9 ? "9+" : count);
  if (!pending && !failed) return null;
  return (
    <span
      className="pointer-events-none absolute start-[calc(100%-0.375rem)] top-1/2 z-10 flex h-8 -translate-y-1/2 flex-col items-start justify-between"
      data-focus-alerts
    >
      {failed > 0 && (
        <span
          role="img"
          aria-label={gt`Failed: ${{ count: failed }}`}
          className={`${badge} bg-destructive text-white`}
        >
          {text(failed)}
        </span>
      )}
      {pending > 0 && (
        <span
          role="img"
          aria-label={gt`Needs attention: ${{ count: pending }}`}
          className={`${badge} mt-auto bg-background text-warning-foreground ring-1 ring-warning/60 ring-inset`}
        >
          {text(pending)}
        </span>
      )}
    </span>
  );
}

const useAlertSlot = create<{ readonly element: HTMLElement | null }>(() => ({ element: null }));
const setAlertSlot = (element: HTMLElement | null) => useAlertSlot.setState({ element });

/** Where the sidebar's counts show while it is collapsed. */
export function FocusAlertSlot() {
  return <span ref={setAlertSlot} className="contents" />;
}

/** Drawn by the sidebar, which stays mounted while collapsed, so both show the same counts. */
export function FocusSidebarAlerts(props: Scope) {
  const active = useFocusViewActive();
  const sidebarVisible = useSidebarVisibility();
  const slot = useAlertSlot((state) => state.element);
  if (!active || sidebarVisible || slot === null) return null;
  return createPortal(<SidebarAlerts {...props} />, slot);
}

function SidebarAlerts(props: Scope) {
  const badges = useActivityBadges();
  const visits = useUiStateStore((state) => state.threadLastVisitedAtById);
  return <AlertBadges {...threadAlerts(props, badges, visits)} />;
}

export function FocusDetailsAlerts({ threadRef }: { threadRef: ScopedThreadRef | null }) {
  const badges = useActivityBadges();
  const thread = useQuietThreadShell(threadRef);
  if (threadRef === null || thread === null) return null;
  return <AlertBadges {...detailAlerts(thread, badges[scopedThreadKey(threadRef)])} />;
}

export function FocusStrip({ threadKey }: { threadKey: string }) {
  return (
    <div className="chat-composer-lane shrink-0 bg-background" data-focus-strip>
      <div className="mx-auto flex h-9 w-full max-w-(--chat-content-max-width) items-center gap-2">
        <NextStep threadKey={threadKey} />
        <ContinueLast threadKey={threadKey} />
      </div>
    </div>
  );
}

function NextStep({ threadKey }: { threadKey: string }) {
  const gt = useGT();
  const step = useFocusViewStore((state) => state.nextSteps[threadKey] ?? "");
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex min-w-0 flex-1 items-center rounded-md ps-2 text-sm has-focus-visible:bg-accent/50">
      <ListTodoIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <Input
        ref={input}
        unstyled
        size="sm"
        className="min-w-0 flex-1"
        aria-label={gt`Next step`}
        placeholder={gt`Next step (optional)`}
        maxLength={NEXT_STEP_MAX_LENGTH}
        value={step}
        onChange={(event) => setNextStep(threadKey, event.target.value)}
        onBlur={() => setNextStep(threadKey, step.trim())}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing || event.keyCode === 229)
            return;
          event.preventDefault();
          requestWorkspaceContentFocus(event.currentTarget.ownerDocument);
        }}
      />
      {step && (
        <Button
          size="icon-xs"
          variant="ghost-muted"
          aria-label={gt`Clear next step`}
          onClick={() => {
            setNextStep(threadKey, "");
            input.current?.focus();
          }}
        >
          <XIcon />
        </Button>
      )}
    </div>
  );
}

function ContinueLast({ threadKey }: { threadKey: string }) {
  const gt = useGT();
  const navigate = useNavigate();
  const visits = useFocusViewStore((state) => state.visits);
  const open = new Map(
    useQuietThreadShells().flatMap((thread) =>
      thread.archivedAt || thread.deletedAt ? [] : [[keyOf(thread), thread.title] as const],
    ),
  );
  const key = visits.find((visit) => visit !== threadKey && open.has(visit));
  const ref = key === undefined ? null : parseScopedThreadKey(key);
  if (key === undefined || ref === null) return null;
  const title = open.get(key)!;
  return (
    <SharedTooltipTrigger
      side="bottom"
      label={<div dir={textDirection(title)}>{title}</div>}
      render={
        <Button
          size="xs"
          variant="ghost-muted"
          className="max-w-2/5 min-w-0 shrink"
          aria-label={gt`Continue last: ${{ title }}`}
          onClick={() =>
            void navigate({ to: "/$environmentId/$threadId", params: buildThreadRouteParams(ref) })
          }
        />
      }
    >
      <CornerUpLeftIcon />
      <span className="shrink-0 max-sm:hidden">{gt`Continue last`}</span>
      <span className="truncate text-foreground" dir={textDirection(title)}>
        {title}
      </span>
    </SharedTooltipTrigger>
  );
}
