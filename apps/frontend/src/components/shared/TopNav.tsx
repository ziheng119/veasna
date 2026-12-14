'use client';
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "../ui/button";
import { BarChart3, DatabaseBackup, LogOut, RefreshCw, SlidersHorizontal, UserCog } from "lucide-react";
import { useUserStore } from "@/stores/useUserStore";
import { useRealtimeStore } from "@/stores/useRealtimeStore";
import { NAVIGATION, can, canAccessPage, isAdmin, permissionsOf } from "@/lib/permissions";
import { useFormOptionsStore } from "@/stores/useFormOptionsStore";
import { formatDayLabel } from "@/helper/format_date";
import { MENU_TRIGGER } from "@/lib/motion";
import GuideButton from "@/components/guide/GuideButton";
import AccountMenu, { AccountMenuItem } from "./AccountMenu";
import SearchBar from "./SearchBar";
import PermissionSummary from "./PermissionSummary";
import PageMenu from "./PageMenu";

const MIN_SPIN_MS = 600;

export default function TopNav() {
  const user = useUserStore((state) => state.user);
  const removeUser = useUserStore((state) => state.removeUser);
  const router = useRouter();
  const [isRefreshing, setIsRefreshing] = useState(false);
  // The icon keeps turning until it finishes a full turn after the refresh ends, so it never
  // stops (or starts) mid-turn with a jump.
  const [spinning, setSpinning] = useState(false);

  const pathname = usePathname();
  // Form choices change rarely (Station data page), so reload them on each page change.
  useEffect(() => {
    void useFormOptionsStore.getState().load();
  }, [pathname]);

  // Every open list (and Analytics) reloads, along with the form choices. The icon spins for at
  // least MIN_SPIN_MS so the click visibly registered even when the host answers at once.
  const handleRefresh = async () => {
    setIsRefreshing(true);
    setSpinning(true);
    useRealtimeStore.getState().requestRefresh();
    try {
      await Promise.all([
        useFormOptionsStore.getState().load(),
        new Promise(resolve => setTimeout(resolve, MIN_SPIN_MS)),
      ]);
    } finally {
      setIsRefreshing(false);
      // Reduced motion: no animation runs, so there is no turn to wait for.
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) setSpinning(false);
    }
  }

  const handleLoginClick = () => {
    router.push("/login");
  };

  const handleLogout = () => {
    removeUser();
    router.push("/login");
  };

  // Pharmacy's own pages (e.g. its Dashboard) count as Pharmacy.
  const isActive = (path: string) =>
    pathname === path || (path === "/pharmacy" && pathname.startsWith("/pharmacy/"));
  const pageLinks = NAVIGATION.filter(item => canAccessPage(user, item.href));

  const linkBaseClass = "rounded-md px-2 py-2 xl:px-3 text-sm font-semibold transition-[color,background-color,transform] duration-200 hover:-translate-y-px active:translate-y-0 active:scale-95 motion-reduce:transform-none";
  const activeLinkClass = "bg-primary/10 text-primary";
  const inactiveLinkClass = "text-muted-foreground hover:bg-accent hover:text-foreground";

  // Only what this account can open; the rest is not shown at all.
  const menuItems: AccountMenuItem[] = [
    ...(can(user, "analytics") ? [{ label: "Analytics", icon: BarChart3, onSelect: () => router.push("/analytics") }] : []),
    ...(isAdmin(user?.role) ? [
      { label: "Station data", icon: SlidersHorizontal, onSelect: () => router.push("/station-data") },
      { label: "Backups", icon: DatabaseBackup, onSelect: () => router.push("/backups") },
      { label: "Accounts", icon: UserCog, onSelect: () => router.push("/accounts") },
    ] : []),
    { label: "Logout", icon: LogOut, onSelect: handleLogout, separated: true,
      description: "Anything typed but not saved stays on this device as a draft for a day." },
  ];

  // What a non-admin account may do, so staff know why something isn't there (in the account menu).
  const accountNote = user?.role === "user"
    ? <PermissionSummary allowed={permissionsOf(user)} />
    : undefined;

  return (
    <nav className="sticky top-0 z-40 border-b border-border bg-card/95 backdrop-blur">
      <div className="mx-auto flex w-full max-w-[1600px] items-center justify-between gap-2 px-3 py-2 md:px-4 md:py-3 xl:px-6">
        {/* Search for anyone in today's clinic, then the page links: on phones folded into one
            button naming the current page, so the bar stays one row. */}
        <div className="flex min-w-0 items-center gap-2 md:gap-3">
          {user?.token && <SearchBar />}
          {pageLinks.length > 0 && <PageMenu links={pageLinks} isActive={isActive} className="md:hidden" />}
          <div className="hidden flex-wrap items-center gap-1 md:flex" data-tour="nav">
            {pageLinks.map(item => (
              <Link key={item.href} href={item.href}
                className={`${linkBaseClass} ${isActive(item.href) ? activeLinkClass : inactiveLinkClass}`}>
                {item.label}
              </Link>
            ))}
          </div>
        </div>

        {/* Refresh Button */}
        <div className="flex shrink-0 items-center gap-1.5 md:gap-3">
          <Button
            onClick={handleRefresh}
            disabled={isRefreshing}
            variant="ghost"
            size="icon"
            className="group text-foreground hover:bg-accent"
            title="Refresh data"
            aria-label="Refresh data"
          >
            <RefreshCw
            aria-hidden="true"
            onAnimationIteration={() => { if (!isRefreshing) setSpinning(false); }}
            className={`size-4 ${spinning ? 'animate-spin motion-reduce:animate-none' : ''}`}
            />
          </Button>
          {user?.token ? (
            <AccountMenu username={user.username} items={menuItems} note={accountNote} />
          ) : (
            <Button onClick={handleLoginClick} variant="outline" className={MENU_TRIGGER}>
              Login
            </Button>
          )}
          {/* Last in the bar: the right-hand corner. */}
          {user?.token && <GuideButton />}
        </div>
      </div>
      {user?.role === "user" && user.screening_date && (
        <p className="mx-auto w-full max-w-[1600px] px-3 pb-2 text-xs text-muted-foreground md:px-4 xl:px-6">
          Screening day {formatDayLabel(user.screening_date)}
        </p>
      )}
    </nav>
  );
}
