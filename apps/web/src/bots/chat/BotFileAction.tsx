import { AuthOrchestrationOperateScope, type EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import type { ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { useRemoteOpenResolution } from "~/remoteOpen";
import { useEnvironmentScope } from "~/state/session";
import { shellEnvironment } from "~/state/shell";
import { useAtomCommand } from "~/state/use-atom-command";
import { useEnvironment } from "~/state/environments";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";

export function BotFileAction({
  environmentId,
  path,
  children,
}: {
  environmentId: EnvironmentId;
  path: string | null;
  children: (open?: () => void) => ReactNode;
}) {
  const gt = useGT();
  const local = useRemoteOpenResolution(environmentId);
  const config = useEnvironment(environmentId)?.serverConfig;
  const canOperate = useEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const openFile = useAtomCommand(shellEnvironment.openInEditor, "open bot file");
  const copy = useCopyToClipboard();
  if (!path) return children();
  if (
    local.isResolved &&
    local.state.mode === "local-exec" &&
    canOperate &&
    config?.availableEditors.includes("file-manager")
  ) {
    return children(
      () => void openFile({ environmentId, input: { cwd: path, editor: "file-manager" } }),
    );
  }
  return (
    <div className="flex min-w-0 flex-col items-start gap-1">
      {children()}
      <div className="flex min-w-0 items-center gap-2">
        <code className="break-all text-xs text-muted-foreground">{path}</code>
        <Button size="xs" variant="outline" onClick={() => copy.copyToClipboard(path, undefined)}>
          {copy.isCopied ? gt`Copied` : gt`Copy path`}
        </Button>
      </div>
    </div>
  );
}
