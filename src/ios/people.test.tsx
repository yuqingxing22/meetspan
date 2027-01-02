import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { withLang } from "../lib/i18n";
import type { Contact, GroupDetail } from "../lib/socialTypes";
import { AddFriend, Friend, Members, NewGroup, readCode, Requests, whereabouts } from "./People";

vi.mock("../firebase", () => ({ isFirebaseConfigured: false, currentUid: () => null, authReady: Promise.resolve(null) }));
vi.mock("../lib/prefs", async (load) => ({ ...(await load<typeof import("../lib/prefs")>()), getPrefs: () => ({ tz: "Asia/Shanghai", clock: "auto" }) }));

const html = (node: JSX.Element, lang: "zh" | "en" = "zh") => withLang(lang, () => renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>));
const nothing = () => {};
const sheet = { busy: false, onClose: nothing };
const su: Contact = { id: "c", name: "苏念", avatar: 0, zone: "", favorite: 0, alias: "", groupName: "同学" };

describe("an invitation code", () => {
  it("is read out of whatever was typed or pasted", () => {
    expect(readCode("abcde fghjk")).toBe("ABCDEFGHJK");
    expect(readCode("ABCDE-FGHJK")).toBe("ABCDEFGHJK");
    expect(readCode("加我 https://meetspan.app/#/contacts?code=abcdefghjk 谢谢")).toBe("ABCDEFGHJK");
    expect(readCode("ABC")).toBe("ABC");
    expect(readCode("ABCDEFGHJKLMN")).toHaveLength(10);
  });
  it("offers to make one before there is one, and says how long it lasts after", () => {
    const add = (own: { code: string; expires: number } | null) => html(
      <AddFriend {...sheet} own={own} url="https://meetspan.app/#/contacts?code=ABCDEFGHJK" start="mine" code="" setCode={nothing} lookup={nothing} looking={false}
        request={nothing} issue={async () => true} expire={nothing} copy={nothing} share={nothing} />);
    expect(add(null)).toContain("显示二维码");
    const made = add({ code: "ABCDEFGHJK", expires: Date.UTC(2027, 0, 3, 6, 5) });
    expect(made).toContain("ABCDE FGHJK");
    expect(made).toContain("1月3日 14:05 前有效，限用一次");
    expect(made).toContain("撤销邀请码");
  });
});

describe("where a friend is", () => {
  const now = Date.UTC(2027, 0, 2, 4, 0);
  it("gives their clock and how far it is from yours", () => {
    expect(withLang("zh", () => whereabouts("America/Los_Angeles", now))).toMatch(/当地 20:00 · 比你晚 16 小时$/);
    expect(withLang("en", () => whereabouts("Asia/Kolkata", now))).toMatch(/9:30 AM there · 2\.5 h behind you$/);
    expect(withLang("zh", () => whereabouts("Asia/Tokyo", now))).toMatch(/比你早 1 小时$/);
  });
  it("leaves the difference out where there is none, and everything when it is not shared", () => {
    expect(withLang("zh", () => whereabouts("Asia/Shanghai", now))).toMatch(/当地 12:00$/);
    expect(whereabouts("")).toBe("");
  });
});

describe("the sheets of Together", () => {
  it("keeps what is typed about a friend without a save button", () => {
    const out = html(<Friend {...sheet} person={su} labels={["同学", "同事"]} save={async () => ""} failed={nothing} remove={nothing} report={nothing} block={nothing} />);
    expect(out).not.toContain(">保存<");
    expect(out).toContain('href="/new?to=c"');
    expect(out).toMatch(/aria-pressed="true">同学</);
    expect(out).toMatch(/aria-pressed="false">同事</);
  });
  it("shows a way on when there is nobody to put in a group", () => {
    const group = (contacts: Contact[], chosen: string[] = []) => html(
      <NewGroup {...sheet} contacts={contacts} name="论文组" setName={nothing} chosen={chosen} setChosen={nothing} create={nothing} />);
    expect(group([])).toContain('href="/contacts?tab=friends&amp;add=1"');
    expect(group([])).toContain("创建小组");
    expect(group([su], ["c"])).toContain("创建并邀请 1 人");
  });
  it("separates requests to answer from those sent", () => {
    const out = html(<Requests {...sheet} accept={nothing} reject={nothing} more={nothing} invite={nothing} requests={[
      { id: "d", name: "Alexandra", avatar: 0, zone: "", incoming: 1, expires: 0 }, { id: "e", name: "陈默", avatar: 0, zone: "", incoming: 0, expires: 0 }]} />);
    expect(out).toContain('aria-label="接受申请：Alexandra"');
    expect(out).not.toContain('aria-label="接受申请：陈默"');
    expect(out.indexOf("等对方确认")).toBeLessThan(out.indexOf("陈默"));
  });
  it("leaves inviting and dissolving to the owner", () => {
    const person = { id: "a", name: "林晓", avatar: 0, zone: "" };
    const group: GroupDetail = { id: "g", name: "读书会", owner: "a", status: "active", muted: 0, unread: 0, members: [person, su], invitations: [], messages: [] };
    const show = (uid: string) => html(<Members {...sheet} group={group} uid={uid} friends addable={[]} mute={nothing} open={nothing} withdraw={nothing} invite={nothing} leave={nothing} />);
    expect(show("a")).toContain("解散小组");
    expect(show("a")).toContain("邀请好友");
    expect(show("c")).toContain("退出小组");
    expect(show("c")).not.toContain("邀请好友");
  });
});
