import { describe, expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";

import { render } from "../../../../test/render";
import type { BotSkill } from "./botSkills";
import { BuiltInSkillsDialog } from "./SkillDialogs";

const SCREENSHOTS = "../../../../../../.t3/screenshots/bot-u4ms";

const BUILT_IN: BotSkill[] = [
  {
    name: "bot-protocol",
    description:
      'Use when sending a message to another bot, when a message starts with "Message from 🤖", when a turn starts with "[Routine:", or when you need Layton\'s decision.',
    text: "",
  },
  {
    name: "make-template",
    description: "Prepare a private BotDeck template draft on a Create a copy request.",
    text: "",
  },
];

async function screenshotBothThemes(name: string) {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  try {
    for (const theme of ["light", "dark"]) {
      root.classList.toggle("dark", theme === "dark");
      await Promise.all(document.getAnimations().map((animation) => animation.finished));
      await page.screenshot({ path: `${SCREENSHOTS}/${name}-${theme}.png` });
    }
  } finally {
    root.classList.toggle("dark", wasDark);
  }
}

function row(name: string): string {
  return document.querySelector(`[data-testid='built-in-skill-${name}']`)?.textContent ?? "";
}

describe("BuiltInSkillsDialog", () => {
  it("describes each built-in skill in plain words, never its agent trigger text", async () => {
    await page.viewport(1277, 736);
    await using _screen = await render(
      <BuiltInSkillsDialog open skills={BUILT_IN} onClose={() => undefined} />,
    );

    await expect.element(page.getByTestId("built-in-skills")).toBeVisible();
    expect(row("bot-protocol")).toBe(
      "Bot protocolLets this bot message your other bots, run its routines, and ask you when it needs a decision.",
    );
    expect(row("make-template")).toBe(
      "Make templateWhen you choose Create a copy, this bot prepares a template you can review before sharing.",
    );
    const listed = page.getByTestId("built-in-skills").element().textContent ?? "";
    for (const skill of BUILT_IN) expect(listed).not.toContain(skill.description);
    expect(listed).not.toContain("[Routine:");
    await screenshotBothThemes("built-in-skills-plain");
  });

  it("shows only the name of a built-in skill it has no summary for", async () => {
    await using _screen = await render(
      <BuiltInSkillsDialog
        open
        skills={[
          { name: "new-protocol", description: "Use when a turn starts with [X:", text: "" },
        ]}
        onClose={() => undefined}
      />,
    );

    await expect.element(page.getByTestId("built-in-skills")).toBeVisible();
    expect(row("new-protocol")).toBe("New protocol");
  });
});
