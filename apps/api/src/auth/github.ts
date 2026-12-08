// The two GitHub calls of the OAuth flow, behind an interface so tests can stub them.
import { z } from 'zod';

export interface GitHubUser {
  id: number;
  login: string;
  avatarUrl: string | null;
}

export interface GitHubApi {
  /** Exchanges an authorization code for an access token. */
  exchangeCode(code: string, redirectUri: string): Promise<string>;
  fetchUser(accessToken: string): Promise<GitHubUser>;
}

const tokenResponse = z.object({ access_token: z.string().min(1) });
const userResponse = z.object({
  id: z.number().int().positive(),
  login: z.string().min(1),
  avatar_url: z.string().nullable().optional(),
});

export function gitHubApi(clientId: string, clientSecret: string): GitHubApi {
  return {
    async exchangeCode(code, redirectUri) {
      const res = await fetch('https://github.com/login/oauth/access_token', {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`GitHub token exchange failed: ${res.status}`);
      return tokenResponse.parse(await res.json()).access_token;
    },
    async fetchUser(accessToken) {
      const res = await fetch('https://api.github.com/user', {
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${accessToken}`,
          'User-Agent': 'brownout',
        },
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`GitHub user fetch failed: ${res.status}`);
      const u = userResponse.parse(await res.json());
      return { id: u.id, login: u.login, avatarUrl: u.avatar_url ?? null };
    },
  };
}

/** Used when GitHub is not configured: the login route answers 503 before reaching it. */
export const noGitHub: GitHubApi = {
  exchangeCode: () => Promise.reject(new Error('GitHub login is not configured')),
  fetchUser: () => Promise.reject(new Error('GitHub login is not configured')),
};
