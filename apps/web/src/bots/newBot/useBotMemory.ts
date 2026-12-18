import type { ScopedProjectRef } from "@t3tools/contracts";

import { useProject } from "~/state/entities";
import { projectEnvironment } from "~/state/projects";
import { useEnvironmentQuery } from "~/state/query";

export function useBotMemory(ref: ScopedProjectRef | null): {
  text: string | null;
  isPending: boolean;
  error: unknown;
} {
  const project = useProject(ref);
  const query = useEnvironmentQuery(
    project
      ? projectEnvironment.readFile({
          environmentId: project.environmentId,
          input: { cwd: project.workspaceRoot, relativePath: "MEMORY.md", allowMissing: true },
        })
      : null,
  );
  return {
    text: query.data?.exists === false ? null : (query.data?.contents ?? null),
    isPending: query.isPending,
    error: query.error,
  };
}
