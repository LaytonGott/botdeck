import { useGT } from "gt-react";
import { SearchIcon } from "lucide-react";

import { InputGroup, InputGroupInput } from "~/components/ui/input-group";
import { cn } from "~/lib/utils";

import { BOTS_THEME } from "../screen/botsTheme";

/** The roster's search field; Escape clears and closes it. */
export function RosterSearch(props: {
  value: string;
  onChange: (value: string) => void;
  onClose: () => void;
}): React.ReactElement {
  const gt = useGT();
  return (
    <div className={cn("shrink-0 px-3 pb-2", BOTS_THEME.rosterSearch)}>
      <InputGroup>
        <SearchIcon aria-hidden className="ms-2.5 size-4 shrink-0 text-muted-foreground" />
        {/* Native search inputs clear on Escape even during IME composition. */}
        <InputGroupInput
          autoFocus
          type="text"
          role="searchbox"
          enterKeyHint="search"
          size="sm"
          value={props.value}
          aria-label={gt`Search bots`}
          placeholder={gt`Search bots`}
          onChange={(event) => props.onChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key !== "Escape" || event.nativeEvent.isComposing || event.keyCode === 229)
              return;
            event.preventDefault();
            event.stopPropagation();
            props.onClose();
          }}
        />
      </InputGroup>
    </div>
  );
}
