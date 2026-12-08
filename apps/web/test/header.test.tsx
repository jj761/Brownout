import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { routes } from '../src/routes';

function respond(body: unknown) {
  return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
}

function renderApp(user: unknown = null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => respond({ user })),
  );
  const router = createMemoryRouter(routes, { initialEntries: ['/'] });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.unstubAllGlobals());
afterEach(cleanup);

describe('app shell', () => {
  it('renders the header with main navigation', async () => {
    renderApp();
    expect(await screen.findByRole('link', { name: 'Brownout' })).toBeTruthy();
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav.textContent).toContain('Play');
    expect(nav.textContent).toContain('Challenges');
    expect(nav.textContent).toContain('My designs');
  });

  it('lazy-loads the landing page', async () => {
    renderApp();
    expect(await screen.findByRole('heading', { level: 1 })).toBeTruthy();
  });

  it('shows Log in when logged out and the username when logged in', async () => {
    renderApp();
    expect(await screen.findByRole('button', { name: 'Log in' })).toBeTruthy();
    cleanup();
    renderApp({ id: 'u1', username: 'ada', avatarUrl: null });
    expect((await screen.findByTestId('current-user')).textContent).toBe('ada');
  });
});
