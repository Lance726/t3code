import * as Schema from "effect/Schema";
const readEndpoint = Schema.decodeUnknownSync(
  Schema.Struct({ port: Schema.Int, key: Schema.String }),
);
export async function connect() {
  const response = await fetch("/lite-tasks.json", { cache: "no-store" });
  const { port, key } = readEndpoint(await response.json());
  return new WebSocket(`ws://127.0.0.1:${port}`, key);
}
