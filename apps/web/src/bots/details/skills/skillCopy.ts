import type { useGT } from "gt-react";

import type { SkillActionResult } from "./githubSkillActions";
import type { SkillSourceError } from "./githubSkillSource";
import type { SkillBlockCode, SkillDropReason, SkillWarningCode } from "./skillChecks";

type GT = ReturnType<typeof useGT>;

export function sourceErrorText(gt: GT, error: SkillSourceError | { code: "bad-url" }): string {
  switch (error.code) {
    case "bad-url":
      return gt`Paste a GitHub link like github.com/owner/repo, or a link to a skill folder.`;
    case "not-found":
      return gt`GitHub has no public repository at this link.`;
    case "moved":
      return gt`This repository has moved to ${{ repo: error.to }}. Paste its new link to check it there.`;
    case "rate-limited":
      return gt`GitHub is limiting requests right now. Try again in a few minutes.`;
    case "github-failed":
      return gt`Could not reach GitHub. Check the connection and try again.`;
    case "other-branch":
      return gt`Only skills on the repository's default branch can be added for now.`;
    case "tree-too-large":
      return gt`This repository is too large to check.`;
    case "clone-failed":
      return gt`Could not copy the repository: ${{ detail: error.detail }}`;
    case "changed":
      return gt`The repository changed while it was copied. Try again.`;
    case "no-skills":
      return gt`No skills here. A skill is a folder with a SKILL.md file in it.`;
  }
}

export function blockText(gt: GT, code: SkillBlockCode): string {
  switch (code) {
    case "symlink":
      return gt`Link to another file`;
    case "submodule":
      return gt`Git submodule`;
    case "lfs":
      return gt`Git LFS file`;
    case "unsafe-path":
      return gt`Unsafe file path`;
    case "binary":
      return gt`Binary or program file`;
    case "invisible-text":
      return gt`Hidden characters`;
    case "file-too-large":
      return gt`File over 200 KB`;
    case "skill-too-large":
      return gt`Skill over 2 MB`;
    case "too-many-files":
      return gt`More than 200 files`;
    case "no-skill-md":
      return gt`No SKILL.md`;
    case "no-name":
      return gt`SKILL.md has no name`;
    case "bad-name":
      return gt`The name must be lowercase letters, digits and dashes`;
    case "unreadable":
      return gt`Could not be read`;
    case "case-collision":
      return gt`Same path as another file when case is ignored`;
    case "nested-skill-md":
      return gt`Another SKILL.md inside the skill`;
  }
}

export function warningText(gt: GT, code: SkillWarningCode): string {
  switch (code) {
    case "html-comment":
      return gt`HTML comment, hidden when the file is shown`;
    case "encoded-blob":
      return gt`Long encoded text`;
    case "risky-command":
      return gt`Risky command`;
    case "secret":
      return gt`Mentions keys or secret files`;
    case "outside-link":
      return gt`Link outside GitHub and the provider's docs`;
    case "remote-image":
      return gt`Image loaded from the web`;
  }
}

export function dropText(gt: GT, reason: SkillDropReason): string {
  switch (reason) {
    case "script":
      return gt`Script or other file, left out`;
    case "image":
      return gt`Image, can't be copied yet`;
  }
}

export function actionErrorText(
  gt: GT,
  error: Extract<SkillActionResult, { ok: false }>["error"],
): string {
  switch (error) {
    case "taken":
      return gt`A skill with this name is already in this bot.`;
    case "blocked":
      return gt`This skill can't be added.`;
    case "bad-record":
      return gt`.bot/skills.json is not a skills list, so nothing was changed.`;
    case "bad-settings":
      return gt`.claude/settings.json is not valid JSON, so nothing was changed.`;
    case "read-failed":
      return gt`Could not read the bot's folder.`;
    case "write-failed":
      return gt`Could not write to the bot's folder.`;
    case "unexpected":
      return gt`Something went wrong. Try again.`;
  }
}

/** `file:line`, or the file alone, for a review row. */
export function issueLocation(file: string | null, line: number | null): string | null {
  if (file === null) return null;
  return line === null ? file : `${file}:${line}`;
}

/** Short form of where a skill came from: `owner/repo@abc1234`. */
export function sourceLabel(owner: string, repo: string, sha: string): string {
  return `${owner}/${repo}@${sha.slice(0, 7)}`;
}
