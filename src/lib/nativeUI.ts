import type { ComponentType } from "react";
import type { ResultProps } from "../components/ResultPanel";
import type { TimesView } from "../ios/AllTimes";
import type { CreateForm } from "../ios/CreateFlow";
import type { CreatedView } from "../ios/CreatedScreen";
import type { BottomBar, NavBar, TabTitle } from "../ios/kit";
import type { NoticesView } from "../ios/Notices";
import type { PollView } from "../ios/PollDetail";
import type { PrivateView } from "../ios/PrivateDetail";
import type { ReplyView } from "../ios/ReplyFlow";
import type { RoomView } from "../ios/Room";
import type { usePollCards } from "./usePollCards";

/**
 * Screens the iPhone / iPad app lays out its own way. NativeShell fills this in
 * as it loads, before any page renders; on the website it stays empty, so the
 * pages keep their own layout and never download the app's screens.
 */
export const nativeUI: {
  Home?: ComponentType<{ state: ReturnType<typeof usePollCards> }>;
  Create?: ComponentType<{ form: CreateForm }>;
  Created?: ComponentType<{ view: CreatedView }>;
  Poll?: ComponentType<{ view: PollView }>;
  Result?: ComponentType<ResultProps>;
  Times?: ComponentType<{ view: TimesView }>;
  Reply?: ComponentType<{ view: ReplyView }>;
  Private?: ComponentType<{ view: PrivateView }>;
  Room?: ComponentType<{ view: RoomView }>;
  Notices?: ComponentType<{ view: NoticesView }>;
  NavBar?: typeof NavBar;
  BottomBar?: typeof BottomBar;
  TabTitle?: typeof TabTitle;
  /** Lets a sheet be pulled down to close it. */
  sheet?: (dialog: HTMLDialogElement) => () => void;
} = {};
