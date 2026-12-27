import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { ModelSelection } from "@t3tools/contracts/modelSelection";
import * as Schema from "effect/Schema";
import { readLocalStorageValue, useLocalStorage } from "../hooks/useLocalStorage";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../providerInstances";
import type { ModelEsque } from "../components/chat/providerIconUtils";

const BotPreferences = Schema.Record(
  Schema.String,
  Schema.Struct({
    name: Schema.optionalKey(Schema.String),
    prompt: Schema.optionalKey(Schema.String),
    avatar: Schema.optionalKey(Schema.NullOr(Schema.String)),
    selection: Schema.optionalKey(Schema.NullOr(ModelSelection)),
  }),
);
export type BotPreferences = typeof BotPreferences.Type;
const empty: BotPreferences = {};

const botKey = (environmentId: EnvironmentId) => `t3.lite.bots.v2:${environmentId}`;

// Older builds can still read their original avatar and model choices after a rollback.
function legacyChoices(environmentId: EnvironmentId) {
  return readLocalStorageValue(`t3.lite.bots.v1:${environmentId}`, empty, BotPreferences);
}

export function readBotPreferences(environmentId: EnvironmentId) {
  return readLocalStorageValue(botKey(environmentId), legacyChoices(environmentId), BotPreferences);
}

export function useBotPreferences(environmentId: EnvironmentId) {
  return useLocalStorage(botKey(environmentId), legacyChoices(environmentId), BotPreferences);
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
