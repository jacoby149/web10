import { describe, it, expect, vi, beforeEach } from 'vitest'
import React from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import OauthConsentView from '../components/Oauth/OauthConsentView'

vi.mock('../interfaces/authAdapter', () => ({
  default: () => ({}),
}))

// The OAuth consent screen (D92, O8) reads ?oauth=1 + client_id/redirect_uri/
// state from the URL. These tests set window.location.search to exercise the
// signed-in approve/deny path and the unknown-app path.
function makeI(overrides: Record<string, any> = {}): Record<string, any> {
  return {
    isAuthenticated: () => true,
    username: 'alice',
    v3: { readToken: () => ({ username: 'alice', provider: 'api.localhost' }) },
    oauthClientLookup: vi.fn(async () => ({ client_name: 'Muse', redirect_uris: ['https://muse.example.com/callback'] })),
    oauthAuthorize: vi.fn(async () => ({ code: 'abc123', state: null, redirect_to: 'https://muse.example.com/callback?code=abc123' })),
    logout: vi.fn(),
    setStatus: vi.fn(),
    config: { REACT_APP_DEFAULT_API: 'api.localhost' },
    ...overrides,
  }
}

function setSearch(search: string) {
  window.history.replaceState({}, '', search)
}

beforeEach(() => {
  vi.restoreAllMocks()
  vi.spyOn(window, 'close').mockImplementation(() => {})
})

describe('OauthConsentView', () => {
  it('signed-in: shows the client name and approve/deny after lookup', async () => {
    setSearch('/?oauth=1&client_id=muse-connector&redirect_uri=https%3A%2F%2Fmuse.example.com%2Fcallback&scope=posts%3Acreate')
    const I = makeI()
    render(<OauthConsentView I={I} />)
    await waitFor(() => expect(screen.getByTestId('oauth-consent-approve')).toBeTruthy())
    expect(screen.getByText(/wants to act as/i)).toBeTruthy()
    // "alice" appears in both the header and the signed-in footer — assert at least one.
    expect(screen.getAllByText('alice').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByTestId('oauth-consent-deny')).toBeTruthy()
    // The callback host is shown.
    expect(screen.getByText('muse.example.com')).toBeTruthy()
  })

  it('approve calls oauthAuthorize with the params', async () => {
    setSearch('/?oauth=1&client_id=muse-connector&redirect_uri=https%3A%2F%2Fmuse.example.com%2Fcallback&state=xyz&scope=posts%3Acreate&code_challenge=abc&code_challenge_method=S256')
    const I = makeI()
    const navigate = vi.fn()
    render(<OauthConsentView I={I} navigate={navigate} />)
    expect(await screen.findByText('Create posts')).toBeTruthy()
    const approve = await screen.findByTestId('oauth-consent-approve')
    fireEvent.click(approve)
    await waitFor(() => expect(I.oauthAuthorize).toHaveBeenCalled())
    const arg = I.oauthAuthorize.mock.calls[0][0]
    expect(arg.client_id).toBe('muse-connector')
    expect(arg.redirect_uri).toBe('https://muse.example.com/callback')
    expect(arg.state).toBe('xyz')
    expect(arg).toMatchObject({ scope: 'posts:create', code_challenge: 'abc', code_challenge_method: 'S256' })
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('https://muse.example.com/callback?code=abc123'))
  })

  it('unknown client shows the "Unknown app" state (no approve)', async () => {
    setSearch('/?oauth=1&client_id=ghost&redirect_uri=https%3A%2F%2Fmuse.example.com%2Fcallback')
    const I = makeI({ oauthClientLookup: vi.fn(async () => { throw new Error('404') }) })
    render(<OauthConsentView I={I} />)
    await waitFor(() => expect(screen.getByTestId('oauth-consent-unknown')).toBeTruthy())
    expect(screen.queryByTestId('oauth-consent-approve')).toBeFalsy()
  })

  it('signed-out: shows the login form, not the consent body', () => {
    setSearch('/?oauth=1&client_id=muse-connector&redirect_uri=https%3A%2F%2Fmuse.example.com%2Fcallback')
    const I = makeI({ isAuthenticated: () => false, username: '' })
    render(<OauthConsentView I={I} />)
    expect(screen.getByTestId('login-submit')).toBeTruthy()
    expect(screen.queryByTestId('oauth-consent-approve')).toBeFalsy()
  })

  it('deny returns to a registered address with the reason', async () => {
    setSearch('/?oauth=1&client_id=m&redirect_uri=https%3A%2F%2Fmuse.example.com%2Fcallback&state=xyz&scope=posts%3Acreate')
    const navigate = vi.fn()
    render(<OauthConsentView I={makeI()} navigate={navigate} />)
    await waitFor(() => expect((screen.getByTestId('oauth-consent-approve') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(screen.getByTestId('oauth-consent-deny'))
    expect(navigate).toHaveBeenCalledWith('https://muse.example.com/callback?error=access_denied&state=xyz')
  })

  it.each(['https://evil.example/', 'javascript:alert(1)'])('never follows an unregistered address: %s', async (uri) => {
    setSearch(`/?oauth=1&client_id=m&redirect_uri=${encodeURIComponent(uri)}&scope=posts%3Acreate`)
    const navigate = vi.fn()
    render(<OauthConsentView I={makeI()} navigate={navigate} />)
    await screen.findByTestId('oauth-consent-invalid')
    expect((screen.getByTestId('oauth-consent-approve') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByTestId('oauth-consent-deny'))
    expect(navigate).not.toHaveBeenCalled()
  })

  it('looks the app up after signing in partway through', async () => {
    setSearch('/?oauth=1&client_id=m&redirect_uri=https%3A%2F%2Fmuse.example.com%2Fcallback&scope=posts%3Acreate')
    const I = makeI({ isAuthenticated: () => false })
    const view = render(<OauthConsentView I={I} />)
    expect(I.oauthClientLookup).not.toHaveBeenCalled()
    view.rerender(<OauthConsentView I={{ ...I, isAuthenticated: () => true }} />)
    expect(await screen.findByTestId('oauth-consent-approve')).toBeTruthy()
  })
})
