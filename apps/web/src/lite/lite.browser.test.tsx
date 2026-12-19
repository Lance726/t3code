import "~/index.css";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId, type OrchestrationV2ProjectedTurnItem } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { makeThreadFixture, makeStreamingTimelineFixture } from "../test-fixtures";
import { ReviewControl } from "./ReviewControl";
import {
  SessionRows,
  BranchToggle,
  ActivityList,
  useSessionTree,
  rememberLaunches,
} from "./SessionTree";
import { botMentions, reviewBots } from "./bots";
import { indexThreads, launchedKeys } from "./relations";

const root = makeThreadFixture({ title: "Shared skills" });
const files = makeThreadFixture({ id: ThreadId.make("mcp:launch:files"), title: "Files" });
const mcp = makeThreadFixture({ id: ThreadId.make("mcp:launch:mcp"), title: "MCP" });
const ref = (t: typeof root) => scopeThreadRef(t.environmentId, t.id);
const key = (t: typeof root) => scopedThreadKey(ref(t));
function tool(toolName: string, output: unknown): OrchestrationV2ProjectedTurnItem {
  const first = makeStreamingTimelineFixture().visibleTurnItems[0]!;
  if (first.item.type !== "user_message") throw new Error("Expected a user message");
  return {
    ...first,
    sourceThreadId: root.id,
    item: {
      ...first.item,
      threadId: root.id,
      type: "dynamic_tool",
      toolName,
      input: {},
      output,
      status: "completed",
    },
  };
}

it("keeps local launches visible after switching to a child and hides unrelated threads", async () => {
  const unrelated = makeThreadFixture({ id: ThreadId.make("other"), title: "Unrelated" });
  const children = launchedKeys(ref(root), [
    tool("mcp__t3-code__t3_thread_launch", { structuredContent: { threadId: files.id } }),
    tool("t3-code.create_threads", {
      threads: [{ threadId: mcp.id }, { threadId: unrelated.id, status: "rolled_back" }],
    }),
    tool("t3-code.t3_thread_read", { threadId: unrelated.id }),
    {
      ...tool("t3-code.t3_thread_launch", { threadId: unrelated.id }),
      sourceThreadId: files.id,
      visibility: "inherited",
    },
  ]);
  expect(children).toEqual([key(files), key(mcp)]);
  const open = vi.fn();
  function View({ current }: { current: typeof root }) {
    const tree = useSessionTree([root, files, mcp, unrelated], key(current), null, false);
    const rows = tree.branches.get(key(root))!;
    const expanded = tree.expanded.has(key(root));
    return (
      <div style={{ width: 260 }}>
        <BranchToggle thread={root} rows={rows} open={expanded} toggle={tree.toggle} />
        <span>
          <span>{root.title}</span>
        </span>
        {expanded ? <SessionRows rows={rows} active={key(current)} onOpen={open} /> : null}
      </div>
    );
  }
  const view = (current: typeof root) => <View current={current} />;
  try {
    rememberLaunches(key(root), children);
    await using screen = await render(view(root));
    await screen.getByRole("button", { name: "Files" }).click();
    expect(open).toHaveBeenCalledWith(ref(files));
    await screen.rerender(view(files));
    await expect
      .element(screen.getByRole("button", { name: "Files" }))
      .toHaveAttribute("aria-current", "page");
    await expect.element(screen.getByRole("button", { name: "MCP" })).toBeVisible();
    await expect.element(screen.getByText("Shared skills")).toBeVisible();
    await expect.element(screen.getByText("Unrelated")).not.toBeInTheDocument();
    await screen.getByRole("button", { name: "Collapse Shared skills" }).click();
    await expect.element(screen.getByText("MCP")).not.toBeInTheDocument();
    await screen.rerender(view(mcp));
    await expect.element(screen.getByText("MCP")).toBeVisible();
    await screen.getByRole("button", { name: "Collapse Shared skills" }).click();
    await screen.getByRole("button", { name: "Expand Shared skills" }).click();
    await expect.element(screen.getByText("MCP")).toBeVisible();
    await screen.rerender(view(unrelated));
    await expect.element(screen.getByText("Shared skills")).toBeVisible();
  } finally {
    localStorage.removeItem("t3.lite.launches.v1");
  }
});

it("respects native parents, nested branches, environment boundaries and archived threads", () => {
  const fork = makeThreadFixture({
    id: ThreadId.make("fork"),
    lineage: { rootThreadId: root.id, parentThreadId: files.id, relationshipToParent: "fork" },
  });
  const other = { ...files, environmentId: EnvironmentId.make("other") };
  const threads = [root, files, fork, other, { ...mcp, archivedAt: "2026-01-01" }];
  const links = [
    { child: key(files), parent: key(root) },
    { child: key(mcp), parent: key(root) },
    { child: key(fork), parent: key(root) },
  ];
  const index = indexThreads(threads, links);
  expect(index.branches.get(key(root))?.map((row) => [row.thread.id, row.depth])).toEqual([
    [files.id, 1],
    [fork.id, 2],
  ]);
  expect(index.roots.has(key(other))).toBe(false);
  expect(index.listed).toEqual([root, other, threads.at(-1)]);
  expect(indexThreads(threads, [...links, { parent: key(fork), child: key(root) }]).listed).toEqual(
    threads,
  );
  const pinned = { ...files, pinnedAt: "2026-01-01" };
  expect(indexThreads([root, pinned], links).listed).toEqual([root, pinned]);
  const separate = { ...files, group: { id: "other", name: "Other" } };
  expect(indexThreads([root, separate], links).listed).toEqual([root, separate]);
});

it("selecting a review preset waits for the primary action and sends the same prompt as @", async () => {
  const open = vi.fn(async () => true);
  await using screen = await render(
    <div style={{ width: 248 }}>
      <ReviewControl open={open} />
    </div>,
  );
  await screen.getByRole("button", { name: "Choose project action" }).click();
  await page.getByRole("menuitem", { name: /CrossReview/ }).click();
  expect(open).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "Run CrossReview" }).click();
  expect(open).toHaveBeenCalledExactlyOnceWith({
    text: botMentions("cross")[0]!.prompt,
    titleSeed: "CrossReview",
    attachments: [],
  });
  expect(botMentions("bot")).toHaveLength(reviewBots.length);
  expect(botMentions("file")).toEqual([]);
});

it("links a delegated thread only to its named environment", () => {
  const remote = EnvironmentId.make("remote");
  const copy = { ...root, environmentId: remote };
  const task = {
    ...files,
    environmentId: remote,
    delegatedFrom: { ...ref(root), title: root.title },
  };
  const index = indexThreads([copy, root, task]);
  expect(index.roots.get(key(task))).toBe(key(root));
  expect(index.branches.has(key(copy))).toBe(false);
});

it("lists action and work across groups and leaves idle threads out", async () => {
  const working = { ...files, remoteWorking: true };
  const input = { ...mcp, hasPendingUserInput: true };
  const index = indexThreads([root, working, input]);
  const open = vi.fn();
  await using screen = await render(
    <ActivityList threads={index.byKey} active={null} onOpen={open} />,
  );
  await expect.element(screen.getByText("Shared skills")).not.toBeInTheDocument();
  await screen.getByText("MCP").click();
  expect(open).toHaveBeenCalledWith(ref(input));
  await expect.element(screen.getByText("Files")).toBeVisible();
});
