import { describe, expect, it } from "vitest";
import { cleanMeetingLink, meetingService } from "./meetingLink";

describe("cleanMeetingLink", () => {
  it("keeps a normal link and adds https:// to a bare address", () => {
    expect(cleanMeetingLink(" https://us02web.zoom.us/j/123?pwd=abc ")).toBe("https://us02web.zoom.us/j/123?pwd=abc");
    expect(cleanMeetingLink("meet.google.com/abc-defg-hij")).toBe("https://meet.google.com/abc-defg-hij");
  });

  it("pulls the link out of a pasted invitation", () => {
    expect(cleanMeetingLink("Join Zoom Meeting\nhttps://zoom.us/j/987654321, Meeting ID: 987 654 321")).toBe(
      "https://zoom.us/j/987654321"
    );
    expect(cleanMeetingLink("点击链接入会：https://meeting.tencent.com/dm/abc123。")).toBe("https://meeting.tencent.com/dm/abc123");
  });

  it("returns an empty string for an empty field", () => {
    expect(cleanMeetingLink("   ")).toBe("");
  });

  it("refuses anything that isn't a web link", () => {
    expect(cleanMeetingLink("javascript:alert(1)")).toBeNull();
    expect(cleanMeetingLink("room 204")).toBeNull();
    expect(cleanMeetingLink("https://localhost")).toBeNull();
    expect(cleanMeetingLink(`https://example.com/${"a".repeat(600)}`)).toBeNull();
  });
});

describe("meetingService", () => {
  it("names the services people use", () => {
    expect(meetingService("https://us02web.zoom.us/j/1")).toBe("Zoom");
    expect(meetingService("https://meet.google.com/abc-defg-hij")).toBe("Google Meet");
    expect(meetingService("https://teams.microsoft.com/l/meetup-join/x")).toBe("Microsoft Teams");
    expect(meetingService("https://meeting.tencent.com/dm/abc")).toBe("Tencent Meeting");
  });

  it("falls back to the host name", () => {
    expect(meetingService("https://www.example.org/room")).toBe("example.org");
  });
});
