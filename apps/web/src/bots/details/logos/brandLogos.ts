/**
 * Official brand marks for connectors and app skills, vendored from simple-icons (CC0; see
 * apps/web/src/bots/THIRD_PARTY.md). Pure lookups, so the matching is tested without a page.
 */

const SVG_FILES = import.meta.glob<string>("./*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

export interface BrandLogo {
  readonly id: string;
  readonly brandName: string;
  /** The brand color, as simple-icons lists it. */
  readonly hex: string;
  /** The mark's single path, on a 24 x 24 grid. */
  readonly path: string;
  /** A black or near-black mark, which turns white on a dark tile. */
  readonly mono: boolean;
}

interface BrandEntry {
  readonly id: string;
  readonly brandName: string;
  readonly hex: string;
  /** Words a connector or skill name uses for the brand, in lowercase. */
  readonly names: readonly string[];
  readonly domains: readonly string[];
}

const BRANDS: readonly BrandEntry[] = [
  {
    id: "github",
    brandName: "GitHub",
    hex: "181717",
    names: ["github"],
    domains: ["github.com", "githubcopilot.com"],
  },
  {
    id: "notion",
    brandName: "Notion",
    hex: "000000",
    names: ["notion"],
    domains: ["notion.so", "notion.com"],
  },
  {
    id: "gmail",
    brandName: "Gmail",
    hex: "EA4335",
    names: ["gmail"],
    domains: ["gmail.com", "mail.google.com"],
  },
  {
    id: "googledrive",
    brandName: "Google Drive",
    hex: "4285F4",
    names: ["google drive", "gdrive"],
    domains: ["drive.google.com"],
  },
  {
    id: "googlecalendar",
    brandName: "Google Calendar",
    hex: "4285F4",
    names: ["google calendar", "gcal"],
    domains: ["calendar.google.com"],
  },
  { id: "slack", brandName: "Slack", hex: "4A154B", names: ["slack"], domains: ["slack.com"] },
  { id: "linear", brandName: "Linear", hex: "5E6AD2", names: ["linear"], domains: ["linear.app"] },
  { id: "figma", brandName: "Figma", hex: "F24E1E", names: ["figma"], domains: ["figma.com"] },
  {
    id: "supabase",
    brandName: "Supabase",
    hex: "3FCF8E",
    names: ["supabase"],
    domains: ["supabase.com", "supabase.co"],
  },
  { id: "vercel", brandName: "Vercel", hex: "000000", names: ["vercel"], domains: ["vercel.com"] },
  {
    id: "cloudflare",
    brandName: "Cloudflare",
    hex: "F38020",
    names: ["cloudflare"],
    domains: ["cloudflare.com"],
  },
  {
    id: "x",
    brandName: "X",
    hex: "000000",
    names: ["x", "twitter"],
    domains: ["x.com", "twitter.com"],
  },
  {
    id: "discord",
    brandName: "Discord",
    hex: "5865F2",
    names: ["discord"],
    domains: ["discord.com"],
  },
  { id: "stripe", brandName: "Stripe", hex: "635BFF", names: ["stripe"], domains: ["stripe.com"] },
  {
    id: "airtable",
    brandName: "Airtable",
    hex: "18BFFF",
    names: ["airtable"],
    domains: ["airtable.com"],
  },
  {
    id: "jira",
    brandName: "Jira",
    hex: "0052CC",
    names: ["jira", "atlassian"],
    domains: ["atlassian.com", "atlassian.net"],
  },
  { id: "asana", brandName: "Asana", hex: "F06A6A", names: ["asana"], domains: ["asana.com"] },
  {
    id: "dropbox",
    brandName: "Dropbox",
    hex: "0061FF",
    names: ["dropbox"],
    domains: ["dropbox.com"],
  },
  {
    id: "openai",
    brandName: "OpenAI",
    hex: "412991",
    names: ["openai", "chatgpt"],
    domains: ["openai.com", "chatgpt.com"],
  },
  {
    id: "anthropic",
    brandName: "Anthropic",
    hex: "191919",
    names: ["anthropic", "claude"],
    domains: ["anthropic.com", "claude.ai", "claude.com"],
  },
];

function svgPath(svg: string | undefined): string {
  return /\sd="([^"]+)"/.exec(svg ?? "")?.[1] ?? "";
}

/** Black and near-black marks: every channel under 0x30. */
function isMono(hex: string): boolean {
  return [0, 2, 4].every((start) => Number.parseInt(hex.slice(start, start + 2), 16) < 0x30);
}

const LOGOS: ReadonlyMap<string, BrandLogo> = new Map(
  BRANDS.map((brand) => [
    brand.id,
    {
      id: brand.id,
      brandName: brand.brandName,
      hex: brand.hex,
      path: svgPath(SVG_FILES[`./${brand.id}.svg`]),
      mono: isMono(brand.hex),
    },
  ]),
);

/** Every vendored mark, by its simple-icons slug. */
export function brandLogo(id: string): BrandLogo | null {
  return LOGOS.get(id) ?? null;
}

export const BRAND_LOGO_IDS: readonly string[] = BRANDS.map((brand) => brand.id);

function words(text: string): string[] {
  return text
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** Whether `alias` reads in `tokens` as a run of whole words: "google drive", "GoogleDrive", "ChatGPT". */
function hasAlias(tokens: readonly string[], alias: string): boolean {
  const joined = alias.replaceAll(" ", "");
  return tokens.some((_, start) => {
    let run = "";
    for (const token of tokens.slice(start)) {
      run += token;
      if (run === joined) return true;
      if (run.length >= joined.length) return false;
    }
    return false;
  });
}

/** The brand a name means: "GitHub", "github-mcp", "google-drive" or "X (Twitter)". */
export function brandFromName(name: string): BrandLogo | null {
  const tokens = words(name);
  const brand = BRANDS.find((entry) => entry.names.some((alias) => hasAlias(tokens, alias)));
  return brand ? brandLogo(brand.id) : null;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * "X" read as the app, not a letter: a capital X standing alone after a word that points at a
 * place ("Draft posts for X", "share on X") or before what lives there ("X posts", "X threads").
 */
const X_MENTION =
  /(?:\b(?:on|to|for|from|via|in|into|across|with)\s+X(?![A-Za-z0-9])|(?<![A-Za-z0-9])X\s+(?:posts?|threads?|accounts?|replies|timeline|feed|DMs?|followers)\b)/;

/**
 * The brand a sentence names, written as the brand writes it ("Posts to Linear", not "linear
 * search"). "X" counts only in a clear mention of the app (`X_MENTION`), never as a lone letter.
 */
export function brandFromText(text: string): BrandLogo | null {
  const brand = BRANDS.find((entry) =>
    entry.id === "x"
      ? X_MENTION.test(text) || /(^|[^A-Za-z0-9])Twitter(?![A-Za-z0-9])/.test(text)
      : new RegExp(`(^|[^A-Za-z0-9])${escapeRegExp(entry.brandName)}(?![A-Za-z0-9])`).test(text),
  );
  return brand ? brandLogo(brand.id) : null;
}

function httpUrl(url: string): URL | null {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return parsed.hostname ? parsed : null;
  } catch {
    return null;
  }
}

/** The host of an http(s) URL for matching brands, without a leading "www."; null otherwise. */
function brandHost(url: string): string | null {
  return (
    httpUrl(url)
      ?.hostname.toLowerCase()
      .replace(/^www\./, "") ?? null
  );
}

/**
 * The site's own icon: /favicon.ico at the URL's origin, keeping its scheme, "www." and port,
 * and leaving out any credentials, path and query.
 */
function faviconUrl(url: string): string | null {
  const parsed = httpUrl(url);
  return parsed === null ? null : `${parsed.origin}/favicon.ico`;
}

/** The brand whose domain serves `url`, its subdomains included ("mcp.notion.com"). */
export function brandFromUrl(url: string): BrandLogo | null {
  const host = brandHost(url);
  if (host === null) return null;
  const brand = BRANDS.find((entry) =>
    entry.domains.some((domain) => host === domain || host.endsWith(`.${domain}`)),
  );
  return brand ? brandLogo(brand.id) : null;
}

/** What a connector's tile shows, in the order it is tried. */
export type ConnectorIcon =
  | { readonly kind: "brand"; readonly logo: BrandLogo }
  | { readonly kind: "favicon"; readonly src: string }
  | { readonly kind: "folder" }
  | { readonly kind: "terminal" }
  | { readonly kind: "generic" };

/**
 * A connector's icon. A local command gets a folder when it serves files, else a terminal, even
 * when its name names an app. Any other connector gets its brand by name, then by its URL's
 * domain, then that site's own icon (the tile falls back to the generic icon when it does not
 * load).
 */
export function connectorIcon(connector: {
  readonly name: string;
  readonly url: string | null;
  readonly command: string | null;
}): ConnectorIcon {
  if (connector.command !== null) {
    const local = words(`${connector.name} ${connector.command}`);
    return local.some((word) => word === "filesystem" || word === "files" || word === "fs")
      ? { kind: "folder" }
      : { kind: "terminal" };
  }
  const byName = brandFromName(connector.name);
  if (byName) return { kind: "brand", logo: byName };
  if (connector.url !== null) {
    const byUrl = brandFromUrl(connector.url);
    if (byUrl) return { kind: "brand", logo: byUrl };
    const src = faviconUrl(connector.url);
    return src === null ? { kind: "generic" } : { kind: "favicon", src };
  }
  return { kind: "generic" };
}

/** The `app:` a SKILL.md's frontmatter names, if any. */
export function skillAppField(text: string): string | null {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (lines[0]?.trim() !== "---") return null;
  for (const line of lines.slice(1)) {
    if (line.trim() === "---") return null;
    const match = /^app:\s*(.*)$/.exec(line);
    if (match) return match[1]!.trim().replace(/^["']|["']$/g, "") || null;
  }
  return null;
}

/** Who made the skills on this page, for the skills tied to no app. */
export interface SkillOwner {
  readonly name: string | null;
  readonly imageUrl: string | null;
}

export type SkillIcon =
  | { readonly kind: "brand"; readonly logo: BrandLogo }
  | { readonly kind: "picture"; readonly src: string }
  | { readonly kind: "initials"; readonly initials: string | null }
  | { readonly kind: "generic" };

/** Up to two capitals from a name: "Alex Rivera" is "AR", "alex" is "A". */
export function initialsOf(name: string | null): string | null {
  const letters = (name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => Array.from(part)[0]!.toUpperCase());
  if (letters.length === 0) return null;
  return letters.length === 1 ? letters[0]! : `${letters[0]}${letters.at(-1)}`;
}

/**
 * A skill's icon: the app its frontmatter's `app:`, name or description names; else, for a skill
 * the owner made, their picture or initials. A skill added from elsewhere (GitHub) with no app
 * gets the generic icon.
 */
export function skillIcon(
  skill: { readonly name: string; readonly description: string; readonly text: string },
  { owner, madeByOwner }: { readonly owner: SkillOwner; readonly madeByOwner: boolean },
): SkillIcon {
  const app = skillAppField(skill.text);
  const logo =
    (app === null ? null : brandFromName(app)) ??
    brandFromName(skill.name) ??
    brandFromText(skill.description);
  if (logo) return { kind: "brand", logo };
  if (!madeByOwner) return { kind: "generic" };
  if (owner.imageUrl) return { kind: "picture", src: owner.imageUrl };
  return { kind: "initials", initials: initialsOf(owner.name) };
}

// Spelling for product words in keys. Aliases keep their own product: "chatgpt" is never "OpenAI".
const PRODUCT_CASING: ReadonlyMap<string, string> = new Map([
  ...BRANDS.filter((brand) => brand.brandName.length > 1 && !brand.brandName.includes(" ")).map(
    (brand) => [brand.brandName.toLowerCase(), brand.brandName] as const,
  ),
  ["chatgpt", "ChatGPT"],
  ["claude", "Claude"],
  ["atlassian", "Atlassian"],
  ["twitter", "Twitter"],
]);

/**
 * "grok-link" reads "Grok link" and "github-pull-requests" reads "GitHub pull requests"; a name
 * with capitals or spaces stays as written. Connector keys read the same way.
 */
export function friendlySkillName(name: string): string {
  if (/[A-Z\s]/.test(name)) return name;
  const spaced = name
    .split(/[-_]+/)
    .filter(Boolean)
    .map((word) => PRODUCT_CASING.get(word) ?? word)
    .join(" ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

/**
 * Each connector key's label: the key read as words ("files-on-this-computer" is "Files on this
 * computer"). Keys that would read the same ("my-tool" and "my_tool") keep their own spelling so
 * the rows stay apart.
 */
export function connectorLabels(keys: readonly string[]): ReadonlyMap<string, string> {
  const friendly = new Map(keys.map((key) => [key, friendlySkillName(key)] as const));
  const counts = new Map<string, number>();
  for (const label of friendly.values()) counts.set(label, (counts.get(label) ?? 0) + 1);
  return new Map(
    keys.map((key) => {
      const label = friendly.get(key)!;
      return [key, counts.get(label)! > 1 ? key : label] as const;
    }),
  );
}
