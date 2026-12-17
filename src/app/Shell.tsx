import { Link, NavLink, Outlet, Navigate, useLocation } from 'react-router-dom';
import { useSession } from './session';
import { Button, Loading } from '../components';

export function Shell() {
  const { session, api, refresh, ready } = useSession();
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <header className="sticky top-0 z-10 border-b border-line/70 bg-bg/80 backdrop-blur">
        <nav aria-label="Main" className="mx-auto flex h-12 max-w-5xl items-center justify-between px-5 text-[14px]">
          <Link to="/" className="font-semibold tracking-tight">Secret Santa, Sorted</Link>
          <div className="flex items-center gap-5">
            <NavLink to="/about" className="text-muted hover:text-fg">About</NavLink>
            {ready && session ? (
              <>
                <NavLink to="/groups" className="text-muted hover:text-fg">My groups</NavLink>
                <Button variant="ghost" className="min-h-8 px-3 text-[14px]" onClick={async () => { await api?.signOut(); await refresh(); }}>Sign out</Button>
              </>
            ) : ready ? <NavLink to="/sign-in" className="text-accent">Sign in</NavLink> : null}
          </div>
        </nav>
      </header>
      <main id="main"><Outlet /></main>
      <footer className="mt-24 border-t border-line/70 py-8 text-center text-[13px] text-muted">
        Built for the AWS winter hackathon. Names stay secret until you choose to share them.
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
