import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { AppIconColor } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { SettingsGroup } from "~/components/settings/SettingsGroup";
import { T3AppIcon } from "~/components/T3AppIcon";
import { useAppIcon } from "../branding/appIcon";

export function AppIconSetting() {
  const gt = useGT();
  const [selected, setColor] = useAppIcon();
  const colors = {
    violet: [gt`Violet`, "#8355ed"],
    orange: [gt`Orange`, "#f68936"],
    blue: [gt`Blue`, "#337cf6"],
    mint: [gt`Mint`, "#23bf90"],
    magenta: [gt`Magenta`, "#dc46ba"],
    cyan: [gt`Cyan`, "#09bcd9"],
    red: [gt`Red`, "#ef494e"],
    gold: [gt`Gold`, "#eab52c"],
  } as const;
  return (
    <div className="mx-auto w-full max-w-182 px-6 pt-4">
      <SettingsGroup>
        <div
          role="group"
          aria-label={gt`App icon`}
          className="flex flex-wrap items-center justify-between gap-3 px-5 py-3"
        >
          <div className="flex items-center gap-3 font-medium">
            <T3AppIcon className="size-9" />
            {gt`App icon`}
          </div>
          <div className="flex flex-wrap items-center">
            {AppIconColor.literals.map((color) => {
              const [label, backgroundColor] = colors[color];
              return (
                <SharedTooltipTrigger
                  key={color}
                  label={label}
                  render={
                    <button
                      type="button"
                      aria-label={label}
                      aria-pressed={selected === color}
                      onClick={() => setColor(color)}
                      className="group grid size-8 place-items-center rounded-full aria-pressed:ring-2 aria-pressed:ring-inset aria-pressed:ring-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    />
                  }
                >
                  <span
                    className="size-5 rounded-full ring-1 ring-black/10 ring-inset group-hover:scale-110"
                    style={{ backgroundColor }}
                  />
                </SharedTooltipTrigger>
              );
            })}
          </div>
        </div>
      </SettingsGroup>
    </div>
  );
}
