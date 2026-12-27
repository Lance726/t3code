import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ModelSelection } from "@t3tools/contracts/modelSelection";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";

import { ProviderModelPicker } from "../components/chat/ProviderModelPicker";
import { getAppModelOptionsForInstance } from "../modelSelection";
import type { ProviderInstanceEntry } from "../providerInstances";

/** What the current thread can fork a side chat to. */
export interface SideChatModels {
  readonly environmentId: EnvironmentId;
  readonly workspaceCwd: string | null;
  readonly entries: ReadonlyArray<ProviderInstanceEntry>;
  readonly settings: UnifiedSettings;
  readonly lockedProvider: ProviderDriverKind | null;
  readonly getModelDisabledReason: (instanceId: ProviderInstanceId, model: string) => string | null;
}

/** The arrow beside a Side chat button: picking a model starts the side chat with it. */
export function SideChatModelPicker(props: {
  readonly models: SideChatModels;
  /** The model the side chat gets without picking one. */
  readonly selection: ModelSelection;
  readonly size: "icon-xs" | "icon-sm";
  readonly variant: "secondary" | "ghost";
  readonly disabled: boolean;
  readonly onPick: (selection: ModelSelection) => void;
}) {
  const gt = useGT();
  const { models, selection } = props;
  return (
    <ProviderModelPicker
      environmentId={models.environmentId}
      workspaceCwd={models.workspaceCwd}
      activeInstanceId={selection.instanceId}
      model={selection.model}
      lockedProvider={models.lockedProvider}
      instanceEntries={models.entries}
      modelOptionsByInstance={
        new Map(
          models.entries.map((entry) => [
            entry.instanceId,
            getAppModelOptionsForInstance(models.settings, entry),
          ]),
        )
      }
      isComposerOwned
      popupAlign="end"
      disabled={props.disabled}
      arrowTrigger={{ size: props.size, variant: props.variant }}
      triggerAriaLabel={gt`Choose a model and start a side chat`}
      getModelDisabledReason={models.getModelDisabledReason}
      onInstanceModelChange={(instanceId, model) =>
        props.onPick(
          instanceId === selection.instanceId && model === selection.model
            ? selection
            : { instanceId, model },
        )
      }
    />
  );
}
