import { useState } from "react";
import { randomUUID } from "../lib/utils";
import { T, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  Settings2Icon,
} from "lucide-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { Button } from "../components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogFooter,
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
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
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
import { configuredBots, isCrossReview, reviewBots, type Bot } from "./bots";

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
  const [selectedId, select] = useState<string>(reviewBots[0].name);
  const [starting, setStarting] = useState(false);
  const [editing, edit] = useState(false);
  const [preferences, save] = useBotPreferences(props.environmentId);
  const bots = configuredBots(preferences);
  const bot = bots.find((candidate) => candidate.id === selectedId) ?? bots[0]!;
  const update = (id: string, change: BotPreferences[string] | null) =>
    save((current) => {
      const next: Record<string, BotPreferences[string]> = { ...current };
      if (change) next[id] = { ...current[id], ...change };
      else delete next[id];
      return next;
    });
  const label = (candidate: Bot) =>
    isCrossReview(candidate) ? candidate.name + " · 3×" : candidate.name;
  const launch = async () => {
    if (starting) return;
    const selection = bot.selection;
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
        draftAttachments: [],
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
        <BotAvatar avatar={bot.avatar} />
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
          {bots.map((candidate) => (
            <MenuItem key={candidate.id} onClick={() => select(candidate.id)}>
              <BotAvatar avatar={candidate.avatar} />
              <MenuItemLabel className="flex-1">{label(candidate)}</MenuItemLabel>
              {candidate.selection ? (
                <span className="max-w-36 truncate text-xs text-muted-foreground">
                  {candidate.selection?.model}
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
        <DialogPopup className="sm:w-[31rem]">
          {editing ? (
            <BotSettings key={props.environmentId} {...props} bots={bots} update={update} />
          ) : null}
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
  bots,
  update,
}: ReviewProps & {
  bots: Bot[];
  update: (id: string, change: BotPreferences[string] | null) => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState<Bot | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const models = new Map(
    entries.map((entry) => [entry.instanceId, getAppModelOptionsForInstance(settings, entry)]),
  );
  const fallback = entries.find(isProviderInstancePickerReady);
  const modelPicker = ({ name, selection }: Bot, onChange: (value: Bot["selection"]) => void) => {
    const instanceId = selection?.instanceId ?? fallback?.instanceId;
    const unavailable =
      selection &&
      (!availableBotModel(selection, entries, models.get(selection.instanceId)) ||
        getModelDisabledReason(selection.instanceId, selection.model));
    return (
      <div
        className={
          draft
            ? "flex min-w-0 items-center gap-1"
            : "flex min-w-0 items-center gap-1 max-[440px]:col-start-2 min-[440px]:max-w-[53%]"
        }
      >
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
            onInstanceModelChange={(instanceId, model) => onChange({ instanceId, model })}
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
            onClick={() => onChange(null)}
          >
            <RotateCcwIcon className="size-3.5" />
          </Button>
        ) : null}
      </div>
    );
  };

  if (draft) {
    const preset = reviewBots.find((item) => item.name === draft.id);
    const name = draft.name.trim();
    const duplicate = bots.some(
      (bot) => bot.id !== draft.id && bot.name.toLowerCase() === name.toLowerCase(),
    );
    const finish = () => {
      setDraft(null);
      setConfirmDelete(false);
    };
    return (
      <>
        <DialogHeader>
          <DialogTitle>{draft.id ? gt`Edit bot` : gt`New bot`}</DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <div className="flex items-center gap-3">
            <AvatarPicker
              name={name || gt`New bot`}
              avatar={draft.avatar}
              defaultAvatar={preset?.avatar ?? "Otter"}
              onChange={(avatar) =>
                setDraft(
                  (current) =>
                    current && { ...current, avatar: avatar ?? preset?.avatar ?? "Otter" },
                )
              }
            />
            <div className="min-w-0 flex-1">
              {preset ? (
                <span className="font-medium">{preset.name}</span>
              ) : (
                <Input
                  aria-label={gt`Name`}
                  placeholder={gt`Name`}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })}
                />
              )}
            </div>
          </div>
          {duplicate && (
            <div
              role="alert"
              className="text-sm text-error-foreground"
            >{gt`This bot name is already in use.`}</div>
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 text-sm font-medium">{gt`Model`}</span>
            {modelPicker(draft, (selection) => setDraft({ ...draft, selection }))}
          </div>
          <label className="flex flex-col gap-2 text-sm">
            <span className="font-medium">{gt`Prompt`}</span>
            <Textarea
              rows={6}
              value={draft.prompt}
              onChange={(event) => setDraft({ ...draft, prompt: event.currentTarget.value })}
            />
          </label>
        </DialogPanel>
        <DialogFooter>
          {preset ? (
            <Button
              variant="ghost-muted"
              className="sm:me-auto"
              onClick={() => setDraft({ ...preset, id: preset.name, selection: null })}
            >
              <RotateCcwIcon /> <T>Reset to default</T>
            </Button>
          ) : draft.id ? (
            <Button
              variant={confirmDelete ? "destructive" : "ghost-muted"}
              className="sm:me-auto"
              onClick={() => {
                if (!confirmDelete) {
                  setConfirmDelete(true);
                  return;
                }
                update(draft.id, null);
                finish();
              }}
            >
              {confirmDelete ? gt`Confirm deletion` : gt`Delete`}
            </Button>
          ) : null}
          <Button variant="outline" onClick={finish}>
            <T>Cancel</T>
          </Button>
          <Button
            disabled={!name || duplicate || !draft.prompt.trim()}
            onClick={() => {
              const id = draft.id || "custom:" + randomUUID();
              const prompt = draft.prompt.trim();
              if (
                preset &&
                prompt === preset.prompt &&
                draft.avatar === preset.avatar &&
                !draft.selection
              ) {
                update(id, null);
              } else {
                update(id, {
                  ...(preset ? {} : { name }),
                  avatar: draft.avatar,
                  selection: draft.selection ?? null,
                  prompt,
                });
              }
              finish();
            }}
          >
            <T>Save</T>
          </Button>
        </DialogFooter>
      </>
    );
  }
  return (
    <>
      <DialogHeader>
        <DialogTitle>
          <T>Configure bots</T>
        </DialogTitle>
        <DialogDescription>
          <T>
            Click an avatar to change it. These choices are saved on this device for the current
            environment.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="divide-y divide-border">
          {bots.map((bot) => {
            const { id, name, avatar } = bot;
            const preset = reviewBots.find((item) => item.name === id);
            return (
              <div
                key={id}
                className="flex items-center gap-3 py-3 max-[440px]:grid max-[440px]:grid-cols-[auto_minmax(0,1fr)] max-[440px]:gap-y-0"
              >
                <AvatarPicker
                  name={name}
                  avatar={avatar}
                  defaultAvatar={preset?.avatar ?? "Otter"}
                  onChange={(value) => update(id, { avatar: value })}
                />
                <Button
                  variant="ghost"
                  size="sm-multiline"
                  className="min-w-0 flex-1 justify-start"
                  aria-label={gt`Edit ${{ name }}`}
                  onClick={() => setDraft(bot)}
                >
                  <span className="min-w-0 text-start">
                    <span className="flex items-center gap-1">
                      <span className="truncate">{name}</span>
                      <PencilIcon className="size-3 shrink-0 text-muted-foreground" />
                    </span>
                    <span className="block truncate text-xs font-normal text-muted-foreground">
                      {bot.prompt !== preset?.prompt
                        ? bot.prompt
                        : isCrossReview(bot)
                          ? gt`Coordinator · 3 reviewers`
                          : id === "TestReview"
                            ? gt`Test coverage`
                            : gt`Code review`}
                    </span>
                  </span>
                </Button>
                {modelPicker(bot, (selection) => update(id, { selection: selection ?? null }))}
              </div>
            );
          })}
        </div>
      </DialogPanel>
      <DialogFooter variant="bare">
        <Button
          variant="outline"
          onClick={() =>
            setDraft({ id: "", name: "", avatar: "Otter", prompt: "", selection: null })
          }
        >
          <PlusIcon />
          <T>New bot</T>
        </Button>
      </DialogFooter>
    </>
  );
}
