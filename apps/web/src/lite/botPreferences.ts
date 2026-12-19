import { ModelSelection, type EnvironmentId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { readLocalStorageValue, useLocalStorage } from "../hooks/useLocalStorage";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../providerInstances";
import type { ModelEsque } from "../components/chat/providerIconUtils";

const BotPreferences = Schema.Record(
  Schema.String,
  Schema.Struct({
    avatar: Schema.optionalKey(Schema.NullOr(Schema.String)),
    selection: Schema.optionalKey(Schema.NullOr(ModelSelection)),
  }),
);
export type BotPreferences = typeof BotPreferences.Type;
const empty: BotPreferences = {};

const botKey = (environmentId: EnvironmentId) => `t3.lite.bots.v1:${environmentId}`;

export function readBotPreferences(environmentId: EnvironmentId) {
  return readLocalStorageValue(botKey(environmentId), empty, BotPreferences);
}

export function useBotPreferences(environmentId: EnvironmentId) {
  return useLocalStorage(botKey(environmentId), empty, BotPreferences);
}

export function availableBotModel(
  selection: ModelSelection,
  entries: readonly ProviderInstanceEntry[],
  options: readonly ModelEsque[] | undefined,
) {
  const entry = entries.find((item) => item.instanceId === selection.instanceId);
  return entry && isProviderInstancePickerReady(entry)
    ? options?.find((item) => item.slug === selection.model && !item.isUnavailable)
    : undefined;
}
