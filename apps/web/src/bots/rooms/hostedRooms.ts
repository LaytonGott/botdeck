import type { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { msg, part, plural } from "gt-react";
import { m, type MessageResolver } from "~/i18n/messages";
import { roomFiles } from "./useRooms";

const HOSTED_ROOMS_READ_TIMEOUT_MS = 2_000;

export async function countHostedRooms(
  members: ReadonlyArray<{
    readonly environmentId: EnvironmentId;
    readonly id: ProjectId;
    readonly workspaceRoot: string;
  }>,
): Promise<number> {
  const counts = await Promise.all(
    members.map(async ({ environmentId, id, workspaceRoot }) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const file = await Promise.race([
          roomFiles.read({ environmentId, projectId: id }, workspaceRoot),
          new Promise<null>((resolve) => {
            timer = setTimeout(() => resolve(null), HOSTED_ROOMS_READ_TIMEOUT_MS);
          }),
        ]);
        return file?.rooms.length ?? 0;
      } catch {
        return 0;
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return counts.reduce((sum, count) => sum + count, 0);
}

export function hostedRoomsWarning(count: number, resolve: MessageResolver = m): string | null {
  if (count === 0) return null;
  return resolve(
    msg`${plural(
      { count },
      {
        one: part`This bot hosts ${{ count }} group chat. Removing it removes that chat from Bots.`,
        other: part`This bot hosts ${{ count }} group chats. Removing it removes those chats from Bots.`,
      },
    )}`,
  );
}
