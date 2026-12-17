/** FROZEN CONTRACT: route table. Each feature owns its own `index.tsx` (default export = screen). */
import { lazy, Suspense } from 'react';
import type { RouteObject } from 'react-router-dom';
import { Loading } from '../components';
import { RequireAuth, Shell } from './Shell';

const L = (Comp: React.LazyExoticComponent<React.ComponentType>) => (
  <Suspense fallback={<Loading />}><Comp /></Suspense>
);

const Landing = lazy(() => import('../features/landing'));
const About = lazy(() => import('../features/about'));
const SignIn = lazy(() => import('../features/auth/SignIn'));
const SignUp = lazy(() => import('../features/auth/SignUp'));
const Verify = lazy(() => import('../features/auth/Verify'));
const Reset = lazy(() => import('../features/auth/Reset'));
const Groups = lazy(() => import('../features/groups/GroupList'));
const GroupNew = lazy(() => import('../features/groups/GroupNew'));
const GroupHome = lazy(() => import('../features/groups/GroupHome'));
const Join = lazy(() => import('../features/groups/Join'));
const Wishlist = lazy(() => import('../features/wishlist'));
const Reveal = lazy(() => import('../features/reveal'));
const Messages = lazy(() => import('../features/messages'));
const Gift = lazy(() => import('../features/gift'));
const Pods = lazy(() => import('../features/pods'));
const Ideas = lazy(() => import('../features/ideas'));
const Account = lazy(() => import('../features/account'));
const MyLists = lazy(() => import('../features/lists'));
const ListEdit = lazy(() => import('../features/lists/ListEdit'));
const Following = lazy(() => import('../features/lists/Following'));
const SharedList = lazy(() => import('../features/lists/SharedList'));
const Guides = lazy(() => import('../features/lists/Guides'));

export const routes: RouteObject[] = [
  {
    element: <Shell />,
    children: [
      { path: '/', element: L(Landing) },
      { path: '/about', element: L(About) },
      { path: '/sign-in', element: L(SignIn) },
      { path: '/sign-up', element: L(SignUp) },
      { path: '/verify', element: L(Verify) },
      { path: '/reset', element: L(Reset) },
      { path: '/join/:code', element: L(Join) },
      { path: '/s/:code', element: L(SharedList) },
      {
        element: <RequireAuth />,
        children: [
          { path: '/groups', element: L(Groups) },
          { path: '/groups/new', element: L(GroupNew) },
          { path: '/groups/:id', element: L(GroupHome) },
          { path: '/groups/:id/wishlist', element: L(Wishlist) },
          { path: '/groups/:id/reveal', element: L(Reveal) },
          { path: '/groups/:id/messages', element: L(Messages) },
          { path: '/groups/:id/gift', element: L(Gift) },
          { path: '/groups/:id/ideas', element: L(Ideas) },
          { path: '/pods', element: L(Pods) },
          { path: '/account', element: L(Account) },
          { path: '/lists', element: L(MyLists) },
          { path: '/lists/new', element: L(ListEdit) },
          { path: '/lists/:id', element: L(ListEdit) },
          { path: '/following', element: L(Following) },
          { path: '/guides', element: L(Guides) },
        ],
      },
      { path: '*', element: <p className="p-12 text-center text-muted">This page does not exist. <a className="text-accent" href="/">Go home</a>.</p> },
    ],
  },
];
