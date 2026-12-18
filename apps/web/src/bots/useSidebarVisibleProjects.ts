import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";

import { botManifestReadsAtom } from "./useBots";
import { useHideBotsFromProjectList } from "./useHideBotsFromProjectList";

export function useSidebarVisibleProjects(projects: ReadonlyArray<EnvironmentProject>) {
  const [hideBots] = useHideBotsFromProjectList();
  const reads = useAtomValue(botManifestReadsAtom(hideBots ? projects : []));
  return hideBots ? projects.filter((_, index) => !reads[index]?.manifest) : projects;
}
