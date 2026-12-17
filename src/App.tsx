import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import { SessionProvider } from './app/session';
import { routes } from './app/routes';

const router = createBrowserRouter(routes);

export default function App() {
  return (
    <SessionProvider>
      <RouterProvider router={router} />
    </SessionProvider>
  );
}
