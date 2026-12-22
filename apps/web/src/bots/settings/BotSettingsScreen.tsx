import { AppIconSetting } from "./AppIconSetting";
import {
  scrollToSettingsTarget,
  SettingsHeaderActionSlot,
} from "~/components/settings/settingsLayout";
import { revealSettingsSearchTarget } from "~/components/settings/settingsSearch";
import { SettingsGroup } from "~/components/settings/SettingsGroup";
import { SettingsSectionHeading } from "~/components/settings/SettingsSectionHeading";
import { WorkspacePageContainer } from "~/components/WorkspacePageContainer";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT, useMessages } from "gt-react";
import {
  ArrowLeft,
  BookOpen,
  Settings2,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Mic,
  Palette,
  SlidersHorizontal,
  Users,
} from "lucide-react";
import { useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useCloseAppModal } from "~/components/sidebar/mainAppLocation";
import {
  useAvailableSettingsSearchItems,
  useHasSecretProvidersEnvironment,
} from "~/components/settings/useAvailableSettingsSearchItems";
import {
  searchSettings,
  SETTINGS_SECTION_LABELS,
  type SettingsPath,
} from "~/components/settings/settingsSearch";
import { handleSettingsSectionKeyDown } from "~/components/settings/settingsSectionNavigation";
import { workspaceAreaProps } from "~/lib/workspaceFocus";
import { cn } from "~/lib/utils";
import { SidebarInset } from "~/components/ui/sidebar";
import { BOTS_THEME } from "../screen/botsTheme";

const ADVANCED = "/settings/storage";

const groups = [
  [
    ["/settings", Settings2],
    ["/settings/providers", Users],
    ["/settings/scheduled-tasks", CalendarClock],
  ],
  [
    ["/settings/voice", Mic],
    ["/settings/appearance", Palette],
  ],
  [
    [ADVANCED, SlidersHorizontal],
    ["/settings/about", BookOpen],
  ],
] as const;
const advancedPages = [
  "/settings/keybindings",
  "/settings/connections",
  "/settings/access",
  "/settings/secrets",
  "/settings/maintenance",
  "/settings/diagnostics",
  "/settings/labs",
] as const;
// Diagnostics has no row of its own: Maintenance links to it.
type AdvancedRow = Exclude<(typeof advancedPages)[number], "/settings/diagnostics">;
const advancedRows = advancedPages.filter(
  (path): path is AdvancedRow => path !== "/settings/diagnostics",
);

export function BotSettingsScreen({
  pathname,
  children,
}: {
  pathname: string;
  children: ReactNode;
}) {
  const gt = useGT();
  const m = useMessages();
  const close = useCloseAppModal();
  const navigate = useNavigate();
  const content = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  // A page's header action (New routine, Refresh) sits at the end of its heading's row.
  const [headerActionSlot, setHeaderActionSlot] = useState<HTMLElement | null>(null);
  const items = useAvailableSettingsSearchItems();
  const secrets = useHasSecretProvidersEnvironment();
  const advancedPage = advancedPages.find((path) => path === pathname);
  const parent = advancedPage ? ADVANCED : pathname === "/settings/archived" ? "/settings" : null;
  const section =
    parent ?? (pathname === "/settings/open-source-licenses" ? "/settings/about" : pathname);
  const results = query.trim() ? searchSettings(query, items, m) : [];
  const heading = (parent ? pathname : section) as SettingsPath;
  const title = SETTINGS_SECTION_LABELS[heading];
  const descriptions: Record<AdvancedRow, string> = {
    "/settings/keybindings": gt`Shortcuts for chats and the app.`,
    "/settings/connections": gt`Machines this app can run bots on.`,
    "/settings/access": gt`Who can open this app from other devices.`,
    "/settings/secrets": gt`Keys your bots read from a password manager.`,
    "/settings/maintenance": gt`Updates, background activity, diagnostics.`,
    "/settings/labs": gt`Features still being tried out.`,
  };
  // The link that was clicked unmounts with the page, so focus stays where Escape is heard.
  const keepFocus = () => content.current?.focus({ preventScroll: true });
  const backOnEscape = (event: KeyboardEvent<HTMLElement>) => {
    if (
      !parent ||
      event.key !== "Escape" ||
      // A field that handled Escape keeps focus; one that blurred itself (an empty search) let it go.
      (event.defaultPrevented && document.activeElement === event.target) ||
      event.repeat ||
      event.nativeEvent.isComposing ||
      // Portaled popups bubble here through React; their Escape is theirs.
      !event.currentTarget.contains(event.target as Node)
    )
      return;
    event.preventDefault();
    keepFocus();
    void navigate({ to: parent });
  };
  return (
    <SidebarInset className="h-dvh min-h-0 overflow-hidden">
      <div onKeyDown={backOnEscape} className={cn(BOTS_THEME.shell, "max-md:flex-col")}>
        <aside
          {...workspaceAreaProps("settings-nav", 0, gt`Settings`)}
          aria-label={gt`Settings`}
          className={cn(
            BOTS_THEME.rosterColumn,
            "gap-3 p-3 pt-(--workspace-titlebar-content-top,1rem) md:overflow-y-auto",
          )}
        >
          <header className="flex min-h-12 items-center gap-3 ps-(--workspace-controls-left,0px)">
            <button
              type="button"
              onClick={close}
              aria-label={gt`Back to Bots`}
              className={cn(BOTS_THEME.pill, "p-2")}
            >
              <ArrowLeft size={16} />
            </button>
            <h1 className="text-lg font-semibold">{gt`Settings`}</h1>
          </header>
          <input
            aria-label={gt`Search settings`}
            placeholder={gt`Search settings`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query && !event.nativeEvent.isComposing) {
                event.preventDefault();
                setQuery("");
              }
            }}
            className={cn(BOTS_THEME.pill, "w-full px-4 py-2 text-sm")}
          />
          <nav
            onKeyDown={handleSettingsSectionKeyDown}
            className={cn("flex overflow-auto md:flex-col", query.trim() ? "gap-1" : "gap-3")}
          >
            {query.trim()
              ? results.map((item) => (
                  <Link
                    key={item.id}
                    to={item.to}
                    hash={item.targetId ?? item.id}
                    onClick={(event) => {
                      const target = item.targetId ?? item.id;
                      revealSettingsSearchTarget(target);
                      if (pathname === item.to && scrollToSettingsTarget(target))
                        event.preventDefault();
                      setQuery("");
                    }}
                    className={BOTS_THEME.rosterRow}
                  >
                    {m(item.title)}
                  </Link>
                ))
              : groups.map((group) => (
                  <div
                    key={group[0][0]}
                    data-settings-nav-group
                    className="flex shrink-0 gap-1 md:flex-col md:gap-0.5"
                  >
                    {group.map(([path, Icon]) => (
                      <Link
                        key={path}
                        data-settings-section={path}
                        activeOptions={{ exact: true }}
                        to={path}
                        aria-current={path === section ? "page" : undefined}
                        className={cn(
                          "flex h-9 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-lg px-3 text-sm hover:bg-foreground/5",
                          path === section && cn(BOTS_THEME.rosterRowSelected, "font-medium"),
                        )}
                      >
                        <Icon size={16} className="shrink-0 opacity-85" />
                        {m(SETTINGS_SECTION_LABELS[path])}
                      </Link>
                    ))}
                  </div>
                ))}
            {query.trim() && !results.length && (
              <p
                role="status"
                className="px-4 py-3 text-sm text-muted-foreground"
              >{gt`No settings found`}</p>
            )}
          </nav>
        </aside>
        <section
          {...workspaceAreaProps("settings", 1, m(title))}
          ref={content}
          aria-label={m(title)}
          className={cn(
            BOTS_THEME.settingsContent,
            "flex min-h-0 min-w-0 flex-1 flex-col outline-none",
            "[&_[data-settings-page-scroll]>*]:max-w-182",
          )}
        >
          {parent ? (
            <div className="mx-auto w-full max-w-182 px-6 pt-7">
              <Link
                to={parent}
                onClick={keepFocus}
                className="-ms-1 mb-1 inline-flex items-center gap-0.5 rounded-md pe-1 text-sm text-muted-foreground hover:text-foreground"
              >
                <ChevronLeft size={14} />
                {m(SETTINGS_SECTION_LABELS[parent])}
              </Link>
            </div>
          ) : null}
          <div
            className={cn(
              "mx-auto grid w-full max-w-182 min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 px-6 [&>h2]:m-0 [&>h2]:max-w-none [&>h2]:p-0 [&>h2]:wrap-break-word",
              parent ? "pt-0" : "pt-7",
            )}
          >
            <SettingsSectionHeading section={heading} />
            <div
              ref={setHeaderActionSlot}
              data-settings-header-action
              className="flex shrink-0 items-center empty:hidden"
            />
          </div>
          {pathname === "/settings/appearance" ? <AppIconSetting /> : null}
          {pathname === ADVANCED ? (
            <div className="min-h-0 flex-1 overflow-y-auto">
              <WorkspacePageContainer className="max-w-182">
                <SettingsGroup>
                  {advancedRows
                    .filter((path) => path !== "/settings/secrets" || secrets)
                    .map((path) => (
                      <Link
                        key={path}
                        to={path}
                        onClick={keepFocus}
                        className="flex min-h-14 items-center justify-between gap-4 px-5 py-3 first:rounded-t-2xl last:rounded-b-2xl hover:bg-foreground/4"
                      >
                        <span className="min-w-0">
                          <span className="block font-medium">
                            {m(SETTINGS_SECTION_LABELS[path])}
                          </span>
                          <span className="block text-xs text-muted-foreground">
                            {descriptions[path]}
                          </span>
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-muted-foreground" />
                      </Link>
                    ))}
                </SettingsGroup>
              </WorkspacePageContainer>
            </div>
          ) : (
            <SettingsHeaderActionSlot value={headerActionSlot}>{children}</SettingsHeaderActionSlot>
          )}
        </section>
      </div>
    </SidebarInset>
  );
}
