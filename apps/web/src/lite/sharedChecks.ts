import type {
  PullRequestCheck,
  PullRequestChecks,
  PullRequestDetail,
} from "@t3tools/contracts/pullRequest";
import { useDeadlinePassed } from "../hooks/useDeadline";
import { useCheckState } from "./SidebarBadges";

type Detail = Pick<
  PullRequestDetail,
  "state" | "url" | "headSha" | "checks" | "observedAt" | "workflowApprovalsRequired"
>;
type CheckState = ReturnType<typeof useCheckState>;

export function sharedCheckKey(environmentId: string, detail: Detail | null) {
  if (detail?.state !== "open" || !detail.headSha) return null;
  const match = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)\/?$/i.exec(detail.url);
  return match ? environmentId + ":" + match[1]!.toLowerCase() + "#" + match[2] : null;
}

// Keep native metadata and workflow approval checks. Never guess at renamed or duplicate jobs.
export function matchSharedChecks(
  detail: Detail | null,
  state: CheckState,
): PullRequestChecks | null {
  const shared = state?.shared;
  if (
    !shared ||
    detail?.state !== "open" ||
    shared.head !== detail.headSha ||
    state.checksIncomplete ||
    detail.workflowApprovalsRequired ||
    detail.checks.length === 0 ||
    Object.keys(shared.statuses).length !== detail.checks.length
  )
    return null;
  const names = new Set<string>();
  const checks = [];
  for (const check of detail.checks) {
    if (
      check.placeholder ||
      check.status === "action-required" ||
      names.has(check.name) ||
      !Object.hasOwn(shared.statuses, check.name)
    )
      return null;
    names.add(check.name);
    const status = shared.statuses[check.name]!;
    if (
      status === "action-required" ||
      (status !== check.status && (detail.observedAt ?? 0) > shared.observedAt)
    )
      return null;
    checks.push(status === check.status ? check : { ...check, status });
  }
  return { state: "open", observedAt: shared.observedAt, checks };
}

export function useSharedChecks(environmentId: string, detail: Detail | null) {
  const state = useCheckState(sharedCheckKey(environmentId, detail));
  // Allow one scheduling delay beyond the one- or ten-minute background interval.
  const deadline = state?.shared
    ? state.shared.observedAt + (state.running || state.ci === "pending" ? 2 : 11) * 60_000
    : null;
  const expired = useDeadlinePassed(deadline);
  return expired ? null : matchSharedChecks(detail, state);
}

// The approval gate is a pending GitHub context, but no CI job is running for it.
// Keep this presentation separate from the checks used by merge and fix actions.
export function presentChecks(checks: readonly PullRequestCheck[]): readonly PullRequestCheck[] {
  return checks.map((check) =>
    check.status === "pending" && check.name.toLowerCase() === "app-center/human-approval"
      ? { ...check, status: "action-required" }
      : check,
  );
}
