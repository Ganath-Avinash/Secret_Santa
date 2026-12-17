import { render } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { vi } from 'vitest';

export const state: { api: Record<string, unknown>; session: unknown; refresh: () => Promise<void> } = {
  api: {}, session: null, refresh: async () => {},
};
export function mockSession() {
  return { useApi: () => state.api, useSession: () => ({ api: state.api, session: state.session, ready: true, refresh: state.refresh }) };
}

function Where() { const l = useLocation(); return <p data-testid="loc">{l.pathname + l.search}</p>; }

export function renderAt(ui: ReactElement, path: string, entry: string | { pathname: string; state?: unknown } = path) {
  return render(
    <MemoryRouter initialEntries={[entry as string]}>
      <Routes><Route path={path.split('?')[0]} element={ui} /><Route path="*" element={<Where />} /></Routes>
    </MemoryRouter>,
  );
}
export { vi };
