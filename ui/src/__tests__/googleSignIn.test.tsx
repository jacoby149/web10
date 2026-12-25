import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import GoogleSignIn from '@/components/CredentialPage/GoogleSignIn';

describe('GoogleSignIn', () => {
  afterEach(() => {
    window.history.replaceState({}, '', '/');
    vi.unstubAllGlobals();
  });

  it('stays hidden when Google sign-in is disabled on the node', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ google: false }) }));
    const { container } = render(<GoogleSignIn I={{ v3: { setToken: vi.fn() }, finishLogin: vi.fn() }} />);
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container.querySelector('[data-testid="google-sign-in-button"]')).toBeNull();
  });

  it('prompts first-time Google user to pick a username and strips ticket from URL', async () => {
    window.history.replaceState({}, '', '/?google_ticket=t-123');
    const setToken = vi.fn();
    const finishLogin = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/v3/auth/providers')) return { ok: true, json: async () => ({ google: true }) };
        if (url.endsWith('/v3/auth/google/inspect')) return { ok: true, json: async () => ({ mode: 'signup', email: 'david@example.com' }) };
        if (url.endsWith('/v3/auth/google/complete')) return { ok: true, json: async () => ({ token: 'jwt-ok', username: 'ravdavid', created: true }) };
        return { ok: false, json: async () => ({}) };
      }),
    );

    render(<GoogleSignIn I={{ v3: { setToken }, finishLogin }} />);
    await screen.findByTestId('google-username-form');
    expect(window.location.search).toBe('');
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'ravdavid' } });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    await waitFor(() => expect(setToken).toHaveBeenCalledWith('jwt-ok'));
    expect(finishLogin).toHaveBeenCalledTimes(1);
  });
});
