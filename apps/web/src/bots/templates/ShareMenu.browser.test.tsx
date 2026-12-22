import { ProviderInstanceId } from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { ToastProvider } from "~/components/ui/toast";
import skill from "../../../../../bots/bot-template/.agents/skills/make-template/SKILL.md?raw";
import { render } from "../../../test/render";
import { memoryBotFolder } from "../details/knowledge/memoryBotFolder";
import { makeBot } from "../testing/fixtures";
import { ShareMenu } from "./ShareMenu";
import { requestId } from "./template";

const start = vi.hoisted(() =>
  vi.fn(async (_turn: { input: { message: { text: string } } }) => ({ _tag: "Success" })),
);
vi.mock(import("~/state/use-atom-command"), () => ({
  useAtomCommand: (() => start) as never,
}));
vi.mock(import("../chat/useBotModel"), () => ({
  useBotModel: () => createModelSelection(ProviderInstanceId.make("devReplay"), "showcase"),
}));

const agents = ".agents/skills/make-template/SKILL.md";
const claude = ".claude/skills/make-template/SKILL.md";

async function createCopy() {
  await page.getByRole("button", { name: "Share" }).click();
  await page.getByRole("menuitem", { name: "Create a copy" }).click();
}

it("repairs both stale skills before sending and skips writes on the next copy", async () => {
  start.mockClear();
  const folder = memoryBotFolder("copy", { [agents]: "old", [claude]: "edited" });
  const write = vi.spyOn(folder, "write");
  start.mockImplementationOnce(async () => {
    expect(folder.files.get(agents)).toBe(skill);
    expect(folder.files.get(claude)).toBe(skill);
    return { _tag: "Success" };
  });
  await using _screen = await render(<ShareMenu bot={makeBot()} folder={folder} />);
  await createCopy();
  await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  expect(requestId(start.mock.calls[0]![0].input.message.text)).not.toBeNull();
  write.mockClear();
  await createCopy();
  await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(2));
  expect(write).not.toHaveBeenCalled();
});

it("explains a failed skill update and lets the user retry without sending twice", async () => {
  start.mockClear();
  const folder = memoryBotFolder("retry", { [agents]: "old", [claude]: "old" });
  const write = vi.spyOn(folder, "write").mockResolvedValueOnce(false);
  await using _screen = await render(
    <ToastProvider>
      <ShareMenu bot={makeBot()} folder={folder} />
    </ToastProvider>,
  );
  await createCopy();
  await expect
    .element(page.getByText("Could not update the make-template skill. Try again."))
    .toBeVisible();
  expect(start).not.toHaveBeenCalled();
  await createCopy();
  await vi.waitFor(() => expect(start).toHaveBeenCalledTimes(1));
  expect(write).toHaveBeenCalledWith(agents, skill);
  expect(folder.files.get(claude)).toBe(skill);
});
