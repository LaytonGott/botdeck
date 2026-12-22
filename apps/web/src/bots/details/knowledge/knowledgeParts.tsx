import { T, type useGT } from "gt-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";

import type { SkillChangeResult } from "./botSkills";

/** A Knowledge card row: text left, a quiet action right, a hairline between rows. */
export const knowledgeRow =
  "flex min-h-11 min-w-0 items-center justify-between gap-3 py-2.5 text-(length:--bots-text-body,0.9375rem) leading-6 not-last:border-b not-last:border-border/50 dark:not-last:border-white/6";

export function KnowledgeSkeletons(): React.ReactElement {
  return (
    <div className="flex min-w-0 flex-col gap-2.5 py-3">
      <Skeleton className="h-3.5 w-4/5" />
      <Skeleton className="h-3.5 w-3/5" />
    </div>
  );
}

export function KnowledgeError({
  children,
  onRetry,
}: {
  children: ReactNode;
  onRetry: () => void;
}): React.ReactElement {
  return (
    <div role="alert" className="flex min-w-0 items-center justify-between gap-3 py-3">
      <p className="min-w-0 text-sm text-destructive-foreground wrap-break-word">{children}</p>
      <Button size="xs" variant="outline" className="shrink-0" onClick={onRetry}>
        <T>Retry</T>
      </Button>
    </div>
  );
}

type GT = ReturnType<typeof useGT>;

const NAMED_FILES = 3;

/** The first few files by name, then how many more, so a long list can't fill the screen. */
function fileList(gt: GT, files: readonly string[]): string {
  const named = files.slice(0, NAMED_FILES).join(", ");
  const more = files.length - NAMED_FILES;
  return more > 0 ? gt`${{ files: named }} and ${{ count: more }} more` : named;
}

/**
 * What went wrong with a skill change, in words; null when it worked. `skill` names the skill a
 * copy failed for, where several are listed.
 */
export function skillErrorText(gt: GT, result: SkillChangeResult, skill?: string): string | null {
  if (result.ok) return null;
  switch (result.error) {
    case "bad-name":
      return gt`Use lowercase letters, digits and dashes for the name.`;
    case "taken":
      return gt`This bot already has a skill with that name.`;
    case "protected":
      return gt`This skill comes with every bot and stays.`;
    case "read-failed":
      return gt`Could not read the bot's folder. Try again.`;
    case "write-failed":
      return gt`Could not write to the bot's folder.`;
    case "unverified":
      return gt`This skill's files changed since it was added, so it was not copied.`;
    case "bad-record":
      return gt`.bot/skills.json is not a skills list, so nothing was changed.`;
    case "bad-settings":
      return gt`.claude/settings.json is not valid JSON, so nothing was changed.`;
    case "unsupported-files": {
      const files = fileList(gt, result.files);
      return skill === undefined
        ? gt`Could not copy ${{ files }}. Use readable text files up to 200 KB each and 2 MB total.`
        : gt`Could not copy ${{ skill }}: ${{ files }}. Use readable text files up to 200 KB each and 2 MB total.`;
    }
    case "linked":
      return gt`These link somewhere else, so nothing was removed: ${{ files: fileList(gt, result.files) }}. Resolve the links, then try again.`;
    case "needs-review":
      return gt`Copies of this skill would leave out ${{ files: fileList(gt, result.files) }}, which need a fresh GitHub review. Add it from GitHub on each bot instead.`;
  }
}
