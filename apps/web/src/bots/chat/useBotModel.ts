import { useAtomValue } from "@effect/atom-react";
import type { ModelSelection } from "@t3tools/contracts";

import { useEnvironmentSettings } from "~/hooks/useSettings";
import { EMPTY_SERVER_PROVIDERS, serverEnvironment } from "~/state/server";

import type { Bot } from "../botRoster";
import { useDefaultBotModel } from "../empty/useDefaultBotModel";
import { resolveBotModel } from "./botModel";

/**
 * The bot's one model, effort included (see {@link resolveBotModel}). Its chat runs on it; every
 * turn the bots UI starts sends it. Null until a provider lists a model for it.
 */
export function useBotModel(bot: Bot): ModelSelection | null {
  const { environmentId } = bot.ref;
  const defaultModel = useDefaultBotModel(environmentId);
  const settings = useEnvironmentSettings(environmentId);
  const providers =
    useAtomValue(serverEnvironment.providersValueAtom(environmentId)) ?? EMPTY_SERVER_PROVIDERS;
  return resolveBotModel(bot, defaultModel, providers, settings);
}
