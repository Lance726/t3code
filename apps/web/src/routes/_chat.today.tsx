import { createFileRoute } from "@tanstack/react-router";

import { TodayPage } from "../lite/TodayPage";

export const Route = createFileRoute("/_chat/today")({
  component: TodayPage,
});
