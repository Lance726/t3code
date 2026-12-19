import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { LocalTasks } from "./LocalTasks";

it("uses the scheduler's settings and disables manual runs while a task is working", async () => {
  const send = vi.fn();
  const close = vi.fn();
  const socket = { readyState: WebSocket.OPEN, send, close } as unknown as WebSocket;
  const open = vi.fn(async () => socket);
  await using screen = await render(
    <div className="mx-auto max-w-3xl p-5">
      <LocalTasks open={open} />
    </div>,
  );
  await vi.waitFor(() => expect(socket.onmessage).toBeTypeOf("function"));
  const update = (status: string) =>
    socket.onmessage?.(
      new MessageEvent("message", {
        data: JSON.stringify({
          settings: {
            organizer: { enabled: true, minutes: 5 },
            ci: { enabled: true, minutes: 2 },
            model: "deepseek-v4.1-flash",
          },
          intervals: [1, 2, 5, 10, 15, 30, 60],
          models: ["deepseek-v4.1-flash", "glm-5.3-flash"],
          error: false,
          organizer: { status, last: 1_800_000_000_000, next: 1_800_000_300_000 },
          ci: { status: "idle", last: 1_800_000_050_000, next: 1_800_000_170_000 },
        }),
      }),
    );
  update("idle");
  const toggle = screen.getByRole("switch", { name: "Organize threads" });
  await expect.element(toggle).toBeChecked();
  await userEvent.click(screen.getByRole("combobox", { name: "Sync pull request checks" }));
  await expect.element(screen.getByRole("option", { name: "10 min", exact: true })).toBeVisible();
  await userEvent.click(screen.getByRole("option", { name: "10 min", exact: true }));
  expect(send).toHaveBeenCalledWith(JSON.stringify({ job: "ci", action: "interval", minutes: 10 }));
  await userEvent.click(screen.getByRole("combobox", { name: "Sync pull request checks" }));
  await userEvent.click(screen.getByRole("option", { name: "Automatic" }));
  expect(send).toHaveBeenCalledWith(JSON.stringify({ job: "ci", action: "automatic" }));
  await userEvent.click(toggle);
  expect(send).toHaveBeenCalledWith(
    JSON.stringify({ job: "organizer", action: "enable", enabled: false }),
  );
  update("running");
  await expect.element(screen.getByRole("button", { name: "Run now" }).last()).toBeDisabled();
  socket.onclose?.(new CloseEvent("close"));
  await expect.element(screen.getByRole("button", { name: "Retry" })).toBeVisible();
});
