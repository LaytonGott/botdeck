import * as Schema from "effect/Schema";

import { useLocalStorage } from "~/hooks/useLocalStorage";

export function useHideBotsFromProjectList() {
  return useLocalStorage("bots:hideFromProjectList", true, Schema.Boolean);
}
