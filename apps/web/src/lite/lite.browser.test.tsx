import { matchSharedChecks, sharedCheckKey, presentChecks } from "./sharedChecks";
import { Tag, CheckBadges, applyBadgeFrame } from "./SidebarBadges";
import "~/index.css";
import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import {
  RunId,
  EnvironmentId,
  ThreadId,
  type OrchestrationV2ProjectedTurnItem,
} from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { makeThreadFixture, makeStreamingTimelineFixture } from "../test-fixtures";
import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { ProviderInstanceId, ProviderDriverKind } from "@t3tools/contracts";
import { deriveProviderInstanceEntries } from "../providerInstances";
import { ProviderLimitStrip } from "./ProviderLimits";
import { FocusBar } from "./FocusBar";
import { ComposerContextUsage } from "./ComposerContextUsage";
import { ReviewControl } from "./ReviewControl";
import {
  SessionRows,
  BranchToggle,
  ActivityList,
  ActivityInbox,
  groupActivity,
  useSessionTree,
  rememberLaunches,
} from "./SessionTree";
import { readBotPreferences } from "./botPreferences";
import { botMentions, reviewBots } from "./bots";
import { isImportant } from "./important";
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
    await expect.element(screen.getByText("Files")).not.toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Expand Shared skills" });
    toggle.element().focus();
    await userEvent.keyboard("{Enter}");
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
  const separateIndex = indexThreads([root, separate, fork], links);
  expect(separateIndex.listed).toEqual([root, separate, fork]);
  expect(separateIndex.relatedForGrouping(key(root))).toEqual([separate, fork]);
  expect(index.relatedForGrouping(key(root))).toEqual([files, fork]);
});

const instanceId = ProviderInstanceId.make("codex");
const reviewProps = {
  environmentId: EnvironmentId.make("bot-test"),
  settings: DEFAULT_UNIFIED_SETTINGS,
  entries: deriveProviderInstanceEntries([
    {
      instanceId,
      driver: ProviderDriverKind.make("codex"),
      enabled: true,
      installed: true,
      version: null,
      status: "ready",
      auth: { status: "authenticated" },
      checkedAt: "2026-01-01T00:00:00.000Z",
      models: ["original", "target"].map((slug) => ({
        slug,
        name: slug + " model",
        isCustom: false,
        capabilities: {},
      })),
      slashCommands: [],
      skills: [],
    },
  ]),
  workspaceCwd: null,
  lockedProvider: null,
  getModelDisabledReason: () => null,
};

it("shows weekly remaining limits, falls back to the available window and skips missing data", async () => {
  const now = Date.parse("2026-12-21T10:00:00Z");
  const provider = reviewProps.entries[0]!.snapshot;
  const session = {
    id: "session",
    kind: "session",
    label: "Session",
    usedPercent: 40,
    resetsAt: "2026-12-21T11:12:00Z",
  } as const;
  const weekly = {
    id: "weekly",
    kind: "weekly",
    label: "Weekly",
    usedPercent: 25,
    resetsAt: "2026-12-24T15:34:00Z",
  } as const;
  const limits = { checkedAt: new Date(now).toISOString(), windows: [session, weekly] };
  const onOpen = vi.fn();
  const providers = [
    { ...provider, usageLimits: limits },
    {
      ...provider,
      driver: ProviderDriverKind.make("opencode"),
      instanceId: ProviderInstanceId.make("opencode"),
      usageLimits: { ...limits, windows: [{ ...session, usedPercent: 100 }] },
    },
    {
      ...provider,
      driver: ProviderDriverKind.make("antigravity"),
      instanceId: ProviderInstanceId.make("antigravity"),
    },
  ];
  const view = (available: boolean) => {
    const local = {
      entry: { target: { label: "Local" } },
      serverConfig: { providers: available ? providers : [provider] },
    };
    return (
      <ProviderLimitStrip
        presentations={new Map([[reviewProps.environmentId, local]])}
        now={now}
        onOpen={onOpen}
      />
    );
  };
  await using screen = await render(view(true));
  expect(screen.getByRole("button").all()).toHaveLength(2);
  const codex = screen.getByRole("button", { name: /Codex.*Weekly.*75%/ });
  await expect.element(codex).toHaveTextContent("75%");
  await expect
    .element(screen.getByRole("button", { name: /OpenCode.*Session/ }))
    .toHaveTextContent("0%");
  await userEvent.hover(codex);
  await expect.element(page.getByText("Resets", { exact: true })).toBeVisible();
  await expect.element(page.getByText("60%", { exact: true })).toBeVisible();
  await expect.element(page.getByText("Weekly", { exact: true })).toBeVisible();
  expect(document.querySelector('[data-slot="tooltip-popup"]')?.textContent).toMatch(
    /Session.*60%.*\d+:\d+.*Weekly.*75%.*\d+:\d+/,
  );
  await codex.click();
  expect(onOpen).toHaveBeenCalledOnce();
  await screen.rerender(view(false));
  expect(screen.container.childElementCount).toBe(0);
});

it("keeps each bot's model and avatar local and restores follow chat", async () => {
  await page.viewport(1040, 780);
  const open = vi.fn(async (_message: unknown) => true);
  using cleanup = new DisposableStack();
  cleanup.defer(() => localStorage.removeItem("t3.lite.bots.v2:bot-test"));
  const legacyKey = "t3.lite.bots.v1:bot-test";
  const previous = JSON.stringify({ TestReview: { selection: { instanceId, model: "original" } } });
  localStorage.setItem(legacyKey, previous);
  cleanup.defer(() => localStorage.removeItem(legacyKey));
  const view = (environmentId = reviewProps.environmentId) => (
    <div style={{ width: 248 }}>
      <ReviewControl {...reviewProps} environmentId={environmentId} open={open} />
    </div>
  );
  await using screen = await render(view());
  const configure = async () => {
    await page.getByRole("button", { name: "Choose project action" }).click();
    await page.getByRole("menuitem", { name: "Configure bots" }).click();
    await expect.element(page.getByRole("dialog")).toBeVisible();
  };
  await configure();
  const avatar = page.getByRole("button", { name: "Change QuickReview avatar" });
  const original = avatar.element().querySelector("img")!.src;
  await avatar.click();
  await expect
    .element(page.getByRole("button", { name: "Fox" }))
    .toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Otter" }).click();
  await expect.poll(() => avatar.element().querySelector("img")!.src).not.toBe(original);
  const quick = page.getByRole("button", { name: "QuickReview model" });
  await quick.click();
  await page.getByRole("option", { name: /target model/i }).click();
  await expect.element(quick).toHaveTextContent("target model");
  await expect
    .element(page.getByRole("button", { name: "CrossReview model" }))
    .toHaveTextContent("Follow chat");
  const canvas = document.createElement("canvas");
  const blob = await new Promise<Blob>((resolve) => canvas.toBlob((data) => resolve(data!)));
  const file = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  await userEvent.upload(file, new File([blob], "avatar.png", { type: "image/png" }));
  const resetAvatar = page.getByRole("button", { name: "Reset QuickReview avatar" });
  await expect.element(resetAvatar).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  const run = page.getByRole("button", { name: "Run QuickReview" });
  await run.click();
  expect(open).toHaveBeenLastCalledWith(
    expect.objectContaining({ modelSelection: { instanceId, model: "target" } }),
  );
  expect(run.element().querySelector("img")?.src).toMatch(/^data:image\/png/);
  await screen.rerender(view(EnvironmentId.make("other")));
  await run.click();
  expect(open.mock.lastCall?.[0]).not.toHaveProperty("modelSelection");
  await screen.rerender(view());
  await configure();
  await resetAvatar.click();
  await page.getByRole("button", { name: "Reset QuickReview to follow chat" }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await run.click();
  expect(open.mock.lastCall?.[0]).not.toHaveProperty("modelSelection");
  expect(run.element().querySelector("img")?.src).toBe(original);
  expect(readBotPreferences(reviewProps.environmentId).TestReview?.selection?.model).toBe(
    "original",
  );
  expect(localStorage.getItem(legacyKey)).toBe(previous);
});

it("selecting a review preset waits for the primary action and sends the same prompt as @", async () => {
  const open = vi.fn(async () => true);
  await using screen = await render(
    <div style={{ width: 248 }}>
      <ReviewControl {...reviewProps} open={open} />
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

it("collects settled children in a closed list and keeps their open descendants in place", async () => {
  const settledOverride = "settled" as const;
  const child = (id: string, parent: typeof root, overrides = {}) =>
    makeThreadFixture({
      id: ThreadId.make(id),
      lineage: {
        rootThreadId: root.id,
        parentThreadId: parent.id,
        relationshipToParent: "fork",
        sideChat: true,
      },
      title: id,
      ...overrides,
    });
  const open = child("open-chat", root);
  const at = "2026-06-20T00:00:00.000Z";
  const settled = child("settled-chat", root, {
    settledOverride,
    lastVisitedAt: "2026-06-19T00:00:00.000Z",
    latestRun: {
      runId: RunId.make("unread"),
      status: "completed",
      requestedAt: at,
      startedAt: at,
      completedAt: at,
      assistantMessageId: null,
    },
  });
  const nested = child("nested-chat", settled);
  const shortcut = { ...files, settledOverride, group: { id: "other", name: "Other" } };
  const links = [{ parent: key(root), child: key(shortcut) }];
  const index = indexThreads([root, open, settled, nested, shortcut], links);
  expect(index.branches.get(key(root))?.map((row) => [row.key, row.depth])).toEqual([
    [key(open), 1],
    [key(nested), 1],
    [key(settled), 1],
    [key(shortcut), 1],
  ]);
  const rows = index.branches.get(key(root))!;
  const onOpen = vi.fn();
  const view = (rows: Parameters<typeof SessionRows>[0]["rows"]) => (
    <>
      <BranchToggle thread={root} rows={rows} open toggle={vi.fn()} />
      <SessionRows rows={rows} active={null} onOpen={onOpen} />
    </>
  );
  await using screen = await render(view(rows));
  const count = screen.getByRole("button", { name: "Collapse Shared skills" });
  await expect.element(count).toHaveTextContent("2");
  await expect.element(screen.getByText("settled-chat")).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Settled", exact: true }).click();
  await screen.getByText("settled-chat").click();
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(ref(settled));
  const unread = screen.getByRole("img", { name: "Done", exact: true });
  await expect.element(unread).not.toBeInTheDocument();
  await screen.rerender(view(rows.filter((row) => row.settled)));
  await expect.element(count).toHaveTextContent("");
  await expect.element(count).toHaveAttribute("aria-description", "Settled");
  await screen.rerender(
    view(indexThreads([root, { ...settled, settledOverride: null }]).branches.get(key(root))!),
  );
  await expect.element(unread).toBeVisible();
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

it("summarizes nested work and does not turn idle threads into completions", async () => {
  const when = "2026-06-20T00:00:00.000Z";
  const done = makeThreadFixture({
    latestRun: {
      runId: RunId.make("done"),
      status: "completed",
      requestedAt: when,
      startedAt: when,
      completedAt: when,
      assistantMessageId: null,
    },
  });
  const rows = [
    { ...files, hasPendingUserInput: true },
    { ...mcp, remoteWorking: true },
    done,
    root,
  ].map((thread, i) => ({ key: String(i), thread, depth: i + 1 }));
  await using screen = await render(
    <BranchToggle thread={root} rows={rows} open={false} toggle={vi.fn()} />,
  );
  const count = screen.getByRole("button", { name: "Expand Shared skills" });
  await expect.element(count).toHaveTextContent("4");
  await expect
    .element(count)
    .toHaveAttribute(
      "aria-description",
      "Related threads 4 · Needs attention 1 · Running 1 · Done 1",
    );
});

it("continues outer guides through nested rows and ends the inner guide before the next sibling", async () => {
  const rows = [1, 2, 2, 1].map((depth, index) => ({
    key: String(index),
    thread: makeThreadFixture({ title: "Thread " + index }),
    depth,
  }));
  await using screen = await render(<SessionRows rows={rows} active="1" onOpen={vi.fn()} />);
  const guides = Array.from(screen.container.querySelectorAll("[data-lite-child]"), (row) =>
    Array.from(row.querySelectorAll("[data-lite-guide]"), (guide) => guide.getBoundingClientRect()),
  );
  expect(guides.map((group) => group.length)).toEqual([1, 2, 2, 1]);
  for (const [i, group] of guides.entries()) {
    if (i > 0) expect(group[0]!.top).toBe(guides[i - 1]![0]!.bottom);
  }
  expect(guides[1]![1]!.left).toBeGreaterThan(guides[1]![0]!.left);
  expect(guides[1]![1]!.bottom).toBe(guides[2]![1]!.top);
  expect(guides[2]![1]!.bottom).toBeLessThan(guides[3]![0]!.top);
});

it("shows each child's model and effort from its own environment without intercepting a click", async () => {
  const local = makeThreadFixture({
    title: "Review",
    modelSelection: {
      instanceId,
      model: "target",
      options: [{ id: "reasoningEffort", value: "high" }],
    },
  });
  const remote = makeThreadFixture({
    environmentId: EnvironmentId.make("remote"),
    title: "Review",
    modelSelection: { instanceId, model: "other" },
    createdAt: "2026-12-11T03:22:00Z",
  });
  const rows = [local, remote].map((thread) => ({ key: key(thread), thread, depth: 1 }));
  const entry = reviewProps.entries[0]!;
  const providers = new Map([
    [local.environmentId, new Map([[instanceId, { ...entry, displayName: "Local" }]])],
    [remote.environmentId, new Map([[instanceId, { ...entry, displayName: "Remote" }]])],
  ]);
  const open = vi.fn();
  await using screen = await render(
    <SessionRows rows={rows} active={null} onOpen={open} providers={providers} />,
  );
  const localIcon = screen.getByRole("img", { name: "Local · target model · high" });
  const remoteIcon = screen.getByRole("img", { name: "Remote · other" });
  await expect.element(remoteIcon).toBeVisible();
  expect(screen.container.querySelectorAll("time")).toHaveLength(2);
  await userEvent.hover(screen.getByText("Review", { exact: true }).first());
  await expect.element(page.getByText(/^Review · /)).toBeVisible();
  await userEvent.hover(localIcon);
  await expect.element(page.getByText("Local · target model · high")).toBeVisible();
  await remoteIcon.click();
  expect(open).toHaveBeenCalledExactlyOnceWith(ref(remote));
  await screen.rerender(<SessionRows rows={rows} active={null} onOpen={open} />);
  await expect.element(remoteIcon).not.toBeInTheDocument();
});

it("distinguishes duplicate reviews and separates provider tasks without blocking navigation", async () => {
  const chat = { ...files, title: "Review" };
  const copy = { ...mcp, title: "Review", createdAt: "2026-12-11T03:22:00Z" };
  const task = {
    ...root,
    source: {
      ...root.source,
      creationSource: "provider" as const,
      lineage: { ...root.source.lineage, relationshipToParent: "subagent" as const },
    },
  };
  const open = vi.fn();
  const rows = [task, chat, copy].map((thread) => ({ key: key(thread), thread, depth: 1 }));
  await using screen = await render(<SessionRows rows={rows} active={null} onOpen={open} />);
  const times = screen.container.querySelectorAll("time");
  expect(times).toHaveLength(2);
  expect(times[0]?.textContent).not.toEqual(times[1]?.textContent);
  expect(screen.getByText("Conversations").element().getBoundingClientRect().top).toBeLessThan(
    screen.getByText("Read-only tasks").element().getBoundingClientRect().top,
  );
  await screen.getByText("Shared skills").click();
  expect(open).toHaveBeenCalledWith(ref(root));
});

it("hides empty filters but keeps the selected one available to exit", async () => {
  const empty = { attention: 0, waiting: 0, unread: 0, running: 0 };
  const select = vi.fn();
  await using screen = await render(<FocusBar counts={empty} selected={null} onSelect={select} />);
  expect(screen.container.querySelector("[data-lite-focus-bar]")).toBeNull();
  await screen.rerender(
    <FocusBar counts={{ ...empty, attention: 1 }} selected="unread" onSelect={select} />,
  );
  await expect.element(screen.getByRole("button", { name: "Needs attention 1" })).toBeVisible();
  await expect.element(screen.getByRole("button", { name: "Running 0" })).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Unread results 0" }).click();
  expect(select).toHaveBeenCalledWith(null);
});

it("renders labels and only shows checks for the right open repository and PR", async () => {
  const checks = {
    "space/files#42": { ci: "passing", review: "@team" },
    "space/tools#42": { ci: "failing" },
  };
  const pr = { repository: "Space/Files", number: 42, snapshot: { state: "open" } };
  await using screen = await render(
    <>
      <Tag labels={[{ name: "调研", hue: 2 }]} />
      <CheckBadges checks={checks} prs={[pr]} />
    </>,
  );
  await expect.element(screen.getByText("调研")).toBeVisible();
  await expect.element(screen.getByText("CI ✓")).not.toBeInTheDocument();
  await expect.element(screen.getByText("@team")).toBeVisible();
  await screen.rerender(
    <CheckBadges checks={checks} prs={[pr, { ...pr, repository: "space/tools" }]} />,
  );
  await expect.element(screen.getByText("CI ×")).toBeVisible();
  await expect.element(screen.getByText("@team")).not.toBeInTheDocument();
  await screen.rerender(
    <CheckBadges checks={checks} prs={[{ ...pr, snapshot: { state: "merged" } }]} />,
  );
  await expect.element(screen.getByRole("img")).not.toBeInTheDocument();
});

it("keeps a reviewer on one line in the sidebar and preserves the full review detail", async () => {
  const review = "待 @review-team review";
  const checks = { "org/repo#42": { ci: "passing", review } };
  const prs = [{ repository: "org/repo", number: 42, snapshot: { state: "open" } }];
  await using screen = await render(
    <div data-slot="sidebar-inner">
      <style>{`[data-thread-item] span:not(:has(*)):not([aria-hidden="true"]) {white-space:normal !important; display:-webkit-box !important; -webkit-line-clamp:2; -webkit-box-orient:vertical;}`}</style>
      <div data-thread-item="" style={{ width: 100 }}>
        <CheckBadges checks={checks} prs={prs} />
      </div>
    </div>,
  );
  const badge = screen.getByRole("img", { name: /待 @review-team review/ });
  await expect.element(badge).toHaveTextContent("@review-team");
  const handle = screen.getByText("@review-team").element();
  expect(getComputedStyle(handle).whiteSpace).toBe("nowrap");
  expect(handle.scrollWidth).toBeGreaterThan(handle.clientWidth);
  await userEvent.hover(badge);
  await expect.element(page.getByText(/CI · Done · 待 @review-team review/)).toBeVisible();
  await userEvent.unhover(badge);
  await screen.rerender(<CheckBadges inline checks={checks} prs={prs} />);
  await expect.element(screen.getByText(review)).toBeVisible();
});

it("prioritizes unresolved reviews, separates approval from CI and respects drafts", async () => {
  const renderCheck = (state: {
    ci: string;
    draft?: boolean;
    unresolved?: number;
    approvalPending?: boolean;
    changesRequested?: boolean;
    moreThreads?: boolean;
  }) => (
    <CheckBadges
      checks={{ "org/repo#1": state }}
      prs={[{ repository: "org/repo", number: 1, snapshot: { state: "open" } }]}
    />
  );
  const passed = { ci: "passing", approvalPending: true };
  await using screen = await render(renderCheck({ ...passed, unresolved: 2 }));
  await expect
    .element(screen.getByRole("img", { name: /Unresolved discussions · 2.*Awaiting review/ }))
    .toBeVisible();
  await screen.rerender(renderCheck({ ...passed, unresolved: 3, moreThreads: true, draft: true }));
  await expect.element(screen.getByText("3+")).toBeVisible();
  await screen.rerender(renderCheck({ ...passed, draft: true }));
  await expect.element(screen.getByText("Draft")).toBeVisible();
  await screen.rerender(renderCheck({ ...passed, changesRequested: true }));
  await expect.element(screen.getByText("Changes requested")).toBeVisible();
  await screen.rerender(renderCheck(passed));
  await expect.element(screen.getByText("Awaiting review")).toBeVisible();
  await screen.rerender(renderCheck({ ci: "passing" }));
  await expect.element(screen.getByText("CI ✓")).toBeVisible();
});

it("opens a cross-group shortcut without changing the canonical row or following a cycle", async () => {
  const cross = { ...files, group: { id: "other", name: "Backend" } };
  const tree = indexThreads(
    [root, cross, mcp],
    [
      { parent: key(root), child: key(cross) },
      { parent: key(cross), child: key(root) },
    ],
  );
  expect(tree.listed).toEqual([root, cross, mcp]);
  expect(tree.roots.has(key(cross))).toBe(false);
  const rows = tree.branches.get(key(root))!;
  expect(rows.map((r) => [r.key, r.shortcut])).toEqual([[key(cross), true]]);
  const open = vi.fn();
  await using screen = await render(<SessionRows rows={rows} active={key(cross)} onOpen={open} />);
  const group = screen.getByText("Backend");
  expect(group.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    screen.getByText("Files").element().getBoundingClientRect().bottom,
  );
  await group.click();
  expect(open).toHaveBeenCalledWith(ref(cross));
  await expect.element(screen.getByRole("button")).not.toHaveAttribute("aria-current");
});

it("applies changed and removed rows and replaces old data on reconnect", () => {
  const a = { labels: [], checks: {} };
  const { next: initial } = applyBadgeFrame({}, JSON.stringify({ badges: { a, b: a, c: a } }));
  const { next, keys } = applyBadgeFrame(
    initial,
    JSON.stringify({ changed: { b: { ...a, parent: "a" } }, removed: ["c"] }),
  );
  expect(keys).toEqual(new Set(["b", "c"]));
  expect(next.a).toBe(initial.a);
  expect(next.b?.parent).toBe("a");
  expect(next.c).toBeUndefined();
  expect(applyBadgeFrame(next, JSON.stringify({ badges: { c: a } })).next).toEqual({ c: a });
});

it("places each thread in one inbox section, promotes review work and skips deferred PRs", async () => {
  const when = "2026-06-20T00:00:00.000Z";
  const makePr = (n: number) => ({
    host: "github.com",
    repository: "Org/Repo",
    number: n,
    url: "https://github.com/Org/Repo/pull/" + n,
    source: "manual" as const,
    linkedAt: when,
    stack: null,
    snapshot: {
      state: "open" as const,
      title: "Update",
      headBranch: "feature",
      baseBranch: "main",
      isDraft: false,
      updatedAt: when,
      syncedAt: when,
    },
  });
  const review = { ...files, remoteWorking: true, pullRequests: [makePr(1)] };
  const deferred = { ...mcp, pullRequests: [makePr(2)] };
  const input = { ...root, hasPendingUserInput: true };
  const working = makeThreadFixture({
    id: ThreadId.make("working"),
    title: "Working title",
    remoteWorking: true,
  });
  const unread = makeThreadFixture({
    id: ThreadId.make("result"),
    title: "Finished title",
    lastVisitedAt: "2026-06-19T00:00:00.000Z",
    latestRun: {
      runId: RunId.make("finished"),
      status: "completed",
      requestedAt: when,
      startedAt: when,
      completedAt: when,
      assistantMessageId: null,
    },
  });
  const approval = makeThreadFixture({
    id: ThreadId.make("waiting"),
    title: "Awaiting a reviewer",
    pullRequests: [makePr(3)],
  });
  const ci = makeThreadFixture({
    id: ThreadId.make("build"),
    title: "Building",
    pullRequests: [makePr(4)],
  });
  const threads = indexThreads([input, review, deferred, working, unread, approval, ci]).byKey;
  const badges = {
    [key(approval)]: {
      labels: [],
      checks: { "org/repo#3": { ci: "passing", approvalPending: true } },
    },
    [key(ci)]: {
      labels: [],
      checks: {
        "org/repo#4": {
          ci: "pending",
          shared: {
            head: "commit",
            observedAt: 123,
            statuses: {
              build: "success" as const,
              test: "pending" as const,
              "app-center/human-approval": "pending" as const,
            },
          },
        },
      },
    },
    [key(review)]: { labels: [], checks: { "org/repo#1": { unresolved: 2 } } },
    [key(deferred)]: { labels: [], checks: { "org/repo#2": { ci: "failing" } } },
  };
  const open = vi.fn();
  await using screen = await render(
    <ActivityInbox
      threads={threads}
      snoozed={new Set([key(deferred)])}
      badges={badges}
      active={key(input)}
      onOpen={open}
    />,
  );
  await expect
    .element(screen.getByRole("region", { name: "Needs attention" }).getByText("Files"))
    .toBeVisible();
  await expect
    .element(screen.getByRole("region", { name: "Running" }).getByText("Working title"))
    .toBeVisible();
  await expect
    .element(screen.getByRole("region", { name: "Unread results" }).getByText("Finished title"))
    .toBeVisible();
  await expect
    .element(screen.getByRole("region", { name: "Running" }).getByText("Files"))
    .not.toBeInTheDocument();
  await expect.element(screen.getByText("MCP")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Unresolved · 2")).toBeVisible();
  const waiting = screen.getByRole("region", { name: "Waiting on others" });
  await expect.element(waiting.getByText("Awaiting review")).toBeVisible();
  await expect.element(waiting.getByText("CI 1/2")).toBeVisible();
  const groups = groupActivity({ threads, settled: new Set([key(deferred)]) }, badges, {});
  expect([
    groups.attention.length,
    groups.running.length,
    groups.unread.length,
    groups.waiting.length,
  ]).toEqual([2, 1, 1, 2]);
  await screen.getByRole("button", { name: /Next/ }).click();
  expect(open).toHaveBeenCalledWith(ref(review));
  await userEvent.keyboard("n");
  expect(open).toHaveBeenCalledTimes(2);
});

it("shows the token ratio at 80% and keeps the exact count accessible in a narrow footer", async () => {
  await using screen = await render(
    <div data-chat-composer-footer="" style={{ width: 680 }}>
      <ComposerContextUsage
        usage={{
          usedTokens: 480_000,
          maxTokens: 600_000,
          usedPercentage: 80,
          autoCompactThreshold: null,
        }}
      />
    </div>,
  );
  const trigger = screen.getByRole("button", { name: /480,000 of 600,000 tokens/ });
  await expect.element(screen.getByText("80%")).toBeVisible();
  await expect.element(screen.getByText("480k / 600k")).toBeVisible();
  trigger.element().closest<HTMLElement>("[data-chat-composer-footer]")!.style.width = "320px";
  await expect.element(screen.getByText("480k / 600k")).not.toBeVisible();
  await expect.element(screen.getByText("80%")).not.toBeVisible();
  await trigger.click();
  await expect.element(screen.getByText("480,000 of 600,000 tokens")).toBeVisible();
});

it("shares saved bots with @, keeps edits local, and restores preset prompts", async () => {
  await page.viewport(1040, 780);
  using cleanup = new DisposableStack();
  cleanup.defer(() => localStorage.removeItem("t3.lite.bots.v2:bot-test"));
  const open = vi.fn(async (_message: unknown) => true);
  await using screen = await render(<ReviewControl {...reviewProps} open={open} />);
  const action = screen.getByRole("button", { name: "Choose project action" });
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const configure = async () => {
    await action.click();
    await page.getByRole("menuitem", { name: "Configure bots" }).click();
  };
  const mention = (name: string) =>
    botMentions(name, readBotPreferences(reviewProps.environmentId))[0];
  await configure();
  await button("New bot").click();
  const name = page.getByRole("textbox", { name: "Name" });
  const prompt = page.getByRole("textbox", { name: "Prompt" });
  await name.fill("quickREVIEW");
  await prompt.fill("Check event boundaries");
  await expect.element(button("Save")).toBeDisabled();
  await name.fill("EventCheck");
  await button("Change EventCheck avatar").click();
  await button("Dog").click();
  await button("EventCheck model").click();
  await page.getByRole("option", { name: /target model/i }).click();
  await button("Save").click();
  await expect.element(button("Edit EventCheck")).toBeVisible();
  expect(mention("event")).toMatchObject({
    label: "@EventCheck",
    avatar: "Dog",
    prompt: "Check event boundaries",
    selection: { model: "target" },
  });
  await button("Close").click();
  await action.click();
  await page.getByRole("menuitem", { name: /EventCheck/ }).click();
  await button("Run EventCheck").click();
  expect(open).toHaveBeenCalledWith(
    expect.objectContaining({
      text: "Check event boundaries",
      modelSelection: { instanceId, model: "target" },
    }),
  );
  await configure();
  await button("Edit EventCheck").click();
  await name.fill("TraceCheck");
  await prompt.fill("Verify traces");
  await button("Save").click();
  expect(mention("event")).toBeUndefined();
  expect(botMentions("trace", readBotPreferences(EnvironmentId.make("other")))).toEqual([]);
  expect(mention("trace")?.prompt).toBe("Verify traces");
  await button("Edit TraceCheck").click();
  await button("Delete").click();
  await button("Confirm deletion").click();
  expect(mention("trace")).toBeUndefined();
  await button("Edit QuickReview").click();
  await prompt.fill("Draft");
  await button("Cancel").click();
  expect(mention("quick")?.prompt).toBe(reviewBots[0].prompt);
  await button("Edit QuickReview").click();
  await prompt.fill("Review tests only");
  await button("Save").click();
  expect(mention("quick")?.prompt).toBe("Review tests only");
  await button("Edit QuickReview").click();
  await button("Reset to default").click();
  await button("Save").click();
  expect(mention("quick")?.prompt).toBe(reviewBots[0].prompt);
  await button("Close").click();
  await expect.element(button("Run QuickReview")).toBeVisible();
  expect(open).toHaveBeenCalledTimes(1);
});

it("shares only matching GitHub checks and retains native metadata and approval semantics", () => {
  const check = {
    name: "build",
    status: "pending" as const,
    url: "https://github.com/org/repo/actions/runs/1",
    description: null,
    required: true,
  };
  const gate = { ...check, name: "app-center/human-approval", url: null };
  const detail = {
    state: "open" as const,
    url: "https://github.com/Org/Repo/pull/42",
    headSha: "current",
    checks: [check, gate],
    observedAt: 10,
  };
  const key = sharedCheckKey("dev", detail);
  expect(key).toBe("dev:org/repo#42");
  expect(sharedCheckKey("other", detail)).not.toBe(key);
  expect(
    sharedCheckKey("dev", { ...detail, url: "https://other.example/org/repo/pull/42" }),
  ).toBeNull();
  const shared = {
    head: "current",
    observedAt: 11,
    statuses: { "app-center/human-approval": "pending", build: "success" },
  };
  const { next } = applyBadgeFrame(
    {},
    JSON.stringify({ badges: { "dev:t": { labels: [], checks: { "org/repo#42": { shared } } } } }),
  );
  const status = next["dev:t"]!.checks["org/repo#42"];
  const result = matchSharedChecks(detail, status);
  expect(result?.checks).toEqual([{ ...check, status: "success" }, gate]);
  expect(presentChecks(result!.checks)[1]?.status).toBe("action-required");
  expect(result!.checks[1]?.status).toBe("pending");
  expect(matchSharedChecks(detail, undefined)).toBeNull();
  expect(matchSharedChecks(detail, { ...status, checksIncomplete: true })).toBeNull();
  for (const patch of [
    { headSha: "new" },
    { observedAt: 12 },
    { state: "closed" as const },
    { workflowApprovalsRequired: 1 },
    { checks: [check, check] },
    { checks: [check] },
    { checks: [check, { ...gate, placeholder: true }] },
  ]) {
    expect(matchSharedChecks({ ...detail, ...patch }, status)).toBeNull();
  }
});

it("keeps manual follow-ups actionable and counts canonical threads only once", () => {
  const flagged = { labels: [{ name: "待跟进", hue: 1 }], checks: {} };
  const parent = { ...root, hasActionableProposedPlan: true };
  const child = { ...files, group: { name: "Files", id: "f" } };
  const tree = indexThreads([parent, child, mcp], [{ parent: key(parent), child: key(child) }]);
  const groups = groupActivity(
    { threads: tree.byKey },
    { [key(child)]: flagged, [key(mcp)]: { labels: [{ name: "调研", hue: 2 }], checks: {} } },
    {},
  );
  expect(groups.attention.map((entry) => entry.reason)).toEqual(["plan", "follow"]);
});

it("lists important threads first in Attention and drops the mark once settled", async () => {
  const important = (thread: typeof root) => ({
    ...thread,
    source: { ...thread.source, tags: ["重点"] },
  });
  const waiting = makeThreadFixture({
    id: ThreadId.make("waiting"),
    title: "Waiting for approval",
    hasPendingApprovals: true,
  });
  const plan = important({ ...files, hasActionableProposedPlan: true });
  await using screen = await render(
    <ActivityInbox
      threads={indexThreads([waiting, plan]).byKey}
      badges={{}}
      active={null}
      onOpen={vi.fn()}
    />,
  );
  const attention = screen.getByRole("region", { name: "Needs attention" });
  await expect.element(attention.getByText("Files")).toBeVisible();
  const rows = [...attention.element().querySelectorAll(".line-clamp-2")];
  expect(rows.map((row) => row.textContent)).toEqual(["Files", "Waiting for approval"]);
  expect(isImportant(plan)).toBe(true);
  expect(isImportant({ ...plan, settledOverride: "settled" })).toBe(false);
});

it("keeps prior requests on Today and lists only today's seen completions once", async () => {
  const today = new Date(2026, 11, 20, 12);
  const finished = (id: string, hour: number) => {
    const at = new Date(2026, 11, 20, hour).toISOString();
    return makeThreadFixture({
      id: ThreadId.make(id),
      title: id,
      lastVisitedAt: at,
      latestRun: {
        runId: RunId.make(id),
        status: "completed",
        requestedAt: at,
        startedAt: at,
        completedAt: at,
        assistantMessageId: null,
      },
    });
  };
  const seen = finished("Seen today", 0);
  const prior = finished("Prior result", -1);
  const pending = { ...finished("Older question", -1), hasPendingUserInput: true };
  const unread = { ...finished("New result", 10), lastVisitedAt: prior.lastVisitedAt ?? null };
  const settled = { ...finished("Settled today", 9), settledOverride: "settled" as const };
  const threads = indexThreads([seen, prior, pending, unread, settled]).byKey;
  const open = vi.fn();
  await using screen = await render(
    <ActivityInbox today={today} threads={threads} badges={{}} active={null} onOpen={open} />,
  );
  await expect
    .element(screen.getByRole("region", { name: "Needs attention" }).getByText("Older question"))
    .toBeVisible();
  await expect.element(screen.getByText("Prior result")).not.toBeInTheDocument();
  await expect.element(screen.getByText("Settled today")).not.toBeInTheDocument();
  await expect.element(screen.getByText("New result")).toBeVisible();
  await screen.getByRole("region", { name: "Completed today" }).getByText("Seen today").click();
  expect(open).toHaveBeenCalledWith(ref(seen));
  expect(groupActivity({ threads }, {}, {}).completed).toEqual([]);
});
