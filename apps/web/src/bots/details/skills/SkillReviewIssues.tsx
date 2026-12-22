import { T, useGT } from "gt-react";
import { FileMinusIcon, OctagonXIcon, TriangleAlertIcon } from "lucide-react";

import { Switch } from "~/components/ui/switch";
import { cn } from "~/lib/utils";

import { BOTS_THEME } from "../../screen/botsTheme";
import { BotCardLabel } from "../BotEditRows";
import type { SkillIssue, SkillReview, SkillWarningCode } from "./skillChecks";
import { blockText, dropText, issueLocation, warningText } from "./skillCopy";
import { TRUSTED_SKILL_OWNERS } from "./trustedOwners";

/** Include scripts, for a skill that has any; only a trusted owner's can be kept. */
export function SkillScriptsToggle({
  review,
  disabled,
  onChange,
}: {
  review: SkillReview;
  disabled: boolean;
  onChange: (includeScripts: boolean) => void;
}): React.ReactElement | null {
  const gt = useGT();
  if (!review.hasScripts) return null;
  return (
    <div className={cn(BOTS_THEME.card, "flex min-w-0 flex-col gap-1 px-4 py-3")}>
      <label className="flex min-w-0 items-center justify-between gap-3 text-sm">
        <span>
          <T>Include scripts</T>
        </span>
        <Switch
          checked={review.scriptsIncluded}
          disabled={!review.trusted || disabled}
          onCheckedChange={(next) => onChange(next)}
        />
      </label>
      {review.trusted ? (
        <p className="text-xs text-muted-foreground">
          <T>Scripts are copied as files, checked like the rest, and never run here.</T>
        </p>
      ) : (
        <p className="text-xs text-destructive-foreground">
          {gt`Scripts are only kept from trusted owners: ${{ owners: TRUSTED_SKILL_OWNERS.join(", ") }}.`}
        </p>
      )}
    </div>
  );
}

/** SKILL.md exactly as it will be written. */
export function SkillMdPreview({ review }: { review: SkillReview }): React.ReactElement | null {
  if (review.skillMd === null) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <BotCardLabel>
        <T>SKILL.md as it will be added</T>
      </BotCardLabel>
      <pre
        data-testid="github-skill-md"
        className={cn(
          BOTS_THEME.card,
          "max-h-80 overflow-auto px-4 py-3 font-mono text-xs leading-5 whitespace-pre-wrap wrap-break-word",
        )}
      >
        {review.skillMd}
      </pre>
    </div>
  );
}

const MAX_WARNINGS_SHOWN = 50;
/** What a list that is cut keeps first, so many harmless rows cannot push out a command. */
const WORST_FIRST: readonly SkillWarningCode[] = [
  "risky-command",
  "secret",
  "encoded-blob",
  "html-comment",
  "remote-image",
  "outside-link",
];

/** Things worth a second look before adding; nothing when there are none. */
export function SkillWarnings({
  warnings,
  anyLink = false,
}: {
  warnings: readonly SkillIssue<SkillWarningCode>[];
  /** The checks listed every link, not only those outside the usual sites. */
  anyLink?: boolean;
}): React.ReactElement | null {
  const gt = useGT();
  if (warnings.length === 0) return null;
  const shown =
    warnings.length > MAX_WARNINGS_SHOWN
      ? warnings
          .toSorted((a, b) => WORST_FIRST.indexOf(a.code) - WORST_FIRST.indexOf(b.code))
          .slice(0, MAX_WARNINGS_SHOWN)
      : warnings;
  const rows: { location: string | null; text: string; detail: string }[] = shown.map((issue) => ({
    location: issueLocation(issue.file, issue.line),
    text:
      anyLink && issue.code === "outside-link"
        ? gt`Link to a website`
        : warningText(gt, issue.code),
    detail: issue.detail,
  }));
  const more = warnings.length - shown.length;
  if (more > 0) rows.push({ location: null, text: gt`And ${{ count: more }} more`, detail: "" });
  return (
    <IssueList
      testId="github-skill-warnings"
      tone="warning"
      title={gt`Check before adding`}
      rows={rows}
    />
  );
}

/** What the checks found: blocks, warnings, and what was changed before adding. */
export function SkillReviewIssues({ review }: { review: SkillReview }): React.ReactElement {
  const gt = useGT();
  return (
    <>
      {review.blocks.length > 0 ? (
        <IssueList
          testId="github-skill-blocks"
          tone="block"
          title={gt`Can't be added`}
          rows={review.blocks.map((issue) => ({
            location: issueLocation(issue.file, issue.line),
            text: blockText(gt, issue.code),
            detail: issue.detail,
          }))}
        />
      ) : null}
      <SkillWarnings warnings={review.warnings} />
      {review.dropped.length > 0 || review.strippedKeys.length > 0 ? (
        <IssueList
          testId="github-skill-changes"
          tone="change"
          title={gt`Changed before adding`}
          rows={[
            ...(review.strippedKeys.length > 0
              ? [
                  {
                    location: "SKILL.md",
                    text: gt`Frontmatter trimmed to name and description`,
                    detail: review.strippedKeys.join(", "),
                  },
                ]
              : []),
            ...review.dropped.map((file) => ({
              location: file.path,
              text: dropText(gt, file.reason),
              detail: "",
            })),
          ]}
        />
      ) : null}
    </>
  );
}

const TONES = {
  block: {
    icon: OctagonXIcon,
    title: "text-destructive-foreground",
    iconClass: "text-destructive-foreground",
  },
  warning: {
    icon: TriangleAlertIcon,
    title: "text-foreground",
    iconClass: "text-amber-600 dark:text-amber-400",
  },
  change: {
    icon: FileMinusIcon,
    title: "text-foreground",
    iconClass: "text-muted-foreground",
  },
} as const;

function IssueList({
  title,
  tone,
  rows,
  testId,
}: {
  title: string;
  tone: keyof typeof TONES;
  rows: readonly { location: string | null; text: string; detail: string }[];
  testId: string;
}) {
  const { icon: Icon, title: titleClass, iconClass } = TONES[tone];
  return (
    <section
      aria-label={title}
      data-testid={testId}
      className={cn(
        BOTS_THEME.card,
        "flex min-w-0 flex-col gap-2 px-4 py-3",
        tone === "block" && "border-destructive/40 dark:border-destructive/40",
      )}
    >
      <h4 className={cn("flex items-center gap-2 text-sm font-medium", titleClass)}>
        <Icon aria-hidden className={cn("size-4 shrink-0", iconClass)} />
        {title}
      </h4>
      <ul className="flex min-w-0 flex-col gap-1.5">
        {rows.map((row, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- Rows have no identity beyond their order.
          <li key={index} className="flex min-w-0 flex-col text-sm">
            <span>{row.text}</span>
            {row.location || row.detail ? (
              <span className="flex min-w-0 gap-2 font-mono text-xs text-muted-foreground">
                {row.location ? <span className="shrink-0">{row.location}</span> : null}
                {row.detail ? <span className="min-w-0 truncate">{row.detail}</span> : null}
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
