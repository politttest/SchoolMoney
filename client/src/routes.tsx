import type { RouteObject } from 'react-router-dom';
import { GuestOnly, RequireAdmin, RequireParent } from './auth/guards';
import { AdminLayout } from './components/layout/AdminLayout';
import { AppLayout } from './components/layout/AppLayout';
import { AccountPage } from './pages/AccountPage';
import { AdminContactPage } from './pages/admin/AdminContactPage';
import { AdminPage } from './pages/admin/AdminPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AuthPage } from './pages/AuthPage';
import { ChatPage } from './pages/ChatPage';
import { ClassIndexPage, ClassPage } from './pages/ClassPage';
import { DashboardPage } from './pages/DashboardPage';
import { FundraiserFormPage } from './pages/FundraiserFormPage';
import { FundraiserPage } from './pages/FundraiserPage';
import { FundraisersListPage } from './pages/FundraisersListPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ReportsPage } from './pages/ReportsPage';
import { WalletPage } from './pages/WalletPage';

/**
 * All screens (Figma page "Ekrany"):
 * 01 Rejestracja   -> /login, /register
 * 02 Pulpit        -> /
 * 03 Zbiórka       -> /fundraisers/:id         (05 Wpłata = modal on this page)
 * 04 Nowa zbiórka  -> /fundraisers/new, /fundraisers/:id/edit
 * 06 Klasa         -> /classes/:id
 * 07 Moje konto    -> /account
 * 08 Portfel       -> /wallet
 * 09 Raporty       -> /reports
 * 10 Czat          -> /chat/:conversationId?
 * 11 Panel Admina  -> /admin/*
 */
export const routes: RouteObject[] = [
  {
    path: '/login',
    element: (
      <GuestOnly>
        <AuthPage mode="login" />
      </GuestOnly>
    ),
  },
  {
    path: '/register',
    element: (
      <GuestOnly>
        <AuthPage mode="register" />
      </GuestOnly>
    ),
  },
  {
    element: (
      <RequireParent>
        <AppLayout />
      </RequireParent>
    ),
    children: [
      { path: '/', element: <DashboardPage /> },
      { path: '/fundraisers', element: <FundraisersListPage /> },
      { path: '/fundraisers/new', element: <FundraiserFormPage /> },
      { path: '/fundraisers/:id', element: <FundraiserPage /> },
      { path: '/fundraisers/:id/edit', element: <FundraiserFormPage /> },
      { path: '/classes', element: <ClassIndexPage /> },
      { path: '/classes/:id', element: <ClassPage /> },
      { path: '/account', element: <AccountPage /> },
      { path: '/wallet', element: <WalletPage /> },
      { path: '/reports', element: <ReportsPage /> },
      { path: '/chat', element: <ChatPage /> },
      { path: '/chat/:conversationId', element: <ChatPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
  {
    path: '/admin',
    element: (
      <RequireAdmin>
        <AdminLayout />
      </RequireAdmin>
    ),
    children: [
      { index: true, element: <AdminPage /> },
      { path: 'users', element: <AdminPage /> },
      { path: 'treasurers', element: <AdminPage /> },
      { path: 'fundraisers', element: <AdminPage /> },
      { path: 'reports', element: <AdminReportsPage /> },
      { path: 'contact', element: <AdminContactPage /> },
      { path: 'contact/:conversationId', element: <AdminContactPage /> },
    ],
  },
];
