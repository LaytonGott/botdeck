import { useAtomValue } from "@effect/atom-react";
import {
  DEFAULT_SERVER_SETTINGS,
  type EnvironmentId,
  type ModelSelection,
  type ServerProvider,
  type ServerSettings,
} from "@t3tools/contracts";
import { Atom } from "effect/reactivity";

import { useMergedSettings } from "~/hooks/useSettings";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";

import { defaultBotModel } from "../chat/botModel";

const NO_SETTINGS_ATOM = Atom.make<ServerSettings | null>(null);
const NO_PROVIDERS_ATOM = Atom.make<ReadonlyArray<ServerProvider> | null>(null);

/**
 * The model a bot without one of its own starts on in this environment (see
 * {@link defaultBotModel}), or null when no provider is ready.
 */
export function useDefaultBotModel(environmentId: EnvironmentId | null): ModelSelection | null {
  const serverSettings = useAtomValue(
    environmentId === null ? NO_SETTINGS_ATOM : serverEnvironment.settingsValueAtom(environmentId),
  );
  const providers =
    useAtomValue(
      environmentId === null
        ? NO_PROVIDERS_ATOM
        : serverEnvironment.providersValueAtom(environmentId),
    ) ?? EMPTY_SERVER_PROVIDERS;
  const settings = useMergedSettings(serverSettings ?? DEFAULT_SERVER_SETTINGS);
  if (environmentId === null) return null;
  return defaultBotModel(providers, settings);
}
