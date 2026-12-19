import { useState } from "react";
import { T, useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, RotateCcwIcon, Settings2Icon } from "lucide-react";
import type { EnvironmentId, ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../components/ui/dialog";
import {
  Menu,
  MenuItem,
  MenuItemLabel,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../components/ui/menu";
import { toastManager } from "../components/ui/toast";
import { ProviderModelPicker } from "../components/chat/ProviderModelPicker";
import { ThreadDetailsControl } from "../components/chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_SEPARATOR_CLASS,
} from "../components/chat/threadDetailsPanelStyles";
import type { SideChatMessage } from "../components/chat/useSideChat";
import { getAppModelOptionsForInstance } from "../modelSelection";
import { isProviderInstancePickerReady, type ProviderInstanceEntry } from "../providerInstances";
import { AvatarPicker, BotAvatar } from "./BotAvatar";
import { availableBotModel, useBotPreferences, type BotPreferences } from "./botPreferences";
import { reviewBots } from "./bots";

type ReviewProps = {
  open: (message: SideChatMessage) => Promise<boolean>;
  environmentId: EnvironmentId;
  workspaceCwd: string | null;
  entries: readonly ProviderInstanceEntry[];
  settings: UnifiedSettings;
  lockedProvider: ProviderDriverKind | null;
  getModelDisabledReason: (instanceId: ProviderInstanceId, model: string) => string | null;
};

export function ReviewControl(props: ReviewProps) {
  const gt = useGT();
  const [bot, select] = useState<(typeof reviewBots)[number]>(reviewBots[0]);
  const [starting, setStarting] = useState(false);
  const [editing, edit] = useState(false);
  const [preferences, save] = useBotPreferences(props.environmentId);
  const update = (name: string, change: BotPreferences[string]) =>
    save((current) => ({ ...current, [name]: { ...current[name], ...change } }));
  const label = (candidate: typeof bot) =>
    candidate.name === "CrossReview" ? candidate.name + " · 3×" : candidate.name;
  const launch = async () => {
    if (starting) return;
    const selection = preferences[bot.name]?.selection;
    if (selection) {
      const entry = props.entries.find((item) => item.instanceId === selection.instanceId);
      const reason = props.getModelDisabledReason(selection.instanceId, selection.model);
      if (
        reason ||
        !entry ||
        !availableBotModel(
          selection,
          props.entries,
          getAppModelOptionsForInstance(props.settings, entry),
        )
      ) {
        toastManager.add({
          type: "error",
          title: reason ?? gt`Bot model unavailable. Choose another model in Configure bots.`,
        });
        return;
      }
    }
    setStarting(true);
    await props
      .open({
        text: bot.prompt,
        titleSeed: bot.name,
        attachments: [],
        ...(selection ? { modelSelection: selection } : {}),
      })
      .finally(() => setStarting(false));
  };
  return (
    <div className={THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS}>
      <ThreadDetailsControl
        part="primary"
        size="xs"
        variant="ghost"
        disabled={starting}
        onClick={launch}
        aria-label={gt`Run ${{ name: bot.name }}`}
      >
        <BotAvatar avatar={preferences[bot.name]?.avatar ?? bot.avatar} />
        <span className="truncate">{starting ? gt`Working` : label(bot)}</span>
      </ThreadDetailsControl>
      <span aria-hidden="true" className={THREAD_DETAILS_PANEL_SPLIT_SEPARATOR_CLASS} />
      <Menu>
        <MenuTrigger
          render={
            <ThreadDetailsControl
              part="secondary"
              size="xs"
              variant="ghost"
              aria-label={gt`Choose project action`}
              disabled={starting}
            />
          }
        >
          <ChevronDownIcon />
        </MenuTrigger>
        <MenuPopup align="end">
          {reviewBots.map((candidate) => (
            <MenuItem key={candidate.name} onClick={() => select(candidate)}>
              <BotAvatar avatar={preferences[candidate.name]?.avatar ?? candidate.avatar} />
              <MenuItemLabel className="flex-1">{label(candidate)}</MenuItemLabel>
              {preferences[candidate.name]?.selection ? (
                <span className="max-w-36 truncate text-xs text-muted-foreground">
                  {preferences[candidate.name]?.selection?.model}
                </span>
              ) : null}
              {candidate === bot ? <CheckIcon /> : null}
            </MenuItem>
          ))}
          <MenuSeparator />
          <MenuItem onClick={() => edit(true)}>
            <Settings2Icon />
            <MenuItemLabel>
              <T>Configure bots</T>
            </MenuItemLabel>
          </MenuItem>
        </MenuPopup>
      </Menu>
      <Dialog open={editing} onOpenChange={edit}>
        <DialogPopup className="sm:w-[29rem]">
          <DialogHeader>
            <DialogTitle>
              <T>Review bots</T>
            </DialogTitle>
            <DialogDescription>
              <T>
                Click an avatar to change it. These choices are saved on this device for the current
                environment.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            {editing ? <BotSettings {...props} preferences={preferences} update={update} /> : null}
          </DialogPanel>
        </DialogPopup>
      </Dialog>
    </div>
  );
}

function BotSettings({
  entries,
  settings,
  environmentId,
  workspaceCwd,
  lockedProvider,
  getModelDisabledReason,
  preferences,
  update,
}: ReviewProps & {
  preferences: BotPreferences;
  update: (name: string, change: BotPreferences[string]) => void;
}) {
  const gt = useGT();
  const models = new Map(
    entries.map((entry) => [entry.instanceId, getAppModelOptionsForInstance(settings, entry)]),
  );
  const fallback = entries.find(isProviderInstancePickerReady);
  return (
    <div className="divide-y divide-border">
      {reviewBots.map(({ name, avatar }) => {
        const selection = preferences[name]?.selection;
        const instanceId = selection?.instanceId ?? fallback?.instanceId;
        const unavailable =
          selection &&
          (!availableBotModel(selection, entries, models.get(selection.instanceId)) ||
            getModelDisabledReason(selection.instanceId, selection.model));
        return (
          <div key={name} className="flex items-center gap-3 py-3">
            <AvatarPicker
              name={name}
              avatar={preferences[name]?.avatar ?? avatar}
              onChange={(value) => update(name, { avatar: value })}
            />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{name}</div>
              <div className="text-xs text-muted-foreground">
                {name === "CrossReview"
                  ? gt`Coordinator · 3 reviewers`
                  : name === "TestReview"
                    ? gt`Test coverage`
                    : gt`Code review`}
              </div>
            </div>
            <div className="flex min-w-0 max-w-[53%] items-center gap-1">
              {instanceId ? (
                <ProviderModelPicker
                  environmentId={environmentId}
                  workspaceCwd={workspaceCwd}
                  activeInstanceId={instanceId}
                  model={selection?.model ?? ""}
                  lockedProvider={lockedProvider}
                  instanceEntries={entries}
                  modelOptionsByInstance={models}
                  triggerSuffix={<ChevronDownIcon className="size-3 text-secondary-label" />}
                  triggerAriaLabel={gt`${{ name }} model`}
                  {...(!selection
                    ? { triggerLabel: gt`Follow chat` }
                    : unavailable
                      ? { triggerLabel: gt`Unavailable` }
                      : {})}
                  getModelDisabledReason={getModelDisabledReason}
                  onInstanceModelChange={(instanceId, model) =>
                    update(name, { selection: { instanceId, model } })
                  }
                />
              ) : (
                <span className="text-xs text-muted-foreground">
                  <T>No models available</T>
                </span>
              )}
              {selection ? (
                <Button
                  size="icon-sm"
                  variant="ghost-muted"
                  aria-label={gt`Reset ${{ name }} to follow chat`}
                  onClick={() => update(name, { selection: null })}
                >
                  <RotateCcwIcon className="size-3.5" />
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
