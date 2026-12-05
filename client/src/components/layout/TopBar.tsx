import type { ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { Bell, LogOut, Moon, Sun, UserRound } from 'lucide-react';
import { useAuth } from '../../auth/AuthContext';
import { cn } from '../../lib/cn';
import { initials } from '../../lib/format';
import { useTheme } from '../../theme/theme';
import { Avatar } from '../ui/feedback';
import { Dropdown, MenuItem } from './Dropdown';
import { Logo } from './Logo';

export type NavItem = { to: string; label: string; end?: boolean };

export function NavTabs({ items }: { items: NavItem[] }) {
  return (
    <nav aria-label="Główna nawigacja" className="flex items-center gap-1 overflow-x-auto">
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          className={({ isActive }) =>
            cn(
              'rounded-[8px] px-3.5 py-[9px] text-sm whitespace-nowrap transition',
              isActive ? 'bg-accent font-semibold text-on-accent' : 'font-medium text-muted hover:bg-raised hover:text-fg',
            )
          }
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}

export function IconButton({ label, onClick, children }: { label: string; onClick?: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-[38px] items-center justify-center rounded-[8px] border border-line text-fg transition hover:bg-raised"
    >
      {children}
    </button>
  );
}

export function ThemeToggle() {
  const { theme, toggle } = useTheme();
  return (
    <IconButton label={theme === 'dark' ? 'Włącz jasny motyw' : 'Włącz ciemny motyw'} onClick={toggle}>
      {theme === 'dark' ? <Sun className="size-[18px]" /> : <Moon className="size-[18px]" />}
    </IconButton>
  );
}

export function NotificationsButton() {
  return (
    <Dropdown
      label="Powiadomienia"
      align="right"
      trigger={({ toggle }) => (
        <IconButton label="Powiadomienia" onClick={toggle}>
          <Bell className="size-[18px]" />
        </IconButton>
      )}
    >
      {() => <p className="px-3 py-4 text-sm text-muted">Brak nowych powiadomień</p>}
    </Dropdown>
  );
}

export function UserMenu({ subtitle, accountPath }: { subtitle: string; accountPath?: string }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  if (!user) return null;
  return (
    <Dropdown
      label="Menu użytkownika"
      align="right"
      trigger={({ toggle, open }) => (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          aria-label="Menu użytkownika"
          className={cn('flex items-center gap-2 rounded-[8px] px-2 py-[3px] transition hover:bg-raised', open && 'bg-raised')}
        >
          <Avatar text={initials(user.firstName, user.lastName)} />
          <span className="hidden flex-col text-left leading-tight lg:flex">
            <span className="text-[13px] font-semibold">
              {user.firstName} {user.lastName}
            </span>
            <span className="text-xs text-muted">{subtitle}</span>
          </span>
        </button>
      )}
    >
      {(close) => (
        <>
          {accountPath && (
            <MenuItem icon={<UserRound className="size-4" />} onClick={() => (close(), navigate(accountPath))}>
              Moje konto
            </MenuItem>
          )}
          <MenuItem
            danger
            icon={<LogOut className="size-4" />}
            onClick={() => {
              close();
              logout();
              navigate('/login');
            }}
          >
            Wyloguj
          </MenuItem>
        </>
      )}
    </Dropdown>
  );
}

/** 72px top bar from Figma: left (logo + context), center (tabs), right (actions). */
export function TopBarShell({ left, nav, right }: { left: ReactNode; nav: ReactNode; right: ReactNode }) {
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-sunken print:hidden">
      <div className="mx-auto flex h-[72px] max-w-[1440px] items-center gap-4 px-4 md:px-10 xl:px-[100px]">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <Logo className="shrink-0" />
          {left}
        </div>
        <div className="hidden md:block">{nav}</div>
        <div className="flex flex-1 items-center justify-end gap-2">{right}</div>
      </div>
      <div className="border-t border-line px-4 py-2 md:hidden">{nav}</div>
    </header>
  );
}
