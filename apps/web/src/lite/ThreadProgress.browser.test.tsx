import { expect, it, vi } from "vite-plus/test";
import { render } from "../../test/render";
import { makeStreamingTimelineFixture, makeThreadFixture } from "../test-fixtures";
import { ThreadProgress } from "./ThreadProgress";

it("distinguishes awaited work from detached commands while preserving active runtime", async () => {
  const { time, runId, threadId } = makeStreamingTimelineFixture();
  using _now = vi.spyOn(Date, "now").mockReturnValue(Date.parse(time(185)));
  const thread = makeThreadFixture({ id: threadId });
  const runtime = {
    activeRunId: runId,
    activityStartedAt: time(5),
    status: "running" as const,
    providerInstanceId: thread.providerInstanceId,
    providerName: null,
    lastError: null,
    updatedAt: time(15),
  };
  const running = { ...thread, runtime };
  const command = { taskId: "task", kind: "command" as const };
  await using screen = await render(
    <ThreadProgress thread={{ ...running, pendingBackgroundTasks: [command] }} />,
  );
  await expect.element(screen.getByText("3m")).toBeVisible();
  await screen.rerender(<ThreadProgress thread={{ ...running, runningSubagentCount: 2 }} />);
  await expect.element(screen.getByText("2 active agents")).toBeVisible();
  await screen.rerender(
    <ThreadProgress
      thread={{ ...running, pendingBackgroundTasks: [{ ...command, awaited: true }] }}
    />,
  );
  await expect.element(screen.getByText("Waiting on a command")).toBeVisible();
  await screen.rerender(
    <ThreadProgress
      thread={{
        ...running,
        pendingBackgroundTasks: [{ taskId: "monitor", kind: "monitor", awaited: true }],
      }}
    />,
  );
  await expect.element(screen.getByText("Monitoring")).toBeVisible();
  await screen.rerender(
    <ThreadProgress thread={{ ...thread, runtime: { ...runtime, status: "queued" } }} />,
  );
  await expect.element(screen.getByText("Queued")).toBeVisible();
  await screen.rerender(
    <ThreadProgress thread={{ ...thread, runtime: { ...runtime, status: "starting" } }} />,
  );
  await expect.element(screen.getByText("Starting")).toBeVisible();
  await screen.rerender(
    <ThreadProgress thread={{ ...thread, runtime: { ...runtime, activityStartedAt: null } }} />,
  );
  await expect.element(screen.getByText("Running")).toBeVisible();
});
