import * as Schema from "effect/Schema";
const readEndpoint = Schema.decodeUnknownSync(
  Schema.Struct({
    port: Schema.Int,
    key: Schema.String,
    incremental: Schema.optionalKey(Schema.Boolean),
  }),
);
export async function connect(feed: "sidebar" | "settings" = "settings") {
  const response = await fetch("/lite-tasks.json", { cache: "no-store" });
  const { port, key, incremental } = readEndpoint(await response.json());
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, key);
  if (incremental)
    socket.addEventListener("open", () => socket.send(JSON.stringify({ subscribe: feed })), {
      once: true,
    });
  return socket;
}
