/** A pasted GitHub link to a repository, or to a folder or file inside it. */
export interface GitHubSkillUrl {
  readonly owner: string;
  readonly repo: string;
  /**
   * What follows `/tree/` or `/blob/`: the ref and then the path, which GitHub links cannot tell
   * apart when the ref holds a slash. Null for a link to the repository itself.
   */
  readonly refAndPath: readonly string[] | null;
  /** The link named a file (`/blob/`), so its folder is meant. */
  readonly isFile: boolean;
}

const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO = /^[A-Za-z0-9._-]{1,100}$/;

function cleanSegment(segment: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return null;
  }
  if (decoded === "" || decoded === "." || decoded === "..") return null;
  if (/[\\\0:]/.test(decoded)) return null;
  return decoded;
}

/** Reads `github.com/<owner>/<repo>` and `.../tree|blob/<ref>/<path>` links; null for anything else. */
export function parseGitHubSkillUrl(input: string): GitHubSkillUrl | null {
  let text = input.trim();
  if (text === "") return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.port) return null;
  const host = url.hostname.toLowerCase();
  if (host !== "github.com" && host !== "www.github.com") return null;
  const segments = url.pathname.split("/").filter((segment) => segment !== "");
  const [owner, rawRepo, kind, ...rest] = segments;
  if (owner === undefined || rawRepo === undefined) return null;
  const repo = rawRepo.replace(/\.git$/i, "");
  if (!OWNER.test(owner) || !REPO.test(repo) || repo === "." || repo === "..") return null;
  if (kind === undefined) return { owner, repo, refAndPath: null, isFile: false };
  if ((kind !== "tree" && kind !== "blob") || rest.length === 0) return null;
  const cleaned = rest.map(cleanSegment);
  if (cleaned.some((segment) => segment === null)) return null;
  return { owner, repo, refAndPath: cleaned as string[], isFile: kind === "blob" };
}

/**
 * The folder a link points at, once the repository's default branch and its head commit are known.
 * Only the default branch (by name, or by a prefix of its head commit) is supported, since the clone
 * checks out that branch. Null when the link names another ref.
 */
export function folderInDefaultBranch(
  link: GitHubSkillUrl,
  defaultBranch: string,
  headSha: string,
): string | null {
  if (link.refAndPath === null) return "";
  const branch = defaultBranch.split("/");
  const segments = link.refAndPath;
  let path: readonly string[] | null = null;
  if (branch.every((segment, index) => segments[index] === segment)) {
    path = segments.slice(branch.length);
  } else {
    const first = segments[0]!.toLowerCase();
    if (/^[0-9a-f]{7,40}$/.test(first) && headSha.toLowerCase().startsWith(first)) {
      path = segments.slice(1);
    }
  }
  if (path === null) return null;
  const folder = link.isFile ? path.slice(0, -1) : path;
  return folder.join("/");
}
