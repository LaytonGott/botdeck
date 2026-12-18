import type { EnvironmentId, ModelSelection } from "@t3tools/contracts";
import type { ReactNode } from "react";

import { useDefaultBotModel } from "../empty/useDefaultBotModel";

export interface EnvironmentDefaultModelProps {
  readonly environmentId: EnvironmentId;
  readonly children: (defaultModel: ModelSelection | null) => ReactNode;
}

/** Hands down the default model of the environment a new bot goes to; it follows a switch. */
export function EnvironmentDefaultModel({ environmentId, children }: EnvironmentDefaultModelProps) {
  return children(useDefaultBotModel(environmentId));
}
