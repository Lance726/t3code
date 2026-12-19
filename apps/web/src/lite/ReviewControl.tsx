import { useState } from "react";
import { useGT } from "gt-react";
import { CheckIcon, ChevronDownIcon, FileSearchIcon, WorkflowIcon } from "lucide-react";
import { Menu, MenuItem, MenuItemLabel, MenuPopup, MenuTrigger } from "../components/ui/menu";
import { ThreadDetailsControl } from "../components/chat/ThreadDetailsControl";
import {
  THREAD_DETAILS_PANEL_SPLIT_GROUP_CLASS,
  THREAD_DETAILS_PANEL_SPLIT_SEPARATOR_CLASS,
} from "../components/chat/threadDetailsPanelStyles";
import type { SideChatMessage } from "../components/chat/useSideChat";
import { reviewBots } from "./bots";

export function ReviewControl({ open }: { open: (message: SideChatMessage) => Promise<boolean> }) {
  const gt = useGT();
  const [bot, select] = useState<(typeof reviewBots)[number]>(reviewBots[0]);
  const [starting, setStarting] = useState(false);
  const label = (candidate: typeof bot) =>
    candidate.name === "CrossReview" ? candidate.name + " · 3×" : candidate.name;
  const launch = async () => {
    if (starting) return;
    setStarting(true);
    await open({ text: bot.prompt, titleSeed: bot.name, attachments: [] }).finally(() =>
      setStarting(false),
    );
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
        {bot.name === "CrossReview" ? <WorkflowIcon /> : <FileSearchIcon />}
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
              <MenuItemLabel>{label(candidate)}</MenuItemLabel>
              {candidate === bot ? <CheckIcon /> : null}
            </MenuItem>
          ))}
        </MenuPopup>
      </Menu>
    </div>
  );
}
