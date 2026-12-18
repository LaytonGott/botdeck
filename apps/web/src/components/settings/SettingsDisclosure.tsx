import type { ReactNode } from "react";
import { ChevronRightIcon } from "lucide-react";
import { Collapsible, CollapsibleTrigger, CollapsiblePanel } from "../ui/collapsible";

export function SettingsDisclosure({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Collapsible data-settings-disclosure>
      <CollapsibleTrigger className="group flex min-h-11 items-center gap-2 rounded-lg px-4 text-sm font-medium text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
        <ChevronRightIcon aria-hidden className="size-4 group-data-panel-open:rotate-90" />
        {label}
      </CollapsibleTrigger>
      <CollapsiblePanel keepMounted>{children}</CollapsiblePanel>
    </Collapsible>
  );
}
