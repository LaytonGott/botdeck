import { EnvironmentId, ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { BOT_AVATAR_COLORS, BOT_AVATAR_SHAPES } from "../botManifest";
import {
  EMPTY_BOT_FORM_VALUES,
  handlePreview,
  jobFromPreset,
  newBotValues,
  randomBotAvatar,
  roleFromJob,
  ROLE_MAX_LENGTH,
  validateBotForm,
} from "./botFormValues";

const values = {
  ...EMPTY_BOT_FORM_VALUES,
  name: "Café Scout",
  title: "Research assistant",
  modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "test-model" },
  environmentId: EnvironmentId.make("test-env"),
};

describe("handlePreview", () => {
  it.each([
    ["", null],
    ["!?!", null],
    [values.name, "cafe-scout"],
  ] as const)("previews %j as %j", (name, expected) => {
    expect(handlePreview(name)).toBe(expected);
  });
});

describe("validateBotForm", () => {
  it("returns required fields in display order", () => {
    expect(validateBotForm(EMPTY_BOT_FORM_VALUES, [])).toEqual([
      "name-required",
      "title-required",
      "model-required",
      "environment-required",
    ]);
  });

  it.each([
    [{ name: "  " }, "name-required"],
    [{ name: "!@#" }, "name-no-handle"],
    [{ title: " " }, "title-required"],
    [{ modelSelection: null }, "model-required"],
    [{ environmentId: null }, "environment-required"],
  ] as const)("flags %j as %s", (invalid, error) => {
    expect(validateBotForm({ ...values, ...invalid }, [])).toEqual([error]);
  });

  it("checks the normalized handle against bots in the selected environment", () => {
    expect(validateBotForm(values, ["cafe-scout"])).toEqual(["handle-taken"]);
    expect(validateBotForm(values, ["scout"])).toEqual([]);
  });
});

describe("newBotValues", () => {
  it("sends the whole job as description and its first sentence as the role", () => {
    const job = "Keeps my inbox tidy. Drafts replies to anything urgent and flags the rest.";
    expect(newBotValues({ ...values, title: "", description: `  ${job}\n`, rules: "x" })).toEqual({
      ...values,
      title: "Keeps my inbox tidy",
      description: job,
      rules: "",
    });
  });

  it("cuts a long first sentence to the role length at a whole word", () => {
    const job =
      "Watches every pull request on the main repository and summarizes them. Then it waits.";
    const { title, description } = newBotValues({ ...values, description: job });
    expect(description).toBe(job);
    expect(title).toBe("Watches every pull request on the main");
    expect(title.length).toBeLessThanOrEqual(ROLE_MAX_LENGTH);
  });

  it("reads a sentence wrapped across lines and keeps the description's lines", () => {
    const job = "Sorts my\ninbox. Drafts replies.\nFlags the rest.";
    expect(newBotValues({ ...values, description: job })).toMatchObject({
      title: "Sorts my inbox",
      description: job,
    });
  });
});

describe("roleFromJob", () => {
  it.each([
    ["", ""],
    ["Sorts my email", "Sorts my email"],
    ["Sorts my email! Every morning.", "Sorts my email!"],
    ["Is v1.2 ready? Check daily.", "Is v1.2 ready?"],
    ["Sorts my\r\n  inbox. Drafts replies.", "Sorts my inbox"],
    ["First paragraph\n\nSecond paragraph", "First paragraph"],
    ["受信箱を整理します。返信を下書きします。", "受信箱を整理します"],
    ["整理收件箱！再起草回复。", "整理收件箱！"],
    ["a".repeat(60), "a".repeat(ROLE_MAX_LENGTH)],
    [
      `${"Keeps the inbox tidy ".repeat(2)}\nand more. Then rests.`,
      "Keeps the inbox tidy Keeps the inbox",
    ],
  ])("reads %j as %j", (job, role) => {
    expect(roleFromJob(job)).toBe(role);
  });
});

describe("jobFromPreset", () => {
  it("keeps the preset role as the first sentence of the job", () => {
    const job = jobFromPreset({ title: "Finds AI posts", description: "Reports the best ones." });
    expect(job).toBe("Finds AI posts. Reports the best ones.");
    expect(roleFromJob(job)).toBe("Finds AI posts");
    expect(jobFromPreset({ title: "", description: "Only this." })).toBe("Only this.");
  });
});

describe("randomBotAvatar", () => {
  it("picks any of the 13 shapes and the 20 non-Clear colors", () => {
    expect(BOT_AVATAR_SHAPES).toHaveLength(13);
    expect(BOT_AVATAR_COLORS).toHaveLength(21);
    expect(BOT_AVATAR_COLORS.at(-1)).toBe("clear");
    expect(randomBotAvatar(() => 0)).toEqual({
      shape: BOT_AVATAR_SHAPES[0],
      color: BOT_AVATAR_COLORS[0],
    });
    expect(randomBotAvatar(() => 0.9999)).toEqual({
      shape: "play",
      color: BOT_AVATAR_COLORS.at(-2),
    });
  });

  it("never starts a new bot on Clear", () => {
    const steps = BOT_AVATAR_COLORS.length * 4;
    for (let i = 0; i < steps; i++) {
      expect(randomBotAvatar(() => i / steps).color).not.toBe("clear");
    }
  });
});
