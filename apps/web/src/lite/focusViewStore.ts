import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "../lib/storage";
import {
  ISSUES_PANEL_REF,
  PULL_REQUESTS_PANEL_REF,
  type ThreadPanelVisibility,
  useRightPanelStore,
} from "../rightPanelStore";
import { useThreadPopoutStore } from "../threadPopoutStore";

export const NEXT_STEP_MAX_LENGTH = 200;
const NEXT_STEP_LIMIT = 200;
const VISIT_LIMIT = 10;

interface FocusLayout {
  readonly sidebarOpen: boolean;
  /** The threads whose right panel was open, and whether it was maximized. */
  readonly rightPanels: Readonly<Record<string, boolean>>;
  readonly details: Readonly<Record<string, ThreadPanelVisibility>>;
}

interface FocusViewStore {
  /** The layout to put back on exit; null outside the focus view. */
  readonly layout: FocusLayout | null;
  readonly nextSteps: Readonly<Record<string, string>>;
  readonly visits: readonly string[];
}

// The layout is saved with the view, so quitting inside it still leaves a way back.
export const useFocusViewStore = create<FocusViewStore>()(
  persist((): FocusViewStore => ({ layout: null, nextSteps: {}, visits: [] }), {
    name: "t3code:lite-focus-view:v1",
    storage: createJSONStorage(() =>
      resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
    ),
  }),
);

export const useFocusViewActive = () => useFocusViewStore((state) => state.layout !== null);

interface SidebarOpen {
  readonly open: boolean;
  readonly setOpen: (open: boolean) => void;
}

/** Page panels and threads in their own window are not part of the focused chat. */
function keepsOwnLayout(threadKey: string) {
  return (
    threadKey === scopedThreadKey(PULL_REQUESTS_PANEL_REF) ||
    threadKey === scopedThreadKey(ISSUES_PANEL_REF) ||
    useThreadPopoutStore.getState().popouts.some((popout) => popout.key === threadKey)
  );
}

export function enterFocusView(sidebar: SidebarOpen) {
  if (useFocusViewStore.getState().layout !== null) return;
  const { byThreadKey, threadPanelVisibilityByThreadKey } = useRightPanelStore.getState();
  const open = Object.entries(byThreadKey).filter(
    ([key, panel]) => panel.isOpen && !keepsOwnLayout(key),
  );
  useFocusViewStore.setState({
    layout: {
      sidebarOpen: sidebar.open,
      rightPanels: Object.fromEntries(open.map(([key, panel]) => [key, panel.maximized === true])),
      details: threadPanelVisibilityByThreadKey,
    },
  });
  useRightPanelStore.setState({
    byThreadKey: {
      ...byThreadKey,
      ...Object.fromEntries(open.map(([key, panel]) => [key, { ...panel, isOpen: false }])),
    },
  });
  sidebar.setOpen(false);
}

export function exitFocusView(sidebar: Pick<SidebarOpen, "setOpen">) {
  const { layout } = useFocusViewStore.getState();
  if (layout === null) return;
  const { byThreadKey, threadPanelVisibilityByThreadKey } = useRightPanelStore.getState();
  useRightPanelStore.setState({
    byThreadKey: Object.fromEntries(
      Object.entries(byThreadKey).map(([key, panel]) => {
        if (keepsOwnLayout(key)) return [key, panel];
        const { maximized: _maximized, ...rest } = panel;
        const wasMaximized = layout.rightPanels[key];
        return [
          key,
          wasMaximized === undefined
            ? { ...panel, isOpen: false }
            : { ...rest, isOpen: true, ...(wasMaximized ? { maximized: true } : {}) },
        ];
      }),
    ),
    threadPanelVisibilityByThreadKey: {
      ...layout.details,
      ...Object.fromEntries(
        Object.entries(threadPanelVisibilityByThreadKey).filter(([key]) => keepsOwnLayout(key)),
      ),
    },
  });
  useFocusViewStore.setState({ layout: null });
  sidebar.setOpen(layout.sidebarOpen);
}

/** Blank text clears the step. The most recently written steps are kept. */
export function setNextStep(threadKey: string, text: string) {
  const step = text.trim() ? text.slice(0, NEXT_STEP_MAX_LENGTH) : "";
  useFocusViewStore.setState(({ nextSteps: { [threadKey]: _previous, ...rest } }) => ({
    nextSteps: Object.fromEntries(
      [...Object.entries(rest), ...(step ? [[threadKey, step] as const] : [])].slice(
        -NEXT_STEP_LIMIT,
      ),
    ),
  }));
}

export function recordFocusVisit(threadKey: string) {
  useFocusViewStore.setState(({ visits }) =>
    visits[0] === threadKey
      ? {}
      : { visits: [threadKey, ...visits.filter((key) => key !== threadKey)].slice(0, VISIT_LIMIT) },
  );
}
