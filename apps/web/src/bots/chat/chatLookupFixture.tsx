import { useAtomValue } from "@effect/atom-react";
import { AsyncResult, Atom } from "effect/reactivity";
import type { ReactNode } from "react";

import type { Bot } from "../botRoster";

/**
 * Browser-test stand-ins for the two reads that find a bot's chat outside the live shells: the
 * environment's archive and the search among older settled threads. A test fails either one.
 */
export const chatLookups = {
  archiveFails: false,
  searchFails: false,
  reset() {
    this.archiveFails = false;
    this.searchFails = false;
  },
};

const archive = Atom.family((_environmentId: string) =>
  Atom.make(() =>
    chatLookups.archiveFails
      ? AsyncResult.fail(new Error("archive offline"))
      : AsyncResult.success({ threads: [] }),
  ),
);
const searchRead = Atom.family((_environmentId: string) =>
  Atom.make(() =>
    chatLookups.searchFails
      ? AsyncResult.fail(new Error("search offline"))
      : AsyncResult.success({ matches: [], threads: [] }),
  ),
);
// Derived like the real search: refreshing it alone answers from the failed read again.
const search = Atom.family((environmentId: string) =>
  Atom.make((get) => get(searchRead(environmentId))),
);
const olderSettled = Atom.make({
  before: "2026-11-01T00:00:00.000Z",
  beforeMs: Date.parse("2026-11-01T00:00:00.000Z"),
  counts: new Map(),
});

export function withFakeArchive<Module extends { orchestrationEnvironment: object }>(
  actual: Module,
): Module {
  return {
    ...actual,
    orchestrationEnvironment: {
      ...actual.orchestrationEnvironment,
      archivedShellSnapshot: (target: { environmentId: string }) => archive(target.environmentId),
    },
  };
}

export function withFakeOlderSettledSearch<Module extends { olderSettledThreads: object }>(
  actual: Module,
): Module {
  return {
    ...actual,
    olderSettledThreads: {
      ...actual.olderSettledThreads,
      olderSettledAtom: () => olderSettled,
      searchAtom: (environmentId: string) => search(environmentId),
    },
  };
}

/** Hands `children` the bot as the roster reports it while either lookup has failed. */
export function ChatLookupHarness(props: {
  bot: Bot;
  children: (bot: Bot) => ReactNode;
}): ReactNode {
  const archived = useAtomValue(archive(props.bot.ref.environmentId));
  const searched = useAtomValue(search(props.bot.ref.environmentId));
  const failed = AsyncResult.isFailure(archived) || AsyncResult.isFailure(searched);
  return props.children(
    failed ? { ...props.bot, chat: null, chatRef: null, chatLookup: "failed" } : props.bot,
  );
}
