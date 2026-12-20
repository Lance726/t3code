import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import { selectProjectGroupingSettings } from "@t3tools/client-runtime/state/project-grouping";
import { effectiveSnoozed } from "@t3tools/client-runtime/state/thread-settled";
import { useGT } from "gt-react";
import { ArrowLeftIcon } from "lucide-react";
import { WorkspacePageHeader } from "../components/WorkspacePageHeader";
import { useNavigateToMainApp } from "../components/sidebar/mainAppLocation";
import { Button } from "../components/ui/button";
import { SidebarInset } from "../components/ui/sidebar";
import { isElectron } from "../env";
import { useNowMinute } from "../hooks/useNowMinute";
import { useClientSettings } from "../hooks/useSettings";
import { useSidebarProjectGroups } from "../hooks/useSidebarProjectGroups";
import { useFormattingLocale } from "../i18n/I18nProvider";
import { resolveSidebarProjectScope } from "../sidebarProjectGrouping";
import { useAllEnvironmentProjectSnapshotsReady, useQuietThreadShells } from "../state/entities";
import { environmentProjects } from "../state/projects";
import { buildThreadRouteParams } from "../threadRoutes";
import { useUiStateStore } from "../uiStateStore";
import { ActivityList } from "./SessionTree";
import { keyOf } from "./relations";
import "./today.css";

export function TodayPage() {
  const gt = useGT();
  const locale = useFormattingLocale();
  const navigate = useNavigate();
  const back = useNavigateToMainApp();
  const now = useNowMinute() + ":00.000Z";
  const today = new Date(now);
  const excluded = useUiStateStore((s) => s.sidebarExcludedEnvironmentIds);
  const hidden = new Set(excluded);
  const groups = useSidebarProjectGroups(hidden);
  const settings = useClientSettings(selectProjectGroupingSettings);
  const keys = useUiStateStore((s) => s.sidebarProjectScopeKeys);
  const loaded = useAllEnvironmentProjectSnapshotsReady();
  const ready = useAtomValue(environmentProjects.projectConfigsReadyAtom);
  const { scopedProjectKeys } = resolveSidebarProjectScope({
    groups,
    keys,
    settings,
    canClearMissingScope: loaded && ready,
  });
  const shells = useQuietThreadShells();
  const threads = new Map(
    shells
      .filter(
        (thread) =>
          !thread.archivedAt &&
          !thread.deletedAt &&
          !hidden.has(thread.environmentId) &&
          (!scopedProjectKeys ||
            scopedProjectKeys.has(thread.environmentId + ":" + thread.projectId)) &&
          !effectiveSnoozed(thread, { now }),
      )
      .map((thread) => [keyOf(thread), thread] as const),
  );

  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      <WorkspacePageHeader electron={isElectron}>
        <Button
          variant="ghost-muted"
          size="sm"
          className="[-webkit-app-region:no-drag]"
          onClick={() => void back()}
        >
          <ArrowLeftIcon />
          {gt`Back`}
        </Button>
      </WorkspacePageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div data-lite-today="">
          <div className="mb-7 flex flex-wrap items-baseline justify-between gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{gt`Today`}</h1>
            <time className="text-sm text-secondary-label">
              {today.toLocaleDateString(locale, { weekday: "long", month: "long", day: "numeric" })}
            </time>
          </div>
          <ActivityList
            today={today}
            threads={threads}
            active={null}
            onOpen={(ref) =>
              void navigate({
                to: "/$environmentId/$threadId",
                params: buildThreadRouteParams(ref),
              })
            }
          />
        </div>
      </div>
    </SidebarInset>
  );
}
