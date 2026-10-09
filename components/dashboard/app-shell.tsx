"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import { cn } from "cn";
import {
  ActivityIcon,
  BookOpenIcon,
  BoxesIcon,
  CableIcon,
  ChevronsUpDownIcon,
  FolderIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  MoonIcon,
  PlusIcon,
  ScrollTextIcon,
  SearchIcon,
  SettingsIcon,
  SparklesIcon,
  SunIcon,
  UserIcon,
  XIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
import { getStoredPreference, resolveTheme, setThemePreference } from "@/components/shared/theme-preference";
import { buildDashboardNav, GENERAL_NAV, isNavItemActive, type NavItem } from "@/lib/utils/dashboard-nav";
import { isProjectsPath, projectIdInPath, sectionFromProjectPath } from "@/lib/utils/project-paths";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { BrandLogo } from "@/components/shared/brand-logo";
import { CreateWorkspaceDialog } from "@/components/shared/create-workspace-dialog";

const SECTION_ICONS: Record<string, typeof ActivityIcon> = {
  // The project root, listed so there is a way back to it from inside a project.
  "": LayoutDashboardIcon,
  blueprint: ScrollTextIcon,
  drift: ActivityIcon,
  "as-built": BoxesIcon,
  inspect: SearchIcon,
  history: HistoryIcon,
};



const ITEM_ICONS: Record<string, typeof ActivityIcon> = {
  "/overview": LayoutDashboardIcon,
  "/projects": FolderIcon,
  "/connections": CableIcon,
  "/pricing": SparklesIcon,
  "/settings": SettingsIcon,
};

function iconFor(item: NavItem, override?: typeof ActivityIcon) {
  if (override) return override;
  // A nested row renders no icon at all: it is indented under its parent section
  // and an icon of its own would read as a section beside the others.
  if (item.nested) return undefined;
  // An empty section slug is the project root, so the test is on the section key
  // being present, not on it being non-empty.
  return (item.section !== undefined ? SECTION_ICONS[item.section] : undefined) ?? ITEM_ICONS[item.href];
}

/** Prefix match, for links with no project scoping (Settings, Docs). */
function isActivePath(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Help/Support link that remembers where the user clicked from, so the docs
 *  back control can return them to that exact page (e.g. Drift, As-Built). */
function docsReturnHref(pathname: string) {
  if (pathname.startsWith("/docs")) return "/docs";
  return `/docs?from=${encodeURIComponent(pathname)}`;
}


function AppNav() {
  const pathname = usePathname() ?? "";
  // Project sections follow the URL. They are absent on workspace-level pages,
  // where the project rows and the workspace context already say which project
  // is meant, and listing a remembered project's sections there was noise.
  const items = buildDashboardNav(
    projectIdInPath(pathname),
    sectionFromProjectPath(pathname),
    isProjectsPath(pathname),
  );

  const groups: { key: NavItem["group"]; label: string }[] = [
    { key: "workspace", label: "Workspace" },
    { key: "project", label: "Project" },
    { key: "connections", label: "Connections" },
  ];

  return (
    <>
      {groups.map((group) => {
        const groupItems = items.filter((item) => item.group === group.key);
        if (groupItems.length === 0) return null;
        return (
          <SidebarGroup key={group.key}>
            <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {groupItems.map((item) => {
                  const Icon = iconFor(item);
                  const active = isNavItemActive(pathname, item);
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton
                        render={<Link href={item.href} />}
                        isActive={active}
                        // A nested row is indented and drops its own icon so the
                        // sidebar shows it belongs to the section above it rather
                        // than being a seventh section beside the others.
                        className={item.nested ? "gap-2 pl-8 text-muted-foreground" : undefined}
                        data-nested={item.nested ? "true" : undefined}
                      >
                        {Icon ? <Icon /> : null}
                        <span>{item.label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        );
      })}
    </>
  );
}

/** General actions separated from Workspace navigation (Phase 4). */
function AppGeneralNav() {
  const pathname = usePathname() ?? "";
  const checkoutActive = pathname === "/pricing" || pathname === "/billing";
  const docsHref = docsReturnHref(pathname);
  const docsItem: NavItem = { label: "Help / Support", href: docsHref, group: "general" };
  const items: { item: NavItem; active: boolean }[] = [
    { item: GENERAL_NAV[0], active: checkoutActive },
    { item: GENERAL_NAV[1], active: isActivePath(pathname, "/settings") },
    { item: docsItem, active: isActivePath(pathname, "/docs") },
  ];
  return (
    <>
      <SidebarSeparator />
      <SidebarGroup>
        <SidebarGroupLabel>General</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {items.map(({ item, active }) => {
              // The docs href carries a `from` query, so it never matches a
              // static icon map entry; pass the icon explicitly instead.
              const Icon = iconFor(item, item.href.startsWith("/docs") ? BookOpenIcon : undefined);
              return (
                <SidebarMenuItem key={item.label}>
                  <SidebarMenuButton render={<Link href={item.href} />} isActive={active}>
                    {Icon ? <Icon /> : null}
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              );
            })}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </>
  );
}

function WorkspaceSwitcher({
  workspaces,
  value,
  onChange,
}: {
  workspaces: { id: string; name: string }[];
  value?: string | null;
  onChange: (value: string) => void;
}) {
  const current = workspaces.find((w) => w.id === value) ?? null;
  // Always pass a concrete string so the Base UI Select never flips between
  // uncontrolled (undefined) and controlled while workspaces load (docs/14).
  const selected = current ? current.id : "none";
  return (
    <Select value={selected} onValueChange={(v) => v && v !== "none" && onChange(v)}>
      <SelectTrigger id="workspace-switcher" className="w-full" aria-label="Switch workspace">
        <SelectValue placeholder="Select workspace">{current?.name}</SelectValue>
      </SelectTrigger>
      <SelectContent>
        {workspaces.map((w) => (
          <SelectItem key={w.id} value={w.id}>
            {w.name}
          </SelectItem>
        ))}
        {workspaces.length === 0 ? (
          <SelectItem value="none" disabled>
            Create a workspace first
          </SelectItem>
        ) : null}
      </SelectContent>
    </Select>
  );
}

function UserMenu({ email }: { email: string }) {
  const router = useRouter();
  const initial = (email || "?").charAt(0).toUpperCase();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        id="user-menu-trigger"
        render={<Button variant="ghost" size="sm" className="w-full justify-start gap-2 px-2" />}
      >
        <Avatar className="size-7">
          <AvatarFallback className="text-xs">{initial}</AvatarFallback>
        </Avatar>
        <span className="truncate text-sm text-muted-foreground">{email || "Signed in"}</span>
        <ChevronsUpDownIcon className="ml-auto size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-60">
        <div className="flex items-center gap-2 px-2 py-1.5">
          <Avatar className="size-8">
            <AvatarFallback className="text-xs">{initial}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{email || "Signed in"}</p>
            <p className="text-xs text-muted-foreground">Veben account</p>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="cursor-pointer" onClick={() => router.push("/settings")}>
          <UserIcon />
          Account
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          className="cursor-pointer text-destructive focus:text-destructive"
          onClick={async () => {
            const supabase = createClient();
            await supabase.auth.signOut();
            router.push("/login");
            router.refresh();
          }}
        >
          <LogOutIcon />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function MobileSidebarClose() {
  const { toggleSidebar } = useSidebar();
  return (
    <Button variant="ghost" size="icon-sm" aria-label="Close sidebar" onClick={toggleSidebar}>
      <XIcon />
    </Button>
  );
}

/**
 * Desktop hover-preview on the hamburger: while the offcanvas sidebar is
 * collapsed, hovering the trigger shows a transient navigation preview that
 * stays open while the pointer is over the trigger or the panel. Leaving both
 * hides it after a short delay so a slow pointer crossing the gap between the
 * hamburger and the panel still gets a chance to click (docs/16 §4). Clicking
 * the trigger still opens/pins the real sidebar; on tablet/mobile the Sheet is
 * closed by its own blurred backdrop or Escape.
 */
function DesktopNavPreview() {
  const { isMobile, open } = useSidebar();
  const [hovering, setHovering] = React.useState(false);
  const hideTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = !isMobile && !open && hovering;

  const enter = React.useCallback(() => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
    setHovering(true);
  }, []);

  const leave = React.useCallback(() => {
    // Keep the preview alive long enough for the pointer to cross the small
    // gap between the trigger and the panel; re-entering cancels the timer.
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setHovering(false), 300);
  }, []);

  React.useEffect(
    () => () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    [],
  );

const pathname = usePathname() ?? "";
  const checkoutActive = pathname === "/pricing" || pathname === "/billing";
  const previewItems: { item: NavItem; active: boolean }[] = [
    ...buildDashboardNav(
      projectIdInPath(pathname),
      sectionFromProjectPath(pathname),
      isProjectsPath(pathname),
    ).map((item) => ({
      item,
      active: isNavItemActive(pathname, item),
    })),
    { item: GENERAL_NAV[0], active: checkoutActive },
    { item: GENERAL_NAV[1], active: isActivePath(pathname, "/settings") },
    {
      item: { label: "Help / Support", href: docsReturnHref(pathname), group: "general" },
      active: isActivePath(pathname, "/docs"),
    },
  ];

  return (
    <div className="relative" onMouseEnter={enter} onMouseLeave={leave}>
      <SidebarTrigger />
      {show ? (
        <div
          role="navigation"
          aria-label="Sidebar preview"
          className="absolute top-full left-0 z-50 mt-2 w-64 rounded-xl border border-border bg-sidebar p-2 text-sidebar-foreground shadow-lg ring-1 ring-foreground/10"
        >
          <div className="flex items-center gap-2 px-2 pt-1 pb-2">
            <BrandLogo iconClassName="size-5" />
          </div>
          <SidebarSeparator className="mx-0" />
          <ul className="flex flex-col gap-0.5 py-1">
            {previewItems.map(({ item, active }) => {
              const Icon = iconFor(
                item,
                item.href.startsWith("/docs") ? BookOpenIcon : undefined,
              );
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
                      // Matches the real sidebar: a nested row is indented and
                      // carries no icon, so the preview and the sidebar agree.
                      item.nested && "pl-8",
                      active
                        ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                        : "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                    )}
                  >
                    {Icon ? <Icon /> : null}
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
          <SidebarSeparator className="mx-0" />
        </div>
      ) : null}
    </div>
  );
}

export function AppShell({
  workspaceId,
  userEmail,
  children,
}: {
  workspaceId: string | null;
  userEmail: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname() ?? "";
  const searchParams = useSearchParams();
  const wsParam = searchParams.get("ws");
  const [workspaces, setWorkspaces] = React.useState<{ id: string; name: string }[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = React.useState<string | null>(wsParam);

  React.useEffect(() => {
    listWorkspacesAction().then((rows) => {
      const list = rows.map((r) => ({ id: r.id, name: r.name }));
      setWorkspaces(list);
      const active = list.some((w) => w.id === wsParam) ? wsParam : (list[0]?.id ?? null);
      setActiveWorkspaceId(active);
    });
  }, [wsParam]);

  function changeWorkspace(value: string) {
    const params = new URLSearchParams(searchParams.toString());
    params.set("ws", value);
    router.push(`${pathname}?${params.toString()}`);
  }

  const [createOpen, setCreateOpen] = React.useState(false);

  function toggleTheme() {
    const next = resolveTheme(getStoredPreference()) === "dark" ? "light" : "dark";
    setThemePreference(next);
  }

  return (
    <SidebarProvider>
      <Sidebar collapsible="offcanvas">
        <SidebarHeader>
          <div className="flex items-center justify-between px-2 pb-1 pt-1">
            <BrandLogo iconClassName="size-5" />
            <MobileSidebarClose />
          </div>
          <div className="px-2 pb-1">
            <WorkspaceSwitcher
              workspaces={workspaces}
              value={activeWorkspaceId ?? workspaceId ?? null}
              onChange={changeWorkspace}
            />
          </div>
          <div className="px-2 pb-1">
            <Button
              variant="outline"
              className="h-8 w-full justify-start gap-2"
              onClick={() => setCreateOpen(true)}
              disabled={!activeWorkspaceId}
            >
              <PlusIcon />
              New workspace
            </Button>
            <span className="text-xs text-muted-foreground">
              {activeWorkspaceId ? "Switch workspace" : "Create a workspace"}
            </span>
            <CreateWorkspaceDialog
                open={createOpen}
                onOpenChange={setCreateOpen}
                onCreated={(ws) =>
                    setWorkspaces((prev) =>
                      prev.some((w) => w.id === ws.id) ? prev : [...prev, ws],
                    )
                  }
                />
          </div>
          {/*
            Project switching belongs to the project-scoped layout inside
            `/projects/[projectId]/**`, which has that project's own authorized
            list. The sidebar does not repeat it: it had no workspace-scoped list
            to offer, and deciding *whether* to render it from the pathname made
            the shell's markup depend on a value that is not guaranteed to be
            present on the first client render (docs/14).
          */}
        </SidebarHeader>
        <SidebarContent>
          <AppNav />
          <AppGeneralNav />
        </SidebarContent>
        <SidebarFooter>
          <SidebarSeparator />
          <UserMenu email={userEmail} />
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background px-4">
          <DesktopNavPreview />
          <form className="min-w-0 flex-1" action="/projects" method="get">
            <div className="relative max-w-sm">
              <SearchIcon className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="search-projects"
                name="q"
                placeholder="Search projects…"
                aria-label="Search projects"
                className="pl-8"
              />
              {activeWorkspaceId ? (
                <input type="hidden" name="ws" value={activeWorkspaceId} />
              ) : null}
            </div>
          </form>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Toggle theme"
            className="ml-auto"
            onClick={toggleTheme}
          >
            <SunIcon className="dark:hidden" />
            <MoonIcon className="hidden dark:block" />
          </Button>
        </header>
        <div className="flex min-w-0 flex-1 flex-col p-4 md:p-6">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}