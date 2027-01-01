// The private service never returns email addresses, calendar contents or public organizer credentials.
export const durations = [30, 60, 90, 120] as const;
export const responses = ["available", "declined", "none", "more", "ack"] as const;
export type Reply = (typeof responses)[number];
export interface Person {
  id: string;
  name: string;
  avatar: number;
  zone: string;
}
export interface Contact extends Person {
  favorite: number;
  alias: string;
  groupName: string;
}
export interface Profile extends Person {
  duration: number;
  quietStart: number;
  quietEnd: number;
  shareZone: number;
}
export interface Card {
  id: string;
  title: string;
  owner: string;
  host: string;
  start: number;
  minutes: number;
  state: "open" | "confirmed" | "cancelled";
  status: Reply | "waiting" | "host";
  changed: number;
  seen: number;
  available: number;
  total: number;
  first: number;
  last: number;
  revision: number;
  deadline: number;
}
export interface PrivateMeeting extends Card {
  options: number[];
  link: string;
  selection: number[];
  members: (Person & { status: Card["status"]; selection: number[] })[];
}
export interface Overview {
  me: Profile | null;
  contacts: Contact[];
  blocked: Person[];
  requests: (Person & { incoming: number; expires: number })[];
  cards: Card[];
  code: { code: string; expires: number } | null;
}
export type Command =
  | { op: "overview" | "issue" | "expire" }
  | {
      op: "profile";
      name: string;
      avatar: number;
      zone: string;
      shareZone: boolean;
      duration: number;
      quietStart: number;
      quietEnd: number;
    }
  | { op: "lookup" | "request"; code: string }
  | { op: "accept" | "reject" | "remove" | "block" | "unblock" | "report"; peer: string }
  | { op: "label"; peer: string; favorite: boolean; alias: string; groupName: string }
  | {
      op: "create";
      key: string;
      recipients: string[];
      title: string;
      options: number[];
      minutes: number;
      link: string;
      deadline: number;
    }
  | { op: "detail" | "seen"; id: string }
  | { op: "reply"; id: string; revision: number; reply: Reply; selection: number[] }
  | { op: "confirm"; id: string; revision: number; start: number }
  | { op: "reopen"; id: string; revision: number; options: number[] }
  | { op: "cancel" | "delete"; id: string; revision: number }
  | { op: "revoke" | "remind"; id: string; peer: string; revision: number }
  | { op: "register" | "unregister"; token: string; sandbox: boolean; lang: "zh" | "en" };

export type Delivery = {
  recipient: string;
  kind: "invite" | "confirmed" | "reopen" | "cancelled" | "remind" | "request";
};
export type Device = {
  token: string;
  sandbox: number;
  lang: "zh" | "en";
  zone: string;
  quietStart: number;
  quietEnd: number;
};
export type Result = { ok: true; peer?: Person; id?: string; meeting?: PrivateMeeting; overview?: Overview };
