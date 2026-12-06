import { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Check, ChevronDown, Plus, Wallet } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { CreateClassModal } from '../../features/classes/CreateClassModal';
import { formatPLN } from '../../lib/format';
import { Dropdown, MenuItem } from './Dropdown';
import { SelectedClassProvider, useSelectedClass } from './SelectedClass';
import { NavTabs, NotificationsButton, ThemeToggle, TopBarShell, UserMenu, type NavItem } from './TopBar';

function ClassSelector() {
  const { classes, selected, select: setSelected } = useSelectedClass();
  const [creating, setCreating] = useState(false);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();

  // Pages tied to one class follow the selector, so the content always matches "Klasa X ▾".
  const select = (id: string) => {
    setSelected(id);
    if (pathname.startsWith('/classes/')) navigate(`/classes/${id}`);
    else if (/^\/fundraisers\/[^/]+/.test(pathname) && pathname !== '/fundraisers/new') navigate('/fundraisers');
    else if (pathname === '/reports') {
      // drop the explicitly chosen subject so the report switches to the new class
      const type = new URLSearchParams(search).get('type');
      navigate(type ? `/reports?type=${type}` : '/reports');
    }
  };
  return (
    <>
      <Dropdown
        label="Wybór klasy"
        trigger={({ toggle, open }) => (
          <button
            type="button"
            onClick={toggle}
            aria-expanded={open}
            aria-label="Wybór klasy"
            className="flex items-center gap-1.5 rounded-[8px] bg-raised px-2.5 py-[7px] text-[13px] font-semibold whitespace-nowrap"
          >
            {selected ? `Klasa ${selected.name}` : 'Brak klasy'}
            <ChevronDown className="size-4" />
          </button>
        )}
      >
        {(close) => (
          <>
            {classes.map((c) => (
              <MenuItem
                key={c.id}
                active={c.id === selected?.id}
                icon={c.id === selected?.id ? <Check className="size-4" /> : <span className="size-4" />}
                onClick={() => (select(c.id), close())}
              >
                Klasa {c.name}
                <span className="ml-auto text-xs text-muted">{c.isTreasurer ? 'Skarbnik' : c.schoolName}</span>
              </MenuItem>
            ))}
            {classes.length > 0 && <div className="my-1 border-t border-line" />}
            <MenuItem icon={<Plus className="size-4" />} onClick={() => (setCreating(true), close())}>
              Utwórz nową klasę
            </MenuItem>
          </>
        )}
      </Dropdown>
      <CreateClassModal open={creating} onClose={() => setCreating(false)} onCreated={(id) => select(id)} />
    </>
  );
}

function ParentTopBar() {
  const { user } = useAuth();
  const { selected } = useSelectedClass();
  const nav: NavItem[] = [
    { to: '/', label: 'Pulpit', end: true },
    { to: '/fundraisers', label: 'Zbiórki' },
    { to: selected ? `/classes/${selected.id}` : '/classes', label: 'Klasa' },
    { to: '/reports', label: 'Raporty' },
    { to: '/chat', label: 'Czat' },
  ];
  const role = selected?.isTreasurer ? `Skarbnik · ${selected.name}` : 'Rodzic';
  return (
    <TopBarShell
      left={<ClassSelector />}
      nav={<NavTabs items={nav} />}
      right={
        <>
          <Link
            to="/wallet"
            aria-label="Portfel"
            className="hidden items-center gap-[7px] rounded-[8px] border border-line px-3 py-[9px] text-[13px] font-semibold transition hover:bg-raised sm:flex"
          >
            <Wallet className="size-4" />
            {formatPLN(user?.wallet.balance ?? 0)}
          </Link>
          <NotificationsButton />
          <ThemeToggle />
          <UserMenu subtitle={role} accountPath="/account" />
        </>
      }
    />
  );
}

/** Layout for parents/treasurers: top bar + centered content (max 1440, 100px side padding like Figma). */
export function AppLayout() {
  return (
    <SelectedClassProvider>
      <div className="min-h-screen bg-app">
        <ParentTopBar />
        <main className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-8 md:px-10 xl:px-[100px]">
          <Outlet />
        </main>
      </div>
    </SelectedClassProvider>
  );
}
