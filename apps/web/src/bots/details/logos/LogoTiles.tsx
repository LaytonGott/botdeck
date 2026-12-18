import { FolderIcon, PlugIcon, PuzzleIcon, SquareTerminalIcon, UserIcon } from "lucide-react";
import { type CSSProperties, useState } from "react";

import { cn } from "~/lib/utils";

import { BOTS_THEME } from "../../screen/botsTheme";
import type { BrandLogo, ConnectorIcon, SkillIcon } from "./brandLogos";

const GLYPH = "size-[19px] text-muted-foreground";

/** A brand's mark in its own color; a black mark turns white in dark mode. */
function BrandMark({ logo }: { logo: BrandLogo }): React.ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      data-brand={logo.id}
      fill="currentColor"
      className={cn("size-[19px] text-(--brand)", logo.mono && "dark:text-foreground")}
      style={{ "--brand": `#${logo.hex}` } as CSSProperties}
    >
      <path d={logo.path} />
    </svg>
  );
}

/** A connector's 32 px tile: its brand, its site's icon, or a generic one. */
export function ConnectorIconTile({ icon }: { icon: ConnectorIcon }): React.ReactElement {
  return (
    <span data-slot="logo-tile" data-icon={icon.kind} className={BOTS_THEME.logoTile}>
      {icon.kind === "brand" ? (
        <BrandMark logo={icon.logo} />
      ) : icon.kind === "favicon" ? (
        <Favicon key={icon.src} src={icon.src} />
      ) : icon.kind === "folder" ? (
        <FolderIcon aria-hidden className={GLYPH} />
      ) : icon.kind === "terminal" ? (
        <SquareTerminalIcon aria-hidden className={GLYPH} />
      ) : (
        <PlugIcon aria-hidden className={GLYPH} />
      )}
    </span>
  );
}

/** The site's own icon; the generic icon when it does not load. */
function Favicon({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <PlugIcon aria-hidden data-favicon-failed className={GLYPH} />;
  return (
    <img
      src={src}
      alt=""
      referrerPolicy="no-referrer"
      className="size-[19px] object-contain"
      onError={() => setFailed(true)}
    />
  );
}

/** A skill's 32 px icon: its app's logo, your picture or initials, or a generic tile. */
export function SkillIconTile({ icon }: { icon: SkillIcon }): React.ReactElement {
  switch (icon.kind) {
    case "brand":
      return (
        <span data-slot="logo-tile" data-icon="brand" className={BOTS_THEME.logoTile}>
          <BrandMark logo={icon.logo} />
        </span>
      );
    case "picture":
      return (
        <img
          src={icon.src}
          alt=""
          data-icon="picture"
          className="size-8 shrink-0 rounded-full object-cover"
        />
      );
    case "initials":
      return (
        <span data-icon="initials" aria-hidden className={BOTS_THEME.ownerCircle}>
          {icon.initials ?? <UserIcon className="size-4" />}
        </span>
      );
    case "generic":
      return (
        <span data-slot="logo-tile" data-icon="generic" className={BOTS_THEME.logoTile}>
          <PuzzleIcon aria-hidden className={GLYPH} />
        </span>
      );
  }
}
