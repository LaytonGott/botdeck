import { BotTemplateShareError, type BotTemplateShareInput } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { memoryBotFolder, type MemoryBotFolder } from "../details/knowledge/memoryBotFolder";
import { makeBotManifest } from "../testing/fixtures";
import { draftPath, finishTemplate, readTemplate, root } from "./template";
import {
  deleteTemplate,
  publishTemplate,
  TemplateSaveError,
  updateTemplate,
  type ShareTemplate,
} from "./templateSharing";

const id = "01234567-1234-4123-8123-123456789abc";
const gistId = "aa11bb22cc33dd44ee55";

async function madeCopy(key: string) {
  const folder = memoryBotFolder(key, {
    [draftPath(id)]: JSON.stringify({
      instructions: "Find primary sources.",
      memories: ["Prefer direct quotes."],
      skills: { "research/SKILL.md": "Search the web." },
      routines: [{ name: "Brief", schedule: "daily", prompt: "Summarize news" }],
      apps: [],
    }),
  });
  await finishTemplate(folder, makeBotManifest({ name: "Scout" }), id, ["Alyssa"]);
  return folder;
}

function fakeShare() {
  const calls: BotTemplateShareInput[] = [];
  const share = vi.fn<ShareTemplate>(async (input) => {
    calls.push(input);
    return input.action === "publish"
      ? { login: "sam", gistId }
      : { login: "sam", ...(input.action === "update" ? { gistId: input.gistId } : {}) };
  });
  return { share, calls };
}

it("re-runs the secret filter on documents edited after Create a copy, then records the link", async () => {
  const folder = await madeCopy("publish");
  folder.files.set(
    root + "AGENTS.md",
    "Find primary sources.\nAPI_KEY=sk-fake123456\nEmail alyssa@example.org or ask Alyssa.",
  );
  folder.files.set(root + ".agents/skills/research/SKILL.md", "Use token ghp_abcdefghijklmnop.");
  const { share, calls } = fakeShare();

  const published = await publishTemplate(folder, ["Alyssa"], "gallery", share);

  expect(calls.map((call) => call.action)).toEqual(["status", "publish"]);
  const publish = calls[1] as Extract<BotTemplateShareInput, { action: "publish" }>;
  expect(publish).toMatchObject({ audience: "gallery", name: "Scout", category: "general" });
  expect(Object.keys(publish.files).sort()).toEqual([
    ".agents~skills~research~SKILL.md",
    "AGENTS.md",
    "memory~general.md",
    "routines.json",
    "template.json",
  ]);
  expect(JSON.stringify(publish.files)).not.toMatch(/fake123|example\.org|Alyssa|ghp_/);
  expect(publish.files["AGENTS.md"]).toContain("[removed]");
  const shared = JSON.parse(publish.files["template.json"]!);
  expect(shared).toMatchObject({ author: "sam", version: 1 });
  expect(shared.published).toBeUndefined();

  expect(published.published).toEqual({
    gistId,
    url: `https://laytongott.github.io/botdeck/t/#${gistId}`,
    audience: "gallery",
    version: 1,
  });
  expect(await readTemplate(folder)).toEqual(published);
});

it("updates the same gist with the next version and filters again", async () => {
  const folder = await madeCopy("update");
  const { share, calls } = fakeShare();
  await publishTemplate(folder, [], "link", share);
  folder.files.set(root + "AGENTS.md", "Find sources. password: hunter2");

  const updated = await updateTemplate(folder, [], share);

  const update = calls.at(-1) as Extract<BotTemplateShareInput, { action: "update" }>;
  expect(update).toMatchObject({ action: "update", gistId, name: "Scout" });
  expect(update.files["AGENTS.md"]).not.toContain("hunter2");
  expect(JSON.parse(update.files["template.json"]!).version).toBe(2);
  expect(updated.version).toBe(2);
  expect(updated.published).toMatchObject({ gistId, audience: "link", version: 2 });
  expect(await readTemplate(folder)).toEqual(updated);
});

it("deletes the gist for its audience and clears the published state", async () => {
  const folder = await madeCopy("delete");
  const { share, calls } = fakeShare();
  await publishTemplate(folder, [], "gallery", share);

  const deleted = await deleteTemplate(folder, share);

  expect(calls.at(-1)).toEqual({ action: "delete", gistId, templateId: id, audience: "gallery" });
  expect(deleted.published).toBeUndefined();
  expect((await readTemplate(folder))?.published).toBeUndefined();
});

it("publishes nothing when gh is not signed in", async () => {
  const folder = await madeCopy("signed-out");
  const share = vi.fn<ShareTemplate>(async () => {
    throw new BotTemplateShareError({
      reason: "signed-out",
      detail: "GitHub CLI is not signed in.",
    });
  });

  await expect(publishTemplate(folder, [], "link", share)).rejects.toMatchObject({
    reason: "signed-out",
  });
  expect(share).toHaveBeenCalledTimes(1);
  expect((await readTemplate(folder))?.published).toBeUndefined();
});

async function editManifest(folder: MemoryBotFolder, change: (manifest: object) => object) {
  const path = root + "template.json";
  folder.files.set(path, JSON.stringify(change(JSON.parse(folder.files.get(path)!))));
}

it.each(["publish", "update"] as const)(
  "sends only checked manifest fields on %s after the workspace copy is edited",
  async (action) => {
    const folder = await madeCopy("metadata-" + action);
    const { share, calls } = fakeShare();
    if (action === "update") await publishTemplate(folder, [], "link", share);
    await editManifest(folder, (manifest) => ({
      ...manifest,
      leftOut: ["files", "API_KEY=sk-fake123456", "redacted"],
      note: "ghp_abcdefghijklmnop",
    }));

    if (action === "publish") await publishTemplate(folder, [], "link", share);
    else await updateTemplate(folder, [], share);

    const sent = calls.at(-1) as Extract<BotTemplateShareInput, { action: typeof action }>;
    expect(sent.action).toBe(action);
    const manifest = JSON.parse(sent.files["template.json"]!);
    expect(manifest.leftOut).toEqual(["files", "redacted"]);
    expect(Object.keys(manifest).sort()).toEqual(
      [
        "author",
        "avatar",
        "created",
        "description",
        "id",
        "includes",
        "leftOut",
        "name",
        "schema",
        "skillFiles",
        "version",
      ].sort(),
    );
    expect(JSON.stringify(sent.files)).not.toMatch(/fake123|ghp_/);
  },
);

it.each([
  ["id", { id: "API_KEY=sk-fake123456" }],
  ["created", { created: "token sk-fake123456" }],
])("refuses to publish a template with an edited %s", async (_field, edit) => {
  const folder = await madeCopy("bad-" + _field);
  await editManifest(folder, (manifest) => ({ ...manifest, ...edit }));
  const { share, calls } = fakeShare();

  await expect(publishTemplate(folder, [], "link", share)).rejects.toThrow();
  expect(calls.map((call) => call.action)).not.toContain("publish");
});

it("publishes nothing when this device cannot save the template", async () => {
  const folder = await madeCopy("read-only");
  vi.spyOn(folder, "write").mockResolvedValue(false);
  const { share } = fakeShare();

  await expect(publishTemplate(folder, [], "gallery", share)).rejects.toThrow();
  expect(share).not.toHaveBeenCalled();
});

it.each([
  [true, async () => ({ login: "sam" })],
  [
    false,
    async () => {
      throw new BotTemplateShareError({ reason: "failed", detail: "offline" });
    },
  ],
])(
  "takes a new link down again when saving it fails (withdrawn: %s)",
  async (withdrawn, deleteReply) => {
    const folder = await madeCopy("save-fails-" + withdrawn);
    const write = vi.spyOn(folder, "write");
    write.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const { share, calls } = fakeShare();
    const base = share.getMockImplementation()!;
    share.mockImplementation(async (input) =>
      input.action === "delete" ? (calls.push(input), deleteReply()) : base(input),
    );

    const error = await publishTemplate(folder, [], "gallery", share).catch((cause) => cause);

    expect(error).toBeInstanceOf(TemplateSaveError);
    expect(error).toMatchObject({ withdrawn, gistUrl: `https://gist.github.com/sam/${gistId}` });
    expect(calls.map((call) => call.action)).toEqual(["status", "publish", "delete"]);
    expect(calls.at(-1)).toEqual({ action: "delete", gistId, templateId: id, audience: "gallery" });
    expect((await readTemplate(folder))?.published).toBeUndefined();
  },
);
