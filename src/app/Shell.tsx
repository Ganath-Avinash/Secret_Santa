import { Link, NavLink, Outlet, Navigate, useLocation } from 'react-router-dom';
import { useSession } from './session';
import { useEffect } from 'react';
import { Button, Loading } from '../components';

const TITLES: Record<string, string> = {
  '/': 'Secret Santa, Sorted',
  '/about': 'About',
  '/sign-in': 'Sign in',
  '/sign-up': 'Create account',
  '/verify': 'Verify email',
  '/reset': 'Reset password',
  '/groups': 'My groups',
  '/groups/new': 'Create a group',
};
function titleFor(path: string) {
  if (TITLES[path]) return `${TITLES[path]} · Secret Santa, Sorted`;
  if (path.endsWith('/wishlist')) return 'Wishlist · Secret Santa, Sorted';
  if (path.endsWith('/reveal')) return 'Your person · Secret Santa, Sorted';
  if (path.endsWith('/messages')) return 'Messages · Secret Santa, Sorted';
  if (path.endsWith('/gift')) return 'Gift · Secret Santa, Sorted';
  if (path.startsWith('/join/')) return 'Join a group · Secret Santa, Sorted';
  if (path.startsWith('/groups/')) return 'Group · Secret Santa, Sorted';
  return 'Secret Santa, Sorted';
}

export function Shell() {
  const { session, api, refresh, ready } = useSession();
  const { pathname } = useLocation();
  useEffect(() => { document.title = titleFor(pathname); }, [pathname]);
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="sticky top-0 z-10 border-b border-line/70 bg-bg/80 backdrop-blur">
        <nav aria-label="Main" className="mx-auto flex min-h-12 max-w-5xl flex-wrap items-center justify-between gap-x-4 px-5 text-[14px]">
          <Link to="/" className="inline-flex min-h-11 items-center font-semibold tracking-tight">Secret Santa, Sorted</Link>
          <div className="flex flex-wrap items-center gap-x-4">
            <NavLink to="/about" className="inline-flex min-h-11 items-center text-muted hover:text-fg">About</NavLink>
            {ready && session ? (
              <>
                <NavLink to="/groups" className="inline-flex min-h-11 items-center text-muted hover:text-fg">My groups</NavLink>
                <NavLink to="/lists" className="inline-flex min-h-11 items-center text-muted hover:text-fg">My lists</NavLink>
                <NavLink to="/pods" className="inline-flex min-h-11 items-center text-muted hover:text-fg">Public pods</NavLink>
                <NavLink to="/account" className="inline-flex min-h-11 items-center text-muted hover:text-fg">Account</NavLink>
                <Button variant="ghost" className="min-h-11 px-3 text-[14px]" onClick={async () => { await api?.signOut(); await refresh(); }}>Sign out</Button>
              </>
            ) : ready ? <NavLink to="/sign-in" className="inline-flex min-h-11 items-center text-accent">Sign in</NavLink> : null}
          </div>
        </nav>
      </header>
      <main id="main">{ready ? <Outlet /> : <Loading />}</main>
      <footer className="mt-24 border-t border-line/70 py-8 text-center text-[13px] text-muted">
        Names stay secret until you choose to share them.
      </footer>
    </>
  );
}

export function RequireAuth() {
  const { session, ready } = useSession();
  const loc = useLocation();
  if (!ready) return <Loading />;
  if (!session) return <Navigate to="/sign-in" replace state={{ from: loc.pathname }} />;
  return <Outlet />;
}
