import { beforeEach, expect, it, vi } from "vitest";
import { deleteAccount, deletePollAndChildren } from "./deletion";
import { deleteAuthUser, deleteDocPath, listDocNames, pollIdsByOrganizer, replyPathsByOwner } from "./google";

vi.mock("./google", () => ({
  deleteAuthUser: vi.fn(), deleteDocPath: vi.fn(), listDocNames: vi.fn(),
  pollIdsByOrganizer: vi.fn(), replyPathsByOwner: vi.fn(),
}));
const run = () => deleteAccount("demo", "access", "user", []);
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(replyPathsByOwner).mockResolvedValue([]);
  vi.mocked(pollIdsByOrganizer).mockResolvedValue([]);
  vi.mocked(listDocNames).mockResolvedValue([]);
});

it("requires a complete search before touching data or Auth", async () => {
  vi.mocked(replyPathsByOwner).mockRejectedValueOnce(new Error("missing index"));
  await expect(run()).rejects.toThrow("missing index");
  expect(deleteDocPath).not.toHaveBeenCalled();
  expect(deleteAuthUser).not.toHaveBeenCalled();
});

it("can rediscover an answer on another device after a failed email deletion", async () => {
  const reply = "polls/other/participants/r";
  vi.mocked(replyPathsByOwner).mockResolvedValueOnce([reply]).mockResolvedValueOnce([reply]);
  vi.mocked(deleteDocPath).mockRejectedValueOnce(new Error("offline"));
  await expect(run()).rejects.toThrow("offline");
  expect(deleteDocPath).toHaveBeenCalledWith("demo", "access", "polls/other/emails/user");
  expect(deleteDocPath).not.toHaveBeenCalledWith("demo", "access", reply);
  expect(deleteAuthUser).not.toHaveBeenCalled();
  await expect(run()).resolves.toEqual({ polls: 0, replies: 1, complete: true });
  expect(deleteDocPath).toHaveBeenCalledWith("demo", "access", reply);
  expect(deleteAuthUser).toHaveBeenCalledTimes(1);
});

it("never drops a parent when child pagination has not finished", async () => {
  vi.mocked(listDocNames).mockResolvedValue(["polls/a/participants/p"]);
  await expect(deletePollAndChildren("demo", "access", "a")).rejects.toThrow("another pass");
  expect(deleteDocPath).not.toHaveBeenCalledWith("demo", "access", "polls/a");
});

it("keeps Auth available for a retry if private invitations could not be removed",async()=>{
  const cleanup=vi.fn().mockRejectedValueOnce(new Error("private service offline")).mockResolvedValueOnce(undefined);
  await expect(deleteAccount("demo","access","user",[],cleanup)).rejects.toThrow("private service offline");
  expect(deleteAuthUser).not.toHaveBeenCalled();
  await deleteAccount("demo","access","user",[],cleanup);
  expect(deleteAuthUser).toHaveBeenCalledOnce();
});
