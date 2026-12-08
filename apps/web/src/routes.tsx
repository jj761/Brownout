import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router';
import { App } from './App';
import { NotFound } from './pages/NotFound';
import { RouteError } from './pages/RouteError';

/** Lazily loads a page module whose default export is the page component. */
function page(load: () => Promise<{ default: ComponentType }>): RouteObject['lazy'] {
  return async () => ({ Component: (await load()).default });
}

export const routes: RouteObject[] = [
  {
    path: '/',
    Component: App,
    ErrorBoundary: RouteError,
    children: [
      { index: true, lazy: page(() => import('./pages/Landing')) },
      { path: 'play', lazy: page(() => import('./pages/Play')) },
      { path: 'designs', lazy: page(() => import('./pages/Designs')) },
      { path: 'designs/:id', lazy: page(() => import('./pages/DesignEditor')) },
      { path: 's/:slug', lazy: page(() => import('./pages/Share')) },
      { path: 'challenges', lazy: page(() => import('./pages/Challenges')) },
      { path: 'challenges/:slug', lazy: page(() => import('./pages/Challenge')) },
      { path: 'challenges/:slug/leaderboard', lazy: page(() => import('./pages/Leaderboard')) },
      { path: 'submissions/:id', lazy: page(() => import('./pages/Submission')) },
      { path: '*', Component: NotFound },
    ],
  },
];
