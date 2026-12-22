import { T, useGT } from "gt-react";
import { useState } from "react";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuTrigger, MenuPopup } from "~/components/ui/menu";
import { toastManager } from "~/components/ui/toast";
import { newMessageId, randomUUID } from "~/lib/utils";
import { threadEnvironment } from "~/state/threads";
import { useAtomCommand } from "~/state/use-atom-command";
import skill from "../../../../../bots/bot-template/.agents/skills/make-template/SKILL.md?raw";
import type { Bot } from "../botRoster";
import { buildBotMessageInput } from "../chat/botComposerSend";
import { useBotModel } from "../chat/useBotModel";
import { skillMdPaths, type BotFolder } from "../details/knowledge/botSkills";
import { useBotDetailsPanel } from "../screen/useBotDetailsPanel";
import { TemplateDetails } from "./TemplateCard";
import { useTemplatePublisher } from "./TemplatePublisher";
import { readTemplate, templateRequest, type Template } from "./template";

async function ensureTemplateSkill(folder: BotFolder) {
  const bundled = skill.replaceAll("\r\n", "\n");
  for (const path of skillMdPaths("make-template")) {
    const installed = await folder.read(path);
    if (!installed.ok) return false;
    if (installed.exists && installed.text.replaceAll("\r\n", "\n") === bundled) continue;
    if (!(await folder.write(path, skill))) return false;
  }
  return true;
}

export function ShareMenu({ bot, folder }: { bot: Bot; folder: BotFolder }) {
  const gt = useGT();
  const [template, setTemplate] = useState<Template | null | "loading" | "error">("loading");
  const [details, setDetails] = useState(false);
  const [sending, setSending] = useState(false);
  const publisher = useTemplatePublisher(bot.project.environmentId, setTemplate);
  const { setOpen } = useBotDetailsPanel();
  const model = useBotModel(bot);
  const start = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  async function create() {
    if (!model || !bot.chatRef || bot.chat?.archivedAt || bot.working) {
      toastManager.add({ title: gt`Choose a model and wait for an active chat to be ready.` });
      return;
    }
    const message = buildBotMessageInput(
      bot.chatRef,
      { text: templateRequest(randomUUID()), images: [] },
      { messageId: newMessageId(), createdAt: new Date().toISOString() },
      model,
    );
    if (!message) return;
    setSending(true);
    const ready = await ensureTemplateSkill(folder).catch(() => false);
    if (!ready) {
      setSending(false);
      toastManager.add({
        type: "error",
        title: gt`Could not update the make-template skill. Try again.`,
      });
      return;
    }
    const sent = (await start(message))._tag === "Success";
    setSending(false);
    if (sent) setOpen(false);
    else toastManager.add({ type: "error", title: gt`Could not start the template copy.` });
  }
  return (
    <>
      <Menu
        onOpenChange={(open) => {
          if (open) {
            setTemplate("loading");
            void readTemplate(folder).then(setTemplate, () => setTemplate("error"));
          }
        }}
      >
        <MenuTrigger render={<Button size="sm-pill" variant="secondary" disabled={sending} />}>
          <T>Share</T>
        </MenuTrigger>
        <MenuPopup align="end">
          {template === "loading" ? (
            <MenuItem disabled>
              <T>Loading…</T>
            </MenuItem>
          ) : template === "error" ? (
            <MenuItem disabled>
              <T>Could not read the template.</T>
            </MenuItem>
          ) : template?.published ? (
            <>
              <MenuItem onClick={() => setDetails(true)}>
                <T>View template details</T>
              </MenuItem>
              <MenuItem onClick={() => publisher.run("update", template, folder)}>
                <T>Update template</T>
              </MenuItem>
              <MenuItem
                variant="destructive"
                onClick={() => publisher.run("delete", template, folder)}
              >
                <T>Delete template</T>
              </MenuItem>
            </>
          ) : (
            <MenuItem onClick={() => void create()}>
              <T>Create a copy</T>
            </MenuItem>
          )}
        </MenuPopup>
      </Menu>
      {details && template && typeof template === "object" && (
        <TemplateDetails template={template} folder={folder} onClose={() => setDetails(false)} />
      )}
      {publisher.dialog}
    </>
  );
}
