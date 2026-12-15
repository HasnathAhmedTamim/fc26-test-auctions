"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Container } from "@/components/layout/container";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { Button } from "@/components/ui/button";
import { AdminSetupGuide } from "@/components/features/admin/admin-setup-guide";
import { AdminPanelProvider, useAdminPanelContext } from "@/components/features/admin/admin-panel-context";
import { BadgesTab } from "@/components/features/admin/badges-tab";
import { RoomsTab } from "@/components/features/admin/rooms-tab";
import { RosterTab } from "@/components/features/admin/roster-tab";
import { TournamentsTab } from "@/components/features/admin/tournaments-tab";
import { UsersTab } from "@/components/features/admin/users-tab";

const ADMIN_TABS = [
  { id: "rooms", label: "Rooms" },
  { id: "roster", label: "Roster" },
  { id: "tournaments", label: "Tournaments" },
  { id: "badges", label: "Badges" },
  { id: "users", label: "Users" },
] as const;

type AdminTabId = (typeof ADMIN_TABS)[number]["id"];

function AdminPanelShell() {
  const { activeAdminView, setActiveAdminView } = useAdminPanelContext();

  // Restore the selected tab from ?tab= on first load.
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    if (tab && ADMIN_TABS.some((t) => t.id === tab)) {
      setActiveAdminView(tab as AdminTabId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function selectView(id: AdminTabId) {
    setActiveAdminView(id);
    const url = new URL(window.location.href);
    url.searchParams.set("tab", id);
    window.history.replaceState(window.history.state, "", url);
  }

  function onTabKeyDown(event: React.KeyboardEvent, id: AdminTabId) {
    const index = ADMIN_TABS.findIndex((t) => t.id === id);
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % ADMIN_TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + ADMIN_TABS.length) % ADMIN_TABS.length;
    if (next < 0) return;
    event.preventDefault();
    selectView(ADMIN_TABS[next].id);
    document.getElementById(`admin-tab-${ADMIN_TABS[next].id}`)?.focus();
  }

  return (
    <Container className="py-10">
      <Breadcrumbs />
      <h1 className="text-3xl">Admin Panel</h1>
      <p className="mt-2 text-slate-400">
        Create rooms, control live auctions, and manually fix any squad ownership issue.
      </p>

      <AdminSetupGuide />

      <div className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-4">
        <p className="text-xs uppercase tracking-[0.2em] text-slate-400">Control Center</p>
        <div role="tablist" aria-label="Admin sections" className="mt-3 flex flex-wrap gap-2">
          {ADMIN_TABS.map((tab) => {
            const selected = activeAdminView === tab.id;
            return (
              <Button
                key={tab.id}
                id={`admin-tab-${tab.id}`}
                type="button"
                role="tab"
                size="sm"
                aria-selected={selected}
                aria-controls="admin-tabpanel"
                tabIndex={selected ? 0 : -1}
                variant={selected ? "default" : "outline"}
                onClick={() => selectView(tab.id)}
                onKeyDown={(event) => onTabKeyDown(event, tab.id)}
              >
                {tab.label}
              </Button>
            );
          })}
          <Button asChild size="sm" variant="outline" className="border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/10">
            <Link href="/admin/settings">Settings</Link>
          </Button>
        </div>
        <p className="mt-3 text-xs text-slate-400">Showing one section at a time to reduce admin overload.</p>
      </div>

      <div id="admin-tabpanel" role="tabpanel" aria-labelledby={`admin-tab-${activeAdminView}`}>
      {activeAdminView === "rooms" ? <RoomsTab /> : null}
      {activeAdminView === "roster" ? <RosterTab /> : null}
      {activeAdminView === "tournaments" ? <TournamentsTab /> : null}
      {activeAdminView === "badges" ? <BadgesTab /> : null}
      {activeAdminView === "users" ? <UsersTab /> : null}
      </div>
    </Container>
  );
}

export function AdminPanel() {
  return (
    <AdminPanelProvider>
      <AdminPanelShell />
    </AdminPanelProvider>
  );
}
