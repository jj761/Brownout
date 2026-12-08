// react-query hooks over the REST API.
import type {
  DesignDto,
  DesignListItemDto,
  Design,
  Scenario,
  SnapshotDto,
  UserDto,
} from '@brownout/shared';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from './client';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // Client errors (401, 404) will not get better by retrying.
      retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
    },
  },
});

export const keys = {
  me: ['me'] as const,
  designs: ['designs'] as const,
  // Not under 'designs': invalidating the list must not reload an open editor.
  design: (id: string) => ['design', id] as const,
  snapshot: (slug: string) => ['snapshots', slug] as const,
};

export function useMe() {
  return useQuery({
    queryKey: keys.me,
    queryFn: () => api<{ user: UserDto | null }>('GET', '/me').then((r) => r.user),
    staleTime: 5 * 60_000,
  });
}

export function useDevLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (username: string) =>
      api<{ user: UserDto }>('POST', '/auth/dev-login', { username }),
    onSuccess: async ({ user }) => {
      qc.setQueryData(keys.me, user);
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' });
    },
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('POST', '/auth/logout'),
    onSuccess: () => {
      qc.setQueryData(keys.me, null);
      qc.removeQueries({ queryKey: keys.designs });
    },
  });
}

export function useDesigns(enabled: boolean) {
  return useQuery({
    queryKey: keys.designs,
    queryFn: () => api<{ designs: DesignListItemDto[] }>('GET', '/designs').then((r) => r.designs),
    enabled,
  });
}

export interface DesignInput {
  title: string;
  graph: Design;
  scenario: Scenario;
}

export const createDesign = (input: DesignInput) =>
  api<{ design: DesignDto }>('POST', '/designs', input).then((r) => r.design);

export const getDesign = (id: string) =>
  api<{ design: DesignDto }>('GET', `/designs/${id}`).then((r) => r.design);

export const updateDesign = (id: string, input: DesignInput & { version: number }) =>
  api<{ design: DesignDto }>('PUT', `/designs/${id}`, input).then((r) => r.design);

export const deleteDesign = (id: string) => api<void>('DELETE', `/designs/${id}`);

export interface SnapshotInput extends DesignInput {
  designId?: string;
  seed: string;
}

export const createSnapshot = (input: SnapshotInput) =>
  api<{ slug: string }>('POST', '/snapshots', input).then((r) => r.slug);

export const getSnapshot = (slug: string) =>
  api<{ snapshot: SnapshotDto }>('GET', `/snapshots/${slug}`).then((r) => r.snapshot);

export const forkSnapshot = (slug: string) =>
  api<{ designId: string }>('POST', `/snapshots/${slug}/fork`).then((r) => r.designId);
