import { line, readCard, sharedTimes, without, writeCard, type TapCard } from "./tapCard";
import type { TimeWindow } from "./ranges";

/**
 * The conversation between two phones in "Tap phones". Nobody gets a card
 * unless the phones met, or its owner agreed on the screen. The phones only
 * carry these messages (ios/App/App/Tap.swift); nothing here touches a server,
 * apart from becoming friends, which both have to agree to.
 */
export interface TapWire {
  send: (peer: string, text: string) => void;
  /** Everyone but this phone may go. */
  keep: (peer: string) => void;
}

/** What becoming friends needs from the account. */
export interface TapFriends {
  code: () => Promise<string>;
  request: (code: string) => Promise<void>;
  accept: (account: string) => Promise<void>;
}

export interface TapPeer {
  id: string;
  name: string;
  /** Whether both phones can measure the distance between them. */
  measured: boolean;
  meters?: number;
}

export interface TapPlan extends TimeWindow {
  id: string;
  title: string;
}

/** Why a try came to nothing, said on the screen until the next one. */
export type TapMiss = "declined" | "left" | "silent";

export interface TapState {
  phase: "waiting" | "asking" | "asked" | "swapping" | "done";
  peers: TapPeer[];
  /** Who the question, the swap or the result is about. */
  peer?: TapPeer;
  theirs?: TapCard;
  mine?: TapCard;
  /** Whether the other phone still listens. */
  linked: boolean;
  miss?: { why: TapMiss; name: string };
  /** A time I asked them about. */
  sent?: TapPlan;
  refused?: boolean;
  /** A time they ask me about. */
  asks?: TapPlan;
  /** I said yes, and their phone hasn't confirmed that it knows. */
  settling?: TapPlan;
  /** The line broke just then, or they had taken it back. */
  unsure?: TapPlan;
  plans: TapPlan[];
  friend: "no" | "asking" | "asked" | "adding" | "yes" | "failed";
}

const fresh = (peers: TapPeer[] = []): TapState => ({ phase: "waiting", peers, linked: false, plans: [], friend: "no" });
const PATIENCE = 7000;
/** An unanswered question goes away by itself. */
const ANSWER = 30_000;

export class TapSession {
  state = fresh();
  private listeners = new Set<() => void>();
  private timer?: ReturnType<typeof setTimeout>;
  /** A card that came before this phone had noticed anything. */
  private early = new Map<string, TapCard>();
  private sentTo = new Set<string>();
  /** Who has asked me, and so has already agreed to a swap. */
  private wants?: string;
  /** How often someone was told no: after the second time they can't bring up the question again. */
  private refusals = new Map<string, number>();

  constructor(
    private wire: TapWire,
    private card: () => TapCard,
    private friends?: TapFriends,
    private felt: (what: "met" | "done" | "asked" | "plan") => void = () => {},
  ) {}

  /** A screen that shows a session made by an earlier one: from now on its choices count. */
  use(card: () => TapCard, friends?: TapFriends) {
    this.card = card;
    this.friends = friends;
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };
  private set(change: Partial<TapState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((fn) => fn());
  }
  private later(ms: number, then: () => void) {
    clearTimeout(this.timer);
    this.timer = setTimeout(then, ms);
  }
  private say(peer: string, t: string, more: object = {}) {
    this.wire.send(peer, JSON.stringify({ t, ...more }));
  }
  private get with() { return this.state.peer?.id; }
  private back(why?: TapMiss) {
    clearTimeout(this.timer);
    this.wants = undefined;
    const { peers, peer } = this.state;
    if (peer) {
      this.sentTo.delete(peer.id);
      this.early.delete(peer.id);
    }
    this.set({ ...fresh(peers), miss: why && peer ? { why, name: peer.name } : undefined });
  }

  /** Forget everything and wait for the next person. */
  restart() {
    clearTimeout(this.timer);
    this.wants = undefined;
    this.early.clear();
    this.sentTo.clear();
    this.set(fresh());
  }

  // ---- From the phone ----

  join(id: string, name: string, measured: boolean) {
    if (this.state.phase === "done") return;
    this.set({ peers: [...this.state.peers.filter((p) => p.id !== id), { id, name: line(name, 40) || "?", measured }] });
  }
  leave(id: string) {
    const peers = this.state.peers.filter((p) => p.id !== id);
    this.early.delete(id);
    this.sentTo.delete(id);
    if (this.with !== id) return this.set({ peers });
    if (this.state.phase === "done") {
      const { friend, settling, unsure } = this.state;
      return this.set({ peers, linked: false, sent: undefined, asks: undefined, settling: undefined, unsure: settling ?? unsure, friend: friend === "yes" ? friend : friend === "no" ? "no" : "failed" });
    }
    this.set({ peers });
    this.back("left");
  }
  /** The app went to the background: every line is down. */
  paused() {
    if (this.state.phase === "done") return this.with && this.leave(this.with);
    this.restart();
  }
  distance(id: string, meters: number) {
    if (this.state.phase !== "done") this.set({ peers: this.state.peers.map((p) => p.id === id ? { ...p, meters } : p) });
  }
  /** The phones are measurably together: that is the consent, on both sides. */
  met(id: string) {
    const peer = this.state.peers.find((p) => p.id === id);
    if (!peer || this.state.phase === "done" || (this.state.phase === "swapping" && this.with !== id)) return;
    this.felt("met");
    this.swap(peer);
  }
  /** Both felt a knock at the same moment. That can be chance, so nothing is sent before each has said yes. */
  knocked(id: string) {
    const peer = this.state.peers.find((p) => p.id === id);
    if (peer) this.question(peer);
  }
  /** Something arrived. Whatever isn't understood is ignored. */
  hear(id: string, text: string) {
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(text);
    } catch { return; }
    const peer = this.state.peers.find((p) => p.id === id);
    if (typeof m !== "object" || !m || !peer) return;
    if (this.state.phase === "done") return id === this.with ? void this.talk(peer, m) : undefined;
    if (m.t === "card") {
      const card = readCard(m.card);
      if (!card) return;
      // It was asked for, by meeting or on the screen.
      if (this.with === id && (this.state.phase === "swapping" || this.state.phase === "asking")) return this.finish(peer, card);
      this.early.set(id, card);
      this.question(peer);
    } else if (m.t === "ask") {
      // Both tapped each other's name.
      if (this.state.phase === "asking" && this.with === id) return this.swap(peer);
      this.question(peer);
      if (this.state.phase === "asked" && this.with === id) this.wants = id;
    } else if (m.t === "no" && this.with === id) this.back("declined");
    else if (m.t === "never mind" && this.with === id && this.state.phase === "asked") this.back();
  }

  // ---- On the screen ----

  /** Ask someone by name, for phones that can't be held together. */
  ask(id: string) {
    const peer = this.state.peers.find((p) => p.id === id);
    if (!peer || this.state.phase !== "waiting") return;
    this.refusals.delete(id);
    this.request(peer);
  }
  private request(peer: TapPeer) {
    this.set({ phase: "asking", peer, miss: undefined });
    this.say(peer.id, "ask");
    this.later(ANSWER, () => { this.say(peer.id, "never mind"); this.back("silent"); });
  }
  cancel() {
    if (this.state.phase !== "asking" || !this.with) return;
    this.say(this.with, "never mind");
    this.back();
  }
  answer(yes: boolean) {
    const { peer, phase } = this.state;
    if (phase !== "asked" || !peer) return;
    // After a knock the other one is being asked as well, and may not have answered yet.
    if (yes) return this.wants === peer.id || this.early.has(peer.id) ? this.swap(peer) : this.request(peer);
    this.refusals.set(peer.id, (this.refusals.get(peer.id) ?? 0) + 1);
    this.say(peer.id, "no");
    this.back();
  }

  private question(peer: TapPeer) {
    if (this.state.phase !== "waiting") return;
    if ((this.refusals.get(peer.id) ?? 0) > 1) {
      this.early.delete(peer.id);
      return this.say(peer.id, "no");
    }
    this.set({ phase: "asked", peer, miss: undefined });
    this.felt("asked");
    this.later(ANSWER, () => this.back());
  }
  private give(id: string) {
    if (this.sentTo.has(id)) return;
    this.sentTo.add(id);
    const mine = this.card();
    this.set({ mine });
    this.say(id, "card", { card: writeCard(mine) });
  }
  private swap(peer: TapPeer) {
    clearTimeout(this.timer);
    const before = this.with;
    if (before && before !== peer.id) this.say(before, this.state.phase === "asking" ? "never mind" : "no");
    this.wants = undefined;
    this.set({ phase: "swapping", peer, miss: undefined });
    this.give(peer.id);
    const card = this.early.get(peer.id);
    if (card) return this.finish(peer, card);
    this.later(PATIENCE, () => this.back("silent"));
  }
  private finish(peer: TapPeer, theirs: TapCard) {
    clearTimeout(this.timer);
    this.give(peer.id);
    this.early.clear();
    this.set({ phase: "done", peer, theirs, linked: true, miss: undefined });
    this.wire.keep(peer.id);
    this.felt("done");
  }

  // ---- Afterwards, while both still look at the result ----

  /** When both are free, less what was just agreed. Without one of the two: nothing. */
  shared(now = Date.now()): TimeWindow[] | undefined {
    const { mine, theirs, plans } = this.state;
    return mine?.free && theirs?.free && without(sharedTimes(mine.free, theirs.free, now), plans);
  }

  propose(startMs: number, minutes: number, title: string) {
    if (!this.with || !this.state.linked || this.state.sent) return;
    const sent = { id: Math.random().toString(36).slice(2, 12), startMs, endMs: startMs + minutes * 60_000, title: line(title, 80) };
    this.set({ sent, refused: false });
    this.say(this.with, "plan", { id: sent.id, at: [sent.startMs, sent.endMs], title: sent.title });
  }
  withdraw() {
    const { sent } = this.state;
    if (!sent || !this.with) return;
    this.say(this.with, "plan off", { id: sent.id });
    this.set({ sent: undefined });
  }
  reply(yes: boolean) {
    const { asks } = this.state;
    if (!asks || !this.with) return;
    this.say(this.with, yes ? "plan yes" : "plan no", { id: asks.id });
    // It is set once their phone says so too: they may be gone, or have just taken it back.
    this.set({ asks: undefined, settling: yes ? asks : undefined, unsure: undefined });
    if (yes) this.later(PATIENCE, () => this.state.settling && this.set({ settling: undefined, unsure: this.state.settling }));
  }
  private agree(plan: TapPlan) {
    this.set({ plans: [...this.state.plans, plan].sort((a, b) => a.startMs - b.startMs) });
    this.felt("plan");
  }

  /** Both have an account and aren't friends: one asks, the other agrees. */
  befriend() {
    const { friend } = this.state;
    if (!this.with || !this.state.linked || !this.friends || !["no", "failed"].includes(friend)) return;
    this.set({ friend: "asking" });
    this.say(this.with, "friend");
  }
  /** The one who agrees hands out a code; the one who asked uses it. */
  welcome(yes: boolean) {
    if (!this.with || this.state.friend !== "asked") return;
    if (!yes) {
      this.say(this.with, "friend no");
      return this.set({ friend: "no" });
    }
    void this.invite(this.with);
  }
  private async invite(peer: string) {
    this.set({ friend: "adding" });
    await this.trying(peer, async () => this.say(peer, "friend code", { code: await this.friends!.code() }));
  }
  private async trying(peer: string, job: () => Promise<unknown>) {
    try {
      await job();
    } catch {
      if (this.with !== peer) return;
      this.say(peer, "friend failed");
      this.set({ friend: "failed" });
    }
  }

  private talk(peer: TapPeer, m: Record<string, unknown>) {
    const { sent, asks, settling, unsure, friend, theirs } = this.state;
    const id = typeof m.id === "string" ? m.id : "";
    switch (m.t) {
      case "plan": {
        const [startMs, endMs] = Array.isArray(m.at) ? m.at : [];
        const ahead = startMs - Date.now(), minutes = (endMs - startMs) / 60_000;
        if (!/^\w{1,20}$/.test(id) || !Number.isSafeInteger(startMs) || !Number.isSafeInteger(endMs) || !(ahead > 0 && ahead < 60 * 86_400_000 && minutes >= 5 && minutes <= 720)) return;
        const plan = { id, startMs, endMs, title: line(m.title, 80) };
        // Both asked for the same time at the same moment: settled, under the name both will pick.
        if (sent && sent.startMs === startMs && sent.endMs === endMs) {
          this.set({ sent: undefined });
          return this.agree(id < sent.id ? plan : sent);
        }
        this.set({ asks: plan, unsure: undefined });
        return this.felt("asked");
      }
      case "plan off":
        if (asks?.id === id) this.set({ asks: undefined });
        else if (settling?.id === id) {
          clearTimeout(this.timer);
          this.set({ settling: undefined, unsure: settling });
        }
        return;
      case "plan yes":
        if (sent?.id !== id) return this.say(peer.id, "plan off", { id });
        this.say(peer.id, "plan set", { id });
        this.set({ sent: undefined });
        return this.agree(sent);
      case "plan set": {
        // Late is fine: it is set on their phone.
        const plan = [settling, unsure].find((p) => p?.id === id);
        if (!plan) return;
        clearTimeout(this.timer);
        this.set({ settling: undefined, unsure: undefined });
        return this.agree(plan);
      }
      case "plan no": return sent?.id === id ? this.set({ sent: undefined, refused: true }) : undefined;
      case "friend":
        if (!this.friends) return this.say(peer.id, "friend failed");
        if (friend === "yes" || friend === "adding" || friend === "asked") return;
        // Both asked at once. The cards settle who hands out the code.
        if (friend === "asking") return (this.state.mine?.account ?? "") < (theirs?.account ?? "") ? void this.invite(peer.id) : undefined;
        this.set({ friend: "asked" });
        return this.felt("asked");
      case "friend no": return friend === "asking" ? this.set({ friend: "no" }) : undefined;
      case "friend failed": return friend === "yes" ? undefined : this.set({ friend: "failed" });
      case "friend code": {
        const code = typeof m.code === "string" ? m.code : "";
        if (friend !== "asking" || !this.friends || !/^[A-Z2-9]{10}$/.test(code)) return;
        this.set({ friend: "adding" });
        return void this.trying(peer.id, async () => {
          await this.friends!.request(code);
          this.say(peer.id, "friend sent");
        });
      }
      case "friend sent":
        if (friend !== "adding" || !theirs?.account) return;
        return void this.trying(peer.id, async () => {
          await this.friends!.accept(theirs.account!);
          this.say(peer.id, "friend yes");
          this.set({ friend: "yes" });
        });
      case "friend yes": return friend === "adding" ? this.set({ friend: "yes" }) : undefined;
    }
  }
}
