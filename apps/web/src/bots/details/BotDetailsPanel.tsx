import { scopedProjectKey } from "@t3tools/client-runtime/environment";
import { useGT } from "gt-react";
import { PencilIcon, XIcon } from "lucide-react";
import { type KeyboardEvent, type Ref, useEffect, useRef, useState } from "react";

import { Button } from "~/components/ui/button";
import { cn } from "~/lib/utils";

import { ShareMenu } from "../templates/ShareMenu";
import type { BotFolder } from "./knowledge/botSkills";
import { BotAvatar } from "../avatar/BotAvatar";
import type { Bot } from "../botRoster";
import { type BotDetailsTab, useBotsScreenStore } from "../screen/botsScreenStore";
import { BOTS_THEME } from "../screen/botsTheme";
import { BotAdvancedPage } from "./BotAdvancedPage";
import { type BotEditView, BotInlineEditor } from "./BotEditRows";
import { BotKnowledgeTab } from "./BotKnowledgeTab";
import { BotSettingsTab } from "./BotSettingsTab";
import { BotDevicesPage } from "./connections/DevicesCard";
import type { EnvironmentPage } from "./environment/botEnvironment";
import { EnvironmentPageView } from "./environment/EnvironmentCard";
import { useBotEnvironment } from "./environment/useBotEnvironment";
import { SkillDetailPage } from "./knowledge/SkillsCard";
import { useBotFolders } from "./knowledge/useBotKnowledge";
import { useGitHubSkills } from "./skills/GitHubSkillsSection";

export function BotDetailsPanel({
  bot,
  onClose,
  ref,
}: {
  bot: Bot;
  onClose: () => void;
  /** The page itself, focusable, so a window can focus it on open instead of the avatar. */
  ref?: Ref<HTMLDivElement>;
}): React.ReactElement {
  const gt = useGT();
  return (
    <div
      // The dialog around it sets the size; the page scrolls inside it.
      ref={ref}
      tabIndex={-1}
      data-slot="bot-details-panel"
      className={cn(
        BOTS_THEME.pageWindow,
        "relative flex h-full min-h-0 w-full flex-col outline-none",
      )}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        // React bubbles keys from portaled popups (a card's menu) here; those close themselves.
        if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
        // Keep every Escape in the page from the window's own dismissal: an editor, page or field
        // that used it to step back has prevented its default, and the rest close the page here.
        event.stopPropagation();
        if (event.defaultPrevented) return;
        event.preventDefault();
        onClose();
      }}
    >
      <div
        data-testid="bot-details-scroll"
        className={cn(
          BOTS_THEME.pageBanner,
          "scrollbar-gutter-stable flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto [background-size:100%_--spacing(24)] bg-no-repeat has-[[data-slot=bot-editor-footer]]:mb-14 [&>*]:shrink-0",
        )}
        // A local background scrolls with the header but Chromium clips it at the gutter.
        onScroll={({ currentTarget }) => {
          currentTarget.style.backgroundPositionY = `${-currentTarget.scrollTop}px`;
        }}
      >
        <BotDetailsBody bot={bot} />
      </div>
      <Button
        variant="ghost-muted"
        size="icon-sm-pill"
        aria-label={gt`Close details`}
        className="absolute top-3.5 right-4"
        onClick={onClose}
      >
        <XIcon />
      </Button>
    </div>
  );
}

/**
 * The bot page: its header, the Settings and Knowledge tabs, and the editor or page one of them
 * opened. Keyed by bot, so an open editor or page never carries over to another bot.
 */
export function BotDetailsBody({ bot }: { bot: Bot }): React.ReactElement {
  return <BodyContent key={scopedProjectKey(bot.ref)} bot={bot} />;
}

function BodyContent({ bot }: { bot: Bot }) {
  const tab = useBotsScreenStore((state) => state.detailsTab);
  const [editing, setEditing] = useState<{ view: BotEditView; opening: number } | null>(null);
  const openings = useRef(0);
  // Pages stack up (a list, then one of its files); Back pops the newest.
  const [pages, setPages] = useState<readonly EnvironmentPage[]>([]);
  // Kept apart from the stack so Back from a Developer viewer returns to Advanced.
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [skillOpen, setSkillOpen] = useState<string | null>(null);
  // Advanced and its pages show the folder; entering any of them reads it again.
  const environment = useBotEnvironment(bot, advancedOpen || pages.length > 0);
  const githubSkills = useGitHubSkills(bot);
  const folders = useBotFolders(bot);
  const reloadEnvironment = () => {
    environment.reload();
    githubSkills.refresh();
  };
  const openPage = (page: EnvironmentPage) => setPages((stack) => [...stack, page]);
  const edit = (view: BotEditView) => {
    openings.current += 1;
    setEditing({ view, opening: openings.current });
  };

  const requestedBot = useBotsScreenStore((state) => state.editingBot);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Consume the roster request when its routed bot reaches the panel.
  useEffect(() => {
    const store = useBotsScreenStore.getState();
    if (
      requestedBot !== store.editingBot ||
      requestedBot?.environmentId !== bot.ref.environmentId ||
      requestedBot.projectId !== bot.ref.projectId
    )
      return;
    store.closeEditBot();
    edit("identity");
  }, [requestedBot, bot.ref.environmentId, bot.ref.projectId, edit]);

  const page = pages.at(-1);
  const content =
    editing !== null ? (
      <BotInlineEditor
        key={editing.opening}
        bot={bot}
        view={editing.view}
        // A save that finishes after a bot switch must not close the editor opened since.
        onBack={() => setEditing((latest) => (latest?.opening === editing.opening ? null : latest))}
      />
    ) : page !== undefined ? (
      <EnvironmentPageView
        // A new page starts fresh, even when it is the same kind as the one under it.
        key={`${pages.length}:${JSON.stringify(page)}`}
        bot={bot}
        page={page}
        environment={environment.environment}
        onOpen={openPage}
        onBack={() => setPages((stack) => stack.slice(0, -1))}
        onChanged={reloadEnvironment}
      />
    ) : advancedOpen ? (
      <BotAdvancedPage
        bot={bot}
        environment={environment.environment}
        githubSkillCount={githubSkills.skills?.length ?? null}
        onOpenPage={openPage}
        onBack={() => setAdvancedOpen(false)}
      />
    ) : devicesOpen ? (
      <BotDevicesPage bot={bot} onBack={() => setDevicesOpen(false)} />
    ) : skillOpen !== null ? (
      <SkillDetailPage
        bot={bot}
        folders={folders}
        name={skillOpen}
        onBack={() => setSkillOpen(null)}
      />
    ) : null;

  return (
    <>
      <BotHeader folder={folders.folder} bot={bot} onEdit={content === null ? edit : null} />
      {content !== null ? (
        <div className="flex min-w-0 grow flex-col px-7 pt-5 pb-7.5">{content}</div>
      ) : (
        <>
          <BotDetailsTabs />
          <div
            role="tabpanel"
            id={tabPanelId(tab)}
            aria-labelledby={tabId(tab)}
            className="min-w-0 px-7 pt-1 pb-7.5"
          >
            {tab === "settings" ? (
              <BotSettingsTab
                bot={bot}
                onEdit={edit}
                onOpenDevices={() => setDevicesOpen(true)}
                onOpenAdvanced={() => setAdvancedOpen(true)}
              />
            ) : (
              <BotKnowledgeTab
                bot={bot}
                folders={folders}
                onEdit={edit}
                onOpenSkill={setSkillOpen}
              />
            )}
          </div>
        </>
      )}
    </>
  );
}

/**
 * A soft banner, the avatar overlapping it on the left, then the name and role. While the tabs
 * show, the avatar opens the avatar picker and the name opens the profile editor.
 */
function BotHeader({
  bot,
  folder,
  onEdit,
}: {
  bot: Bot;
  folder: BotFolder;
  onEdit: ((view: BotEditView) => void) | null;
}) {
  const gt = useGT();
  const { name, title } = bot.manifest;
  const avatar = (
    <BotAvatar bot={bot} size="xl" working={bot.working} className="size-27 [&_svg]:size-full" />
  );
  return (
    <div data-testid="bot-details-header" className="flex min-w-0 flex-col pt-10.5">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-8">
        {onEdit ? (
          <button
            type="button"
            aria-label={gt`Change avatar`}
            data-testid="bot-change-avatar"
            className="group/avatar relative col-span-2 -ms-4 flex justify-self-start rounded-full hover:outline-2 hover:-outline-offset-2 hover:outline-foreground/15 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
            onClick={() => onEdit("avatar")}
          >
            {avatar}
            <span
              aria-hidden
              data-slot="avatar-edit-badge"
              className="absolute end-1 bottom-1 flex size-7 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-xs group-hover/avatar:text-foreground group-focus-visible/avatar:text-foreground"
            >
              <PencilIcon className="size-3.5" />
            </span>
          </button>
        ) : (
          <div className="col-span-2 -ms-4 flex">{avatar}</div>
        )}
        <h2 className={cn("mb-0.5 min-w-0", BOTS_THEME.pageName)}>
          {onEdit ? (
            <button
              type="button"
              data-testid="bot-edit-profile"
              className="line-clamp-2 max-w-full rounded-md text-left wrap-break-word hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              onClick={() => onEdit("identity")}
            >
              {name}
            </button>
          ) : (
            <span className="line-clamp-2 wrap-break-word">{name}</span>
          )}
        </h2>
        {onEdit && <ShareMenu bot={bot} folder={folder} />}
        {title ? (
          <p className={cn("col-span-2 line-clamp-2 w-full wrap-break-word", BOTS_THEME.pageText)}>
            {title}
          </p>
        ) : null}
      </div>
    </div>
  );
}

const TABS: readonly BotDetailsTab[] = ["settings", "knowledge"];
const tabId = (tab: BotDetailsTab) => `bot-details-tab-${tab}`;
const tabPanelId = (tab: BotDetailsTab) => `bot-details-panel-${tab}`;

/** Two grey pill tabs, left aligned; arrow keys move between them, as tabs do. */
function BotDetailsTabs() {
  const gt = useGT();
  const tab = useBotsScreenStore((state) => state.detailsTab);
  const setTab = useBotsScreenStore((state) => state.setDetailsTab);
  const labels: Record<BotDetailsTab, string> = {
    settings: gt`Settings`,
    knowledge: gt`Knowledge`,
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + 1) % TABS.length]!;
    setTab(next);
    document.getElementById(tabId(next))?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={gt`Bot sections`}
      className={cn("flex gap-1 px-7 pt-5", BOTS_THEME.pageTabs)}
      onKeyDown={onKeyDown}
    >
      {TABS.map((value) => (
        <button
          key={value}
          type="button"
          role="tab"
          id={tabId(value)}
          aria-selected={tab === value}
          aria-controls={tabPanelId(value)}
          tabIndex={tab === value ? 0 : -1}
          className={BOTS_THEME.pageTab}
          onClick={() => setTab(value)}
        >
          {labels[value]}
        </button>
      ))}
    </div>
  );
}
