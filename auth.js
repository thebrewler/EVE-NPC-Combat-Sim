// EVE SSO PKCE flow — no client secret needed
const CLIENT_ID = '4a58f786eb864ad18900336192f23dcc';
const REDIRECT_URI = window.location.origin + window.location.pathname;
const SCOPES = [
  'esi-assets.read_assets.v1',
  'esi-skills.read_skills.v1',
  'esi-fittings.read_fittings.v1',
];

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function login() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(verifier)
  );
  const challenge = base64url(new Uint8Array(hash));
  const state = base64url(crypto.getRandomValues(new Uint8Array(16)));

  sessionStorage.setItem('pkce_verifier', verifier);
  sessionStorage.setItem('oauth_state', state);

  const params = new URLSearchParams({
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    client_id: CLIENT_ID,
    scope: SCOPES.join(' '),
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  });
  window.location.href = `https://login.eveonline.com/v2/oauth/authorize?${params}`;
}

export async function handleCallback() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  if (!code) return null;

  if (params.get('state') !== sessionStorage.getItem('oauth_state')) {
    throw new Error('State mismatch — possible CSRF');
  }

  const verifier = sessionStorage.getItem('pkce_verifier');
  sessionStorage.removeItem('pkce_verifier');
  sessionStorage.removeItem('oauth_state');

  const r = await fetch('https://login.eveonline.com/v2/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      client_id: CLIENT_ID,
      code_verifier: verifier,
      redirect_uri: REDIRECT_URI,
    }),
  });
  if (!r.ok) {
    const text = await r.text();
    throw new Error(`Token exchange failed (${r.status}): ${text}`);
  }

  const tokens = await r.json();
  storeTokens(tokens);
  window.history.replaceState({}, '', REDIRECT_URI);
  return tokens;
}

function storeTokens(tokens) {
  localStorage.setItem('access_token', tokens.access_token);
  localStorage.setItem('refresh_token', tokens.refresh_token);
  localStorage.setItem('expires_at', Date.now() + tokens.expires_in * 1000);
}

export async function getValidToken() {
  const token = localStorage.getItem('access_token');
  const expiresAt = Number(localStorage.getItem('expires_at') || 0);
  if (token && Date.now() < expiresAt - 60_000) return token;

  const refresh = localStorage.getItem('refresh_token');
  if (!refresh) return null;

  const r = await fetch('https://login.eveonline.com/v2/oauth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refresh,
      client_id: CLIENT_ID,
    }),
  });
  if (!r.ok) return null;

  const tokens = await r.json();
  storeTokens(tokens);
  return tokens.access_token;
}