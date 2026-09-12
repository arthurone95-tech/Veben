"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import * as React from "react";
import {
  ActivityIcon,
  BoxesIcon,
  CableIcon,
  FolderIcon,
  HistoryIcon,
  LogOutIcon,
  MoonIcon,
  PlusIcon,
  SearchIcon,
  ScrollTextIcon,
  SettingsIcon,
  SunIcon,
  XIcon,
} from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { listWorkspacesAction } from "@/lib/actions/workspaces";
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

const NAV = [
  { label: "Projects", href: "/projects", icon: FolderIcon },
  { label: "Blueprint", href: "/blueprint", icon: ScrollTextIcon },
  { label: "Drift", href: "/drift", icon: ActivityIcon },
  { label: "As-Built", href: "/as-built", icon: BoxesIcon },
  { label: "Connections", href: "/connections", icon: CableIcon },
  { label: "History", href: "/history", icon: HistoryIcon },
];

function AppNav() {
  const pathname = usePathname();
  return (
    <SidebarGroup>
      <SidebarGroupLabel>Workspace</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {NAV.map((item) => (
            <SidebarMenuItem key={item.href}>
              <SidebarMenuButton
                render={<a href={item.href} />}
                isActive={pathname === item.href}
              >
                <item.icon />
                <span>{item.label}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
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
  return (
    <Select value={current ? value : undefined} onValueChange={(v) => v && onChange(v)}>
      <SelectTrigger className="w-full" aria-label="Switch workspace">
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
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="w-full justify-start gap-2 px-2" />}>
        <Avatar className="size-7">
          <AvatarFallback className="text-xs">{initial}</AvatarFallback>
        </Avatar>
        <span className="truncate text-sm text-muted-foreground">{email || "Signed in"}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-56">
        <DropdownMenuItem className="cursor-not-allowed text-muted-foreground" disabled>
          <SettingsIcon />
          Settings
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
  const pathname = usePathname();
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
    const dark = document.documentElement.classList.toggle("dark");
    window.localStorage.setItem("veben-theme", dark ? "dark" : "light");
  }

  React.useEffect(() => {
    const sidebar = document.querySelector('[data-slot="sidebar-wrapper"]') as HTMLElement | null;
    const sidebarTrigger = document.querySelector('[data-sidebar="trigger"]') as HTMLElement | null;
    const { toggleSidebar } = useSidebar();
    if (sidebar && sidebarTrigger) {
      const handleClick = (event: MouseEvent) => {
        const target = event.target as Node | null;
        if (target && !sidebar.contains(target) && !sidebarTrigger.contains(target)) {
          toggleSidebar();
        }
      };
      document.addEventListener("click", handleClick);
      return () => document.removeEventListener("click", handleClick);
    }
  }, []);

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
            <span className="text-xs text-muted-foreground capitalize capitalize-normal">{
              activeWorkspaceId ? "Switch workspace" : "Create a workspace"
            }</span>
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
        </SidebarHeader>
        <SidebarContent>
          <AppNav />
        </SidebarContent>
        <SidebarFooter>
          <UserMenu email={userEmail} />
        </SidebarFooter>
      </Sidebar>
      <SidebarInset>
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-background px-4">
          <SidebarTrigger />
          <form className="flex-1" action="/projects" method="get">
            <div className="relative max-w-sm">
              <SearchIcon className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                name="q"
                placeholder="Search projects…"
                aria-label="Search projects"
                className="pl-8"
              />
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