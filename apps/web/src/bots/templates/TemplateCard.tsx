import type { EnvironmentId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { useContext, useEffect, useState } from "react";
import { Button } from "~/components/ui/button";
import {
  Dialog,
  DialogPopup,
  DialogTitle,
  DialogHeader,
  DialogPanel,
} from "~/components/ui/dialog";
import { BotAvatarFace } from "../avatar/BotAvatarFace";
import type { Bot } from "../botRoster";
import type { BotFolder } from "../details/knowledge/botSkills";
import { RegistryContext } from "@effect/atom-react";

import { makeBotFolder } from "../details/knowledge/useBotFolder";
import { readOwnerName } from "../newBot/ownerName";
import { finishTemplate, root, type Template } from "./template";
import { useSharedTemplate, useTemplatePublisher } from "./TemplatePublisher";

type Props = { template: Template; folder: BotFolder };
export function TemplateDetails({ template, folder, onClose }: Props & { onClose: () => void }) {
  const gt = useGT();
  const [expanded, setExpanded] = useState<number | null>(null);
  const { includes, leftOut } = template;
  const rows = [
    { label: gt`Instructions`, paths: ["AGENTS.md"] },
    {
      label: gt`Memories`,
      hint: gt`${{ count: includes.memories }} general`,
      paths: ["memory/general.md"],
    },
    {
      label: gt`Skills`,
      hint: includes.skills.length,
      paths:
        template.skillFiles ??
        includes.skills.map((name) => ".agents/skills/" + name + "/SKILL.md"),
    },
    { label: gt`Routines`, hint: includes.routines.length, paths: ["routines.json"] },
    { label: gt`Apps to connect`, hint: includes.apps.join(", ") || 0, paths: [] },
  ];
  const exclusions = [
    gt`Personal memories and chats`,
    gt`Accounts, .env files and keys`,
    gt`Scripts, custom code and runs`,
  ];
  if (leftOut?.includes("redacted")) exclusions.push(gt`Names, handles or secrets`);
  if (leftOut?.includes("files")) exclusions.push(gt`Private, unsupported or large files`);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            <T>What’s in this template</T>
          </DialogTitle>
        </DialogHeader>
        <DialogPanel>
          <section>
            <h3 className="mb-2 px-1 text-sm text-muted-foreground">
              <T>Included</T>
            </h3>
            <div className="divide-y divide-border/60 overflow-hidden rounded-2xl bg-card text-sm ring-1 ring-border">
              {rows.map(({ label, hint, paths }, index) => (
                <div key={label}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 px-4 py-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset"
                    aria-expanded={expanded === index}
                    onClick={() => setExpanded(expanded === index ? null : index)}
                  >
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      {label}
                      {hint !== undefined && (
                        <span className="text-muted-foreground"> · {hint}</span>
                      )}
                    </span>
                    <ChevronRightIcon
                      className={
                        expanded === index ? "size-4 rotate-90" : "size-4 text-muted-foreground"
                      }
                    />
                  </button>
                  {expanded === index && (
                    <Viewer folder={folder} paths={paths} apps={index === 4 ? includes.apps : []} />
                  )}
                </div>
              ))}
            </div>
          </section>
          <section>
            <h3 className="mb-2 px-1 text-sm text-muted-foreground">
              <T>Left out</T>
            </h3>
            <div className="divide-y divide-border/60 rounded-2xl bg-card text-sm ring-1 ring-border">
              {exclusions.map((text) => (
                <div key={text} className="flex items-center justify-between gap-3 px-4 py-3">
                  {text}
                  <span className="shrink-0 text-xs font-semibold text-destructive-foreground">
                    <T>Not shared</T>
                  </span>
                </div>
              ))}
            </div>
          </section>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
function Viewer({
  folder,
  paths,
  apps,
}: {
  folder: BotFolder;
  paths: readonly string[];
  apps: readonly string[];
}) {
  const gt = useGT();
  const [content, setContent] = useState<string | null>(null);
  const key = JSON.stringify(paths);
  const empty = gt`None included`;
  const failed = gt`Could not read this file.`;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Load the selected documents from the bot workspace only when expanded.
  useEffect(() => {
    let active = true;
    const files: string[] = JSON.parse(key);
    void Promise.all(
      files.map(async (path) => {
        if (
          !["AGENTS.md", "memory/general.md", "routines.json"].includes(path) &&
          !/^\.agents\/skills\/[a-z0-9-]+\/(?:[\w-]+\/)*[\w-]+\.(md|txt)$/.test(path)
        )
          return failed;
        const result = await folder.read(root + path);
        if (!result.ok || !result.exists) return failed;
        return (
          (path.startsWith(".agents/") ? path.slice(15) + "\n" : "") +
          (result.text === "[]" ? "" : result.text)
        );
      }),
    ).then((values) => {
      if (active) setContent(values.join("\n\n") || empty);
    });
    return () => {
      active = false;
    };
  }, [folder, key, failed, empty]);
  return (
    <div className="max-h-60 overflow-auto bg-muted/50 px-4 py-3 wrap-anywhere whitespace-pre-wrap">
      {apps.join("\n") || content || "…"}
    </div>
  );
}

export function TemplateCard({
  template: initial,
  folder,
  environmentId,
}: Props & { environmentId: EnvironmentId }) {
  const [open, setOpen] = useState(false);
  const template = useSharedTemplate(folder, initial);
  const publisher = useTemplatePublisher(environmentId);
  return (
    <div className="mt-2 w-full max-w-lg rounded-2xl bg-card p-3.5 text-card-foreground shadow-xs ring-1 ring-border sm:w-[86%]">
      <div className="mb-3 flex items-center gap-3">
        <BotAvatarFace {...template.avatar} size={56} className="shrink-0" />
        <div className="min-w-0 flex-1 wrap-anywhere">
          <div className="text-base font-semibold">{template.name}</div>
          <p className="text-sm text-muted-foreground">{template.description}</p>
        </div>
        <span
          className={
            template.published
              ? "rounded-full bg-primary/12 px-2 py-0.5 text-xs font-semibold text-primary"
              : "rounded-full bg-muted px-2 py-0.5 text-xs font-semibold text-muted-foreground"
          }
        >
          {template.published ? <T>Published</T> : <T>Not published</T>}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm-pill" variant="secondary" onClick={() => setOpen(true)}>
          <T>View details</T>
        </Button>
        <Button
          size="sm-pill"
          disabled={!!template.published}
          onClick={() => publisher.run("publish", template, folder)}
        >
          <T>Publish</T>
        </Button>
        <Button
          size="sm-pill"
          variant="secondary"
          disabled={!template.published}
          onClick={() => publisher.run("copy", template, folder)}
        >
          <T>Copy link</T>
        </Button>
      </div>
      {open && (
        <TemplateDetails template={template} folder={folder} onClose={() => setOpen(false)} />
      )}
      {publisher.dialog}
    </div>
  );
}

export function TemplateReply({ bot, id }: { bot: Bot; id: string }) {
  const registry = useContext(RegistryContext);
  const { environmentId, workspaceRoot } = bot.project;
  const [result, setResult] = useState<Template | null | "error">(null);
  const manifest = bot.manifest;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- A completed make-template turn leaves a workspace draft to sanitize, including after reconnect.
  useEffect(() => {
    let active = true;
    const folder = makeBotFolder(registry, { environmentId, workspaceRoot });
    void finishTemplate(folder, manifest, id, [readOwnerName()]).then(
      (value) => {
        if (active) setResult(value);
      },
      () => {
        if (active) setResult("error");
      },
    );
    return () => {
      active = false;
    };
  }, [environmentId, workspaceRoot, manifest, id, registry]);
  if (!result) return null;
  if (result === "error")
    return (
      <p role="alert" className="mt-2 text-sm text-muted-foreground">
        <T>Couldn’t prepare the template. Try Create a copy again.</T>
      </p>
    );
  return (
    <TemplateCard
      template={result}
      folder={makeBotFolder(registry, bot.project)}
      environmentId={environmentId}
    />
  );
}
