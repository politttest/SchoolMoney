import { Outlet } from 'react-router-dom';
import { NavTabs, NotificationsButton, ThemeToggle, TopBarShell, UserMenu, type NavItem } from './TopBar';

const nav: NavItem[] = [
  { to: '/admin', label: 'Przegląd', end: true },
  { to: '/admin/users', label: 'Użytkownicy' },
  { to: '/admin/treasurers', label: 'Skarbnicy' },
  { to: '/admin/fundraisers', label: 'Zbiórki' },
  { to: '/admin/reports', label: 'Raporty' },
  { to: '/admin/contact', label: 'Kontakt' },
];

export function AdminLayout() {
  return (
    <div className="min-h-screen bg-app">
      <TopBarShell
        left={<span className="hidden rounded-[8px] bg-raised px-2.5 py-[7px] text-[13px] font-semibold whitespace-nowrap sm:inline">Panel systemu</span>}
        nav={<NavTabs items={nav} />}
        right={
          <>
            <NotificationsButton />
            <ThemeToggle />
            <UserMenu subtitle="Cały system" />
          </>
        }
      />
      <main className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-8 md:px-10 xl:px-[100px]">
        <Outlet />
      </main>
    </div>
  );
}
