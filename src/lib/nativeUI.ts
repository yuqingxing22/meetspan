import type { ComponentType } from "react";
import type { ResultProps } from "../components/ResultPanel";
import type { ZonePickerProps } from "../components/TimezonePicker";
import type { TimesView } from "../ios/AllTimes";
import type { CreateForm } from "../ios/CreateFlow";
import type { CreatedView } from "../ios/CreatedScreen";
import type { BottomBar, NavBar, TabTitle } from "../ios/kit";
import type { NoticesView } from "../ios/Notices";
import type People from "../ios/People";
import type { PollView } from "../ios/PollDetail";
import type { PrivateView } from "../ios/PrivateDetail";
import type { ReplyView } from "../ios/ReplyFlow";
import type { RoomView } from "../ios/Room";
import type { Scene } from "../ios/Sky";
import type Tell from "../ios/Tell";
import type { PollCopy } from "./offlineCopy";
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
  /** A poll as it was last seen, while there is no connection. */
  Saved?: ComponentType<{ copy: PollCopy; guest?: boolean; retry: () => void }>;
  /** A poll while it loads: its name and dates are known already. */
  Opening?: ComponentType<{ pollId: string; uid: string | null; guest?: boolean }>;
  /** The shape that glides behind the chosen segment. */
  Thumb?: ComponentType<{ lazy?: boolean }>;
  /** Another day slides in; `from` is where a swipe had moved this one. */
  turnDay?: (list: HTMLElement, way: number, from?: number) => void;
  swipeDays?: (list: HTMLElement, can: (by: number) => boolean, go: (by: number, from: number) => void) => () => void;
  Room?: ComponentType<{ view: RoomView }>;
  /** Used in place of the email draft. */
  Tell?: typeof Tell;
  Notices?: ComponentType<{ view: NoticesView }>;
  /** The sheets and empty lists of "Together". */
  People?: typeof People;
  Scene?: typeof Scene;
  /** Choosing a time zone. */
  Zone?: ComponentType<ZonePickerProps>;
  NavBar?: typeof NavBar;
  BottomBar?: typeof BottomBar;
  TabTitle?: typeof TabTitle;
  /** Lets a sheet be pulled down to close it. */
  sheet?: (dialog: HTMLDialogElement) => () => void;
} = {};
