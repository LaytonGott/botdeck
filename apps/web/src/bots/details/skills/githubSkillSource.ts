/**
 * Fetches a GitHub skill for review: the pinned commit, file modes and blob ids from GitHub's API,
 * the file contents from a clone in the bots folder's cache, each checked against its pinned blob.
 * Nothing from the repository is ever run; the clone is plain `git clone` on the server and the
 * files are only read as text.
 */

import { sha1 } from "@noble/hashes/legacy.js";
import { bytesToHex, concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";

import { folderInDefaultBranch, type GitHubSkillUrl } from "./githubSkillUrl";
import {
  isSafeSkillPath,
  lfsRulesFrom,
  type LfsRule,
  MAX_SKILL_FILES,
  MAX_SKILL_BYTES,
  needsRead,
  type SkillBlockCode,
  type SkillIssue,
  type SkillReadResult,
  type SkillSourceEntry,
} from "./skillChecks";
import { skillCachePath } from "./skillInstall";

export type FileReadResult =
  | {
      readonly ok: true;
      readonly exists: boolean;
      readonly text: string;
      /** Reached through a link out of the folder it was read from. */
      readonly readOnly?: boolean;
    }
  | { readonly ok: false; readonly reason: "binary" | "too-large" | "unreadable" };

export interface SkillSourceDeps {
  /** GET from api.github.com; null on any failure, with the HTTP status when there was one. */
  readonly fetchGitHub: (
    path: string,
  ) => Promise<{ ok: true; json: unknown } | { ok: false; status: number | null }>;
  /** Plain `git clone` into `destinationPath`; an error message on failure. */
  readonly clone: (remoteUrl: string, destinationPath: string) => Promise<string | null>;
  /** Reads a file by absolute path. */
  readonly readFile: (absolutePath: string) => Promise<FileReadResult>;
}

export type SkillSourceError =
  | { readonly code: "not-found" }
  | { readonly code: "moved"; readonly to: string }
  | { readonly code: "rate-limited" }
  | { readonly code: "github-failed" }
  | { readonly code: "other-branch" }
  | { readonly code: "tree-too-large" }
  | { readonly code: "clone-failed"; readonly detail: string }
  | { readonly code: "changed" }
  | { readonly code: "no-skills" };

export interface FoundSkill {
  /** Repository folder holding SKILL.md ("" for the root). */
  readonly folder: string;
  readonly entries: readonly SkillSourceEntry[];
  /** Git blob id of each file, by its path in the skill folder; every read is checked against it. */
  readonly blobs: ReadonlyMap<string, string>;
  /** Blocks from the repository around the skill, found before anything is read. */
  readonly blocks: readonly SkillIssue<SkillBlockCode>[];
}

export interface SkillSource {
  readonly owner: string;
  readonly repo: string;
  readonly sha: string;
  readonly cacheDir: string;
  readonly skills: readonly FoundSkill[];
  readonly lfsRules: readonly LfsRule[];
}

export interface TreeEntry {
  readonly path: string;
  readonly mode: string;
  readonly type: string;
  readonly size: number;
  readonly sha: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function failure(status: number | null): SkillSourceError {
  if (status === 404) return { code: "not-found" };
  if (status === 403 || status === 429) return { code: "rate-limited" };
  return { code: "github-failed" };
}

function treeEntries(json: unknown): { entries: TreeEntry[]; truncated: boolean } | null {
  if (!isRecord(json) || !Array.isArray(json.tree)) return null;
  const entries = json.tree.flatMap((item): TreeEntry[] => {
    if (!isRecord(item) || typeof item.path !== "string" || typeof item.mode !== "string")
      return [];
    return [
      {
        path: item.path,
        mode: item.mode,
        type: typeof item.type === "string" ? item.type : "",
        size: typeof item.size === "number" ? item.size : 0,
        sha: typeof item.sha === "string" ? item.sha.toLowerCase() : "",
      },
    ];
  });
  return { entries, truncated: json.truncated === true };
}

function entryKind(entry: TreeEntry): SkillSourceEntry["kind"] | null {
  if (entry.mode === "120000") return "symlink";
  if (entry.mode === "160000" || entry.type === "commit") return "submodule";
  if (entry.type === "blob") return "file";
  return null;
}

function parentOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

function joinPath(directory: string, path: string): string {
  return `${directory}/${path}`;
}

function issue(code: SkillBlockCode, detail: string): SkillIssue<SkillBlockCode> {
  return { code, file: null, line: null, detail };
}

/**
 * Repository paths that would stand in for the skill's folder, or a file in it, on a disk that
 * ignores case, as on Windows and macOS: reading or copying the skill could then take their bytes.
 */
function folderBlocks(tree: readonly TreeEntry[], folder: string): SkillIssue<SkillBlockCode>[] {
  if (folder === "") return [];
  if (!isSafeSkillPath(folder)) return [issue("unsafe-path", folder)];
  const parts = folder.split("/");
  const ancestors = new Set(parts.map((_, index) => parts.slice(0, index + 1).join("/")));
  const lowerAncestors = new Set([...ancestors].map((path) => path.toLowerCase()));
  const lowerPrefix = `${folder.toLowerCase()}/`;
  const blocks: SkillIssue<SkillBlockCode>[] = [];
  for (const entry of tree) {
    const lower = entry.path.toLowerCase();
    const isOwnFolder = ancestors.has(entry.path) && entry.type === "tree";
    const aliasesFolder = lowerAncestors.has(lower) && !isOwnFolder;
    const aliasesFile = lower.startsWith(lowerPrefix) && !entry.path.startsWith(`${folder}/`);
    if (aliasesFolder || aliasesFile) {
      blocks.push(issue(entry.mode === "120000" ? "symlink" : "case-collision", entry.path));
    }
  }
  return blocks;
}

/**
 * Every folder under `folder` holding a SKILL.md, with the entries below it. A skill folder inside
 * another is a skill of its own: it is left out of its parent, so only the reviewed SKILL.md is
 * ever copied.
 */
function findSkills(tree: readonly TreeEntry[], folder: string): FoundSkill[] {
  const inFolder = (path: string) =>
    folder === "" || path === folder || path.startsWith(`${folder}/`);
  const manifests = tree
    .filter((entry) => entry.type === "blob" && entry.mode !== "120000")
    .filter((entry) => entry.path === "SKILL.md" || entry.path.endsWith("/SKILL.md"))
    .map((entry) => parentOf(entry.path));
  const skillFolders = manifests
    .filter(inFolder)
    .toSorted((left, right) => left.localeCompare(right));
  return skillFolders.map((skillFolder) => {
    const prefix = skillFolder === "" ? "" : `${skillFolder}/`;
    const nested = manifests
      .filter((other) => other !== skillFolder && other.startsWith(prefix))
      .map((other) => `${other}/`);
    const entries: SkillSourceEntry[] = [];
    const blobs = new Map<string, string>();
    for (const entry of tree) {
      if (!entry.path.startsWith(prefix)) continue;
      if (nested.some((inner) => entry.path.startsWith(inner))) continue;
      const kind = entryKind(entry);
      if (kind === null) continue;
      const path = entry.path.slice(prefix.length);
      entries.push({ path, kind, size: entry.size });
      if (kind === "file" && /^[0-9a-f]{40}$/.test(entry.sha)) blobs.set(path, entry.sha);
    }
    return { folder: skillFolder, entries, blobs, blocks: folderBlocks(tree, skillFolder) };
  });
}

function gitBlobId(bytes: Uint8Array): string {
  return bytesToHex(
    sha1(concatBytes(utf8ToBytes(`blob ${bytes.length}`), new Uint8Array([0]), bytes)),
  );
}

function blobBytes(json: unknown): Uint8Array | null {
  if (!isRecord(json) || json.encoding !== "base64" || typeof json.content !== "string")
    return null;
  try {
    return Uint8Array.from(atob(json.content.replace(/\s/g, "")), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

/**
 * Reads one file of the pinned commit. The cached checkout is used when its bytes hash to the blob
 * GitHub listed (allowing for CRLF line endings git may add on checkout); otherwise the blob itself
 * is fetched from GitHub and checked, so an edited cache never passes as the pinned commit. A
 * binary cached file is checked the same way: Git LFS may have swapped a pointer for its contents.
 */
async function readPinned(
  deps: SkillSourceDeps,
  source: Pick<SkillSource, "owner" | "repo" | "cacheDir">,
  repoPath: string,
  blob: string,
): Promise<SkillReadResult> {
  const read = await deps.readFile(joinPath(source.cacheDir, repoPath));
  if (read.ok && read.exists) {
    for (const text of new Set([read.text, read.text.replace(/\r\n/g, "\n")])) {
      if (gitBlobId(utf8ToBytes(text)) === blob) return { ok: true, text };
    }
  }
  const fetched = await deps.fetchGitHub(
    `${repoApiPath(source.owner, source.repo)}/git/blobs/${blob}`,
  );
  const bytes = fetched.ok ? blobBytes(fetched.json) : null;
  if (bytes === null || gitBlobId(bytes) !== blob) return { ok: false, reason: "unreadable" };
  if (bytes.includes(0)) return { ok: false, reason: "binary" };
  try {
    return {
      ok: true,
      text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    };
  } catch {
    return { ok: false, reason: "binary" };
  }
}

function repoApiPath(owner: string, repo: string): string {
  return `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}

/** Whether a `.gitattributes` at `path` applies to files of the skill in `folder`. */
function attributesApply(path: string, folder: string): boolean {
  const at = parentOf(path);
  return (
    at === "" ||
    folder === "" ||
    folder === at ||
    folder.startsWith(`${at}/`) ||
    at.startsWith(`${folder}/`)
  );
}

/** The commit the clone's HEAD points at, read from `.git` without running git. */
async function cloneHead(deps: SkillSourceDeps, cacheDir: string): Promise<string | null> {
  const head = await deps.readFile(joinPath(cacheDir, ".git/HEAD"));
  if (!head.ok || !head.exists) return null;
  const text = head.text.trim();
  if (/^[0-9a-f]{40}$/i.test(text)) return text.toLowerCase();
  const ref = text.match(/^ref:\s*(refs\/\S+)$/)?.[1];
  if (!ref) return null;
  const loose = await deps.readFile(joinPath(cacheDir, `.git/${ref}`));
  if (loose.ok && loose.exists && /^[0-9a-f]{40}$/i.test(loose.text.trim())) {
    return loose.text.trim().toLowerCase();
  }
  const packed = await deps.readFile(joinPath(cacheDir, ".git/packed-refs"));
  if (!packed.ok || !packed.exists) return null;
  for (const line of packed.text.split(/\r?\n/)) {
    const [sha, name] = line.trim().split(/\s+/);
    if (name === ref && sha && /^[0-9a-f]{40}$/i.test(sha)) return sha.toLowerCase();
  }
  return null;
}

/** The repository's real owner, name and default branch, as GitHub reports them. */
function repositoryInfo(json: unknown): { owner: string; repo: string; branch: string } | null {
  if (!isRecord(json) || !isRecord(json.owner)) return null;
  const { login } = json.owner;
  const { name, default_branch: branch } = json;
  if (typeof login !== "string" || typeof name !== "string" || typeof branch !== "string") {
    return null;
  }
  return { owner: login, repo: name, branch };
}

/**
 * Pins the link to the default branch's head commit, clones it into the cache (or reuses an earlier
 * clone of that commit) and lists the skills below the linked folder.
 */
export async function loadSkillSource(
  deps: SkillSourceDeps,
  link: GitHubSkillUrl,
  botsFolder: string,
): Promise<{ ok: true; source: SkillSource } | { ok: false; error: SkillSourceError }> {
  const info = await deps.fetchGitHub(repoApiPath(link.owner, link.repo));
  if (!info.ok) return { ok: false, error: failure(info.status) };
  const repository = repositoryInfo(info.json);
  if (repository === null) return { ok: false, error: { code: "github-failed" } };
  // GitHub follows a transferred or renamed repository to its new home. Trust and the label belong
  // to the owner it is under now, so a link to the old name is refused rather than trusted.
  if (
    repository.owner.toLowerCase() !== link.owner.toLowerCase() ||
    repository.repo.toLowerCase() !== link.repo.toLowerCase()
  ) {
    return { ok: false, error: { code: "moved", to: `${repository.owner}/${repository.repo}` } };
  }
  const { owner, repo, branch: defaultBranch } = repository;
  const repoPath = repoApiPath(owner, repo);
  const branchRef = await deps.fetchGitHub(
    `${repoPath}/git/ref/heads/${defaultBranch.split("/").map(encodeURIComponent).join("/")}`,
  );
  if (!branchRef.ok) return { ok: false, error: failure(branchRef.status) };
  const object = isRecord(branchRef.json) ? branchRef.json.object : null;
  const sha = isRecord(object) && typeof object.sha === "string" ? object.sha.toLowerCase() : null;
  if (sha === null || !/^[0-9a-f]{40}$/.test(sha))
    return { ok: false, error: { code: "github-failed" } };

  const folder = folderInDefaultBranch(link, defaultBranch, sha);
  if (folder === null) return { ok: false, error: { code: "other-branch" } };

  const treeResult = await deps.fetchGitHub(`${repoPath}/git/trees/${sha}?recursive=1`);
  if (!treeResult.ok) return { ok: false, error: failure(treeResult.status) };
  const tree = treeEntries(treeResult.json);
  if (tree === null) return { ok: false, error: { code: "github-failed" } };
  if (tree.truncated) return { ok: false, error: { code: "tree-too-large" } };
  const found = findSkills(tree.entries, folder);
  if (found.length === 0) return { ok: false, error: { code: "no-skills" } };

  const cacheDir = skillCachePath(botsFolder, owner, repo, sha);
  if ((await cloneHead(deps, cacheDir)) === null) {
    const failed = await deps.clone(`https://github.com/${owner}/${repo}.git`, cacheDir);
    if (failed !== null) return { ok: false, error: { code: "clone-failed", detail: failed } };
  }
  if ((await cloneHead(deps, cacheDir)) !== sha) return { ok: false, error: { code: "changed" } };

  // `.gitattributes` above or inside any listed skill can mark files as Git LFS. Only regular files
  // are read; a link or anything else blocks the skills it would apply to, unread.
  const lfsRules: LfsRule[] = [];
  const attributeBlocks = new Map<string, SkillIssue<SkillBlockCode>[]>();
  const blockSkills = (path: string, code: SkillBlockCode) => {
    for (const skill of found) {
      if (!attributesApply(path, skill.folder)) continue;
      attributeBlocks.set(skill.folder, [
        ...(attributeBlocks.get(skill.folder) ?? []),
        issue(code, path),
      ]);
    }
  };
  for (const entry of tree.entries) {
    if (entry.path !== ".gitattributes" && !entry.path.endsWith("/.gitattributes")) continue;
    if (!found.some((skill) => attributesApply(entry.path, skill.folder))) continue;
    const regular =
      entry.type === "blob" &&
      (entry.mode === "100644" || entry.mode === "100755") &&
      isSafeSkillPath(entry.path) &&
      /^[0-9a-f]{40}$/.test(entry.sha);
    if (!regular) {
      blockSkills(entry.path, entry.mode === "120000" ? "symlink" : "unsafe-path");
      continue;
    }
    const read = await readPinned(deps, { owner, repo, cacheDir }, entry.path, entry.sha);
    if (!read.ok) {
      blockSkills(entry.path, "unreadable");
      continue;
    }
    lfsRules.push(...lfsRulesFrom(read.text, parentOf(entry.path)));
  }
  const skills = found.map((skill) => ({
    ...skill,
    blocks: [...skill.blocks, ...(attributeBlocks.get(skill.folder) ?? [])],
  }));

  return { ok: true, source: { owner, repo, sha, cacheDir, skills, lfsRules } };
}

/**
 * Reads the files of one skill that the review needs, a few at a time, each checked against its
 * pinned blob. Nothing is read for a skill the repository around it already blocks.
 */
export async function readSkillFiles(
  deps: SkillSourceDeps,
  source: SkillSource,
  skill: FoundSkill,
): Promise<Map<string, SkillReadResult>> {
  const reads = new Map<string, SkillReadResult>();
  if (skill.blocks.length > 0) return reads;
  const total = skill.entries.reduce((sum, entry) => sum + entry.size, 0);
  // Over the limits the skill is blocked anyway; reading it all would only cost time.
  if (skill.entries.length > MAX_SKILL_FILES || total > MAX_SKILL_BYTES) return reads;
  const wanted = skill.entries.filter((entry) => needsRead(entry) && isSafeSkillPath(entry.path));
  for (let offset = 0; offset < wanted.length; offset += 8) {
    await Promise.all(
      wanted.slice(offset, offset + 8).map(async (entry) => {
        const blob = skill.blobs.get(entry.path);
        const repoPath = skill.folder === "" ? entry.path : `${skill.folder}/${entry.path}`;
        reads.set(
          entry.path,
          blob === undefined
            ? { ok: false, reason: "unreadable" }
            : await readPinned(deps, source, repoPath, blob),
        );
      }),
    );
  }
  return reads;
}
