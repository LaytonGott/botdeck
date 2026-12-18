import * as Schema from "effect/Schema";

import { readLocalStorageValue, useLocalStorage } from "~/hooks/useLocalStorage";

export const OWNER_NAME_KEY = "t3code:bots:owner-name:v1";
// A missing choice means we haven't asked yet. Skip saves an empty string.
const OwnerName = Schema.NullOr(Schema.String);

export function useOwnerName() {
  return useLocalStorage(OWNER_NAME_KEY, null, OwnerName);
}

export function readOwnerName() {
  return readLocalStorageValue(OWNER_NAME_KEY, null, OwnerName)?.trim() ?? "";
}
