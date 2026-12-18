import { describe, expect, it } from "vite-plus/test";
import { brandDiagnosis, brandOptional, brandText } from "./brandText";

describe("web display branding", () => {
  it("replaces each whole product name and preserves surrounding text", () => {
    expect(brandText("T3 Code")).toBe("BotDeck");
    expect(brandText(" T3 Code: restart T3 Code.\n")).toBe(" BotDeck: restart BotDeck.\n");
    const other = "T3 Codex, T3, T3 Connect, XT3 Code, T3 Code_2";
    expect(brandText(other)).toBe(other);
  });

  it("preserves absent and empty messages", () => {
    expect(brandDiagnosis(null)).toBeNull();
    expect(brandOptional(null)).toBeNull();
    expect(brandOptional(undefined)).toBeUndefined();
    expect(brandOptional("")).toBe("");
    expect(brandOptional("T3 Code")).toBe("BotDeck");
  });

  it("brands diagnosis text without changing the original or the troubleshooting link", () => {
    const original = {
      headline: "Restart T3 Code",
      steps: ["Close T3 Code", "Open T3 Code"],
      hops: [{ hop: "server", label: "T3 Code on host", result: "failed" }],
      facts: [["T3 Code version", "T3 Code is outdated"]],
      moreInfoUrl: "https://example.org/help#T3 Code",
    } as const;
    const diagnosis = structuredClone(original);
    expect(brandDiagnosis(diagnosis)).toEqual({
      headline: "Restart BotDeck",
      steps: ["Close BotDeck", "Open BotDeck"],
      hops: [{ hop: "server", label: "BotDeck on host", result: "failed" }],
      facts: [["BotDeck version", "BotDeck is outdated"]],
      moreInfoUrl: original.moreInfoUrl,
    });
    expect(diagnosis).toEqual(original);
  });
});
