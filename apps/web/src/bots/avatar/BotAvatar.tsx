import { useAtomValue } from "@effect/atom-react";
import { projectFaviconResource } from "@t3tools/client-runtime/state/assets";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { isProjectFaviconFallbackUrl } from "@t3tools/shared/projectFavicon";
import { useState } from "react";

import { ProjectFavicon } from "~/components/ProjectFavicon";
import { Skeleton } from "~/components/ui/skeleton";
import { cn } from "~/lib/utils";
import { assetEnvironment, projectFaviconUrlAtom } from "~/state/assets";

import type { Bot } from "../botRoster";
import { resolveBotAvatar } from "./botAvatar.logic";
import { BotAvatarFace } from "./BotAvatarFace";

export type BotAvatarSize = "xs" | "sm" | "md" | "lg" | "xl";

/** @public Pixel sizes of each avatar size, for layout math in the roster and details panel. */
export const BOT_AVATAR_PX: Record<BotAvatarSize, number> = {
  xs: 20,
  sm: 28,
  md: 44,
  lg: 56,
  xl: 88,
};

const SIZE_CLASS: Record<BotAvatarSize, string> = {
  xs: "size-5",
  sm: "size-7",
  md: "size-11",
  lg: "size-14",
  xl: "size-22",
};

export function BotAvatar({
  bot,
  size = "sm",
  working = false,
  className,
}: {
  bot: Pick<Bot, "project" | "manifest">;
  size?: BotAvatarSize;
  working?: boolean;
  className?: string;
}): React.ReactElement {
  const { project, manifest } = bot;
  const projectIcon = project.projectIcon ?? null;
  // An icon the user picked in T3 wins until the manifest names a face.
  if (manifest.avatar === undefined && (projectIcon !== null || Boolean(project.faviconPath))) {
    const glyph = projectIcon?.kind === "emoji" || projectIcon?.kind === "lucide";
    return (
      <span
        role="img"
        aria-label={manifest.name}
        data-bot-avatar-project-icon=""
        data-bot-avatar-working={working || undefined}
        className={cn(
          "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg",
          glyph && "bg-muted",
          glyph && (size === "lg" || size === "xl") && "ring-1 ring-border ring-inset",
          SIZE_CLASS[size],
          className,
        )}
      >
        {projectIcon === null ? (
          <WorkspaceImage project={project} />
        ) : (
          <ProjectFavicon project={project} className={glyph ? "size-[70%]" : "size-full"} />
        )}
      </span>
    );
  }
  const { shape, color } = resolveBotAvatar(manifest);
  return (
    <span className={cn("inline-flex shrink-0", SIZE_CLASS[size], className)}>
      <BotAvatarFace
        shape={shape}
        color={color}
        size={BOT_AVATAR_PX[size]}
        working={working}
        label={manifest.name}
        seed={manifest.handle}
      />
    </span>
  );
}

/** The project's own image file, with a skeleton until it has loaded instead of a monogram. */
function WorkspaceImage({ project }: { project: EnvironmentProject }) {
  const src = useAtomValue(
    projectFaviconUrlAtom({
      environmentId: project.environmentId,
      cwd: project.workspaceRoot,
      faviconPath: project.faviconPath,
    }),
  );
  // The favicon atom is null both while loading and when the file is missing; the URL request
  // tells them apart.
  const request = useAtomValue(
    assetEnvironment.createUrl({
      environmentId: project.environmentId,
      input: { resource: projectFaviconResource(project.workspaceRoot, project.faviconPath) },
    }),
  );
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const missing =
    request._tag === "Failure" ||
    (request._tag === "Success" && isProjectFaviconFallbackUrl(request.value.relativeUrl));
  if (src === null ? missing : failedSrc === src) {
    return <ProjectFavicon project={project} className="size-full" />;
  }
  const ready = src !== null && loadedSrc === src;
  return (
    <>
      {ready ? null : <Skeleton shape="card" className="size-full" />}
      {src === null ? null : (
        <img
          src={src}
          alt=""
          hidden={!ready}
          className={ready ? "size-full object-contain" : "hidden"}
          onLoad={() => setLoadedSrc(src)}
          onError={() => setFailedSrc(src)}
        />
      )}
    </>
  );
}
