import { describe, expect, it } from "vite-plus/test";

import {
  BRAND_LOGO_IDS,
  brandFromName,
  brandFromText,
  brandFromUrl,
  brandLogo,
  connectorIcon,
  connectorLabels,
  friendlySkillName,
  initialsOf,
  skillAppField,
  skillIcon,
} from "./brandLogos";

const NO_OWNER = { name: null, imageUrl: null };

describe("vendored marks", () => {
  it("loads a path for every brand the spec names", () => {
    expect(BRAND_LOGO_IDS).toEqual(
      expect.arrayContaining([
        "github",
        "notion",
        "gmail",
        "googledrive",
        "googlecalendar",
        "slack",
        "linear",
        "figma",
        "supabase",
        "vercel",
        "cloudflare",
        "x",
        "discord",
        "stripe",
        "airtable",
        "jira",
        "asana",
        "dropbox",
        "openai",
        "anthropic",
      ]),
    );
    for (const id of BRAND_LOGO_IDS) {
      expect(brandLogo(id)?.path, id).toMatch(/^[Mm]/);
    }
  });

  it("marks only the black brands as mono", () => {
    expect(brandLogo("github")?.mono).toBe(true);
    expect(brandLogo("x")?.mono).toBe(true);
    expect(brandLogo("anthropic")?.mono).toBe(true);
    expect(brandLogo("slack")?.mono).toBe(false);
    expect(brandLogo("supabase")?.mono).toBe(false);
  });
});

describe("brandFromName", () => {
  it.each([
    ["GitHub", "github"],
    ["github-mcp", "github"],
    ["notion", "notion"],
    ["google-drive", "googledrive"],
    ["GoogleCalendar", "googlecalendar"],
    ["X (Twitter)", "x"],
    ["twitter", "x"],
    ["linear_issues", "linear"],
    ["ChatGPT", "openai"],
  ])("reads %s as %s", (name, id) => {
    expect(brandFromName(name)?.id).toBe(id);
  });

  it("matches whole words only", () => {
    expect(brandFromName("xylophone")).toBeNull();
    expect(brandFromName("linearity")).toBeNull();
    expect(brandFromName("my-files")).toBeNull();
  });
});

describe("brandFromUrl", () => {
  it.each([
    ["https://api.githubcopilot.com/mcp/", "github"],
    ["https://mcp.notion.com/mcp", "notion"],
    ["https://mcp.linear.app/sse", "linear"],
    ["https://www.figma.com/mcp", "figma"],
    ["https://yourteam.atlassian.net/", "jira"],
  ])("reads %s as %s", (url, id) => {
    expect(brandFromUrl(url)?.id).toBe(id);
  });

  it("needs the domain itself, not a look-alike", () => {
    expect(brandFromUrl("https://notgithub.com/mcp")).toBeNull();
    expect(brandFromUrl("not a url")).toBeNull();
    expect(brandFromUrl("ftp://github.com/")).toBeNull();
  });
});

describe("connectorIcon", () => {
  it("tries the name first, then the URL's domain", () => {
    expect(connectorIcon({ name: "Slack", url: "https://mcp.example.com", command: null })).toEqual(
      { kind: "brand", logo: brandLogo("slack") },
    );
    expect(
      connectorIcon({ name: "work", url: "https://mcp.notion.com/mcp", command: null }),
    ).toEqual({ kind: "brand", logo: brandLogo("notion") });
  });

  it("falls back to the icon at the server's own origin for an unknown URL", () => {
    const favicon = (url: string) => connectorIcon({ name: "docs", url, command: null });
    expect(favicon("https://www.Example.com/mcp")).toEqual({
      kind: "favicon",
      src: "https://www.example.com/favicon.ico",
    });
    expect(favicon("https://user:pw@tools.example:8443/mcp?key=1#top")).toEqual({
      kind: "favicon",
      src: "https://tools.example:8443/favicon.ico",
    });
    expect(favicon("http://localhost:3000/sse")).toEqual({
      kind: "favicon",
      src: "http://localhost:3000/favicon.ico",
    });
  });

  it("gives local commands a folder or a terminal", () => {
    expect(
      connectorIcon({
        name: "Files on this computer",
        url: null,
        command: "npx -y @modelcontextprotocol/server-filesystem C:/notes",
      }),
    ).toEqual({ kind: "folder" });
    expect(connectorIcon({ name: "scripts", url: null, command: "node run.js" })).toEqual({
      kind: "terminal",
    });
  });

  it("keeps the folder or terminal for a local command with a brand name", () => {
    expect(
      connectorIcon({ name: "github", url: null, command: "npx -y @acme/github-mcp" }),
    ).toEqual({ kind: "terminal" });
    expect(
      connectorIcon({ name: "notion-files", url: null, command: "node notion-sync.js" }),
    ).toEqual({ kind: "folder" });
  });

  it("is generic when there is nothing to go on", () => {
    expect(connectorIcon({ name: "thing", url: "mailto:a@b.c", command: null })).toEqual({
      kind: "generic",
    });
    expect(connectorIcon({ name: "thing", url: null, command: null })).toEqual({ kind: "generic" });
  });
});

describe("skillIcon", () => {
  const skill = (name: string, description = "", text = "") => ({ name, description, text });

  it("shows the app the frontmatter's app: names", () => {
    const text = "---\nname: weekly-digest\napp: Linear\ndescription: Sums up the week\n---\n";
    expect(skillAppField(text)).toBe("Linear");
    expect(
      skillIcon(skill("weekly-digest", "Sums up the week", text), {
        owner: NO_OWNER,
        madeByOwner: true,
      }),
    ).toEqual({ kind: "brand", logo: brandLogo("linear") });
  });

  it("shows the app the name or description names", () => {
    expect(
      skillIcon(skill("github-pull-requests"), { owner: NO_OWNER, madeByOwner: true }),
    ).toEqual({ kind: "brand", logo: brandLogo("github") });
    expect(
      skillIcon(skill("triage", "Files bugs in Linear."), { owner: NO_OWNER, madeByOwner: true }),
    ).toEqual({ kind: "brand", logo: brandLogo("linear") });
  });

  it("reads brands in a description only as the brand writes them", () => {
    expect(brandFromText("Fits a linear model.")).toBeNull();
    expect(brandFromText("Rates x on a scale.")).toBeNull();
    expect(brandFromText("Drafts posts for Twitter.")?.id).toBe("x");
  });

  it("reads a standalone X in a clear mention of the app", () => {
    expect(brandFromText("Draft posts for X")?.id).toBe("x");
    expect(brandFromText("Replies to X threads.")?.id).toBe("x");
    expect(brandFromText("Sorts X posts by reach.")?.id).toBe("x");
    expect(brandFromText("Find X in the list.")).toBeNull();
    expect(
      skillIcon(skill("social-drafts", "Draft posts for X"), {
        owner: NO_OWNER,
        madeByOwner: false,
      }),
    ).toEqual({ kind: "brand", logo: brandLogo("x") });
  });

  it("shows your picture, else your initials, for a skill you made", () => {
    const grok = skill("grok-link", "Talks to Grok");
    expect(
      skillIcon(grok, {
        owner: { name: "Alex Rivera", imageUrl: "https://example.com/me.png" },
        madeByOwner: true,
      }),
    ).toEqual({ kind: "picture", src: "https://example.com/me.png" });
    expect(
      skillIcon(grok, { owner: { name: "Alex Rivera", imageUrl: null }, madeByOwner: true }),
    ).toEqual({ kind: "initials", initials: "AR" });
    expect(skillIcon(grok, { owner: NO_OWNER, madeByOwner: true })).toEqual({
      kind: "initials",
      initials: null,
    });
  });

  it("is generic for a skill from elsewhere with no app", () => {
    expect(skillIcon(skill("grok-link"), { owner: NO_OWNER, madeByOwner: false })).toEqual({
      kind: "generic",
    });
  });
});

describe("names", () => {
  it("labels connectors in words and keeps names that would collide apart", () => {
    const labels = connectorLabels(["files-on-this-computer", "github", "my-tool", "my_tool"]);
    expect(labels.get("files-on-this-computer")).toBe("Files on this computer");
    expect(labels.get("github")).toBe("GitHub");
    expect(labels.get("my-tool")).toBe("my-tool");
    expect(labels.get("my_tool")).toBe("my_tool");
  });

  it("keeps the named product in a connector label instead of its logo's brand", () => {
    const labels = connectorLabels(["atlassian", "claude-code", "chatgpt", "openai", "twitter"]);
    expect(labels.get("atlassian")).toBe("Atlassian");
    expect(labels.get("claude-code")).toBe("Claude code");
    expect(labels.get("chatgpt")).toBe("ChatGPT");
    expect(labels.get("openai")).toBe("OpenAI");
    expect(labels.get("twitter")).toBe("Twitter");
    expect([...labels.keys()]).toEqual([
      "atlassian",
      "claude-code",
      "chatgpt",
      "openai",
      "twitter",
    ]);
  });

  it("turns a skill's folder name into words", () => {
    expect(friendlySkillName("grok-link")).toBe("Grok link");
    expect(friendlySkillName("github_pull_requests")).toBe("GitHub pull requests");
    expect(friendlySkillName("post-to-x")).toBe("Post to x");
    expect(friendlySkillName("My Skill")).toBe("My Skill");
  });

  it("takes up to two initials", () => {
    expect(initialsOf("Alex Rivera")).toBe("AR");
    expect(initialsOf("alex")).toBe("A");
    expect(initialsOf("Ana Maria Lopez")).toBe("AL");
    expect(initialsOf("  ")).toBeNull();
  });
});
