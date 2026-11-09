/* "Continue with ChatGPT" for the assistant: OpenAI's Sign in with ChatGPT with plan usage, so
   requests run on the person's ChatGPT plan instead of an API key. Follows OpenAI's open-source
   flow (developers.openai.com/siwc/token-sharing-open-source): OAuth 2.0 + PKCE, public client,
   per-install registration through `dynamic_agent_client`, loopback redirect on 127.0.0.1.

   Runs in the service worker so one place owns the tokens:
   - The sign-in tab is redirected to http://127.0.0.1:1455/auth/callback. Nothing listens there:
     the extension reads the code from the tab's address (tabs.onUpdated) and closes the tab.
   - Tokens are encrypted (AES-GCM) with a non-extractable key kept in IndexedDB, and only this
     worker decrypts them. Refreshes are serialized, since every refresh rotates the token.
   Extension pages ask for a fresh access token with { type: 'chatgpt-token' }. */
const ChatGPTAuth = (() => {
  const AUTHORIZE = 'https://auth.openai.com/api/accounts/authorize';
  const TOKEN = 'https://auth.openai.com/api/accounts/oauth/token';
  const DISCOVERY = 'https://auth.openai.com/.well-known/openid-configuration';
  const RESOURCE = 'https://api.openai.com/v1';
  const REDIRECT = 'http://127.0.0.1:1455/auth/callback';
  const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
  const STORE = 'chatgptAuth';      // { clientId, hostId, profile, sealed } in storage.local
  const PENDING = 'chatgptPending'; // sign-in in progress, in storage.session (memory only)
  const FATAL_REFRESH = ['invalid_grant', 'invalid_refresh_token', 'token_expired', 'refresh_token_expired', 'refresh_token_invalidated', 'refresh_token_reused'];
  let refreshing = null;

  // ----- encoding, PKCE -----
  const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64url = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const random = (bytes) => b64url(crypto.getRandomValues(new Uint8Array(bytes)));
  const challenge = async (verifier) => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));

  // ----- encrypted token storage -----
  function keyStore(mode, action) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('meet-enhancer-keys', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('keys');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const request = action(open.result.transaction('keys', mode).objectStore('keys'));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      };
    });
  }
  async function key() {
    let k = await keyStore('readonly', (s) => s.get('chatgpt'));
    if (!k) {
      k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      await keyStore('readwrite', (s) => s.put(k, 'chatgpt'));
    }
    return k;
  }
  async function seal(value) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(JSON.stringify(value))));
    return { iv: b64url(iv), data: b64url(data) };
  }
  async function unseal(sealed) {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64url(sealed.iv) }, await key(), fromB64url(sealed.data));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  const record = async () => (await chrome.storage.local.get(STORE))[STORE] || {};
  const save = async (value) => chrome.storage.local.set({ [STORE]: value });
  const announce = () => chrome.runtime.sendMessage({ type: 'chatgpt-auth-changed' }).catch(() => {});

  // The ID token is only read for the name/email shown in the menu, never for access decisions.
  function profileFrom(idToken) {
    try {
      const claims = JSON.parse(new TextDecoder().decode(fromB64url(idToken.split('.')[1])));
      return { name: claims.name || '', email: claims.email || '' };
    } catch { return { name: '', email: '' }; }
  }

  async function storeTokens(rec, json) {
    const tokens = { access: json.access_token, refresh: json.refresh_token, expiresAt: Date.now() + (Number(json.expires_in) || 3600) * 1000 };
    await save({ ...rec, sealed: await seal(tokens), ...(json.id_token ? { profile: profileFrom(json.id_token) } : {}) });
  }

  async function postForm(url, fields) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) });
    const json = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, json };
  }

  // ----- sign-in -----
  async function login(returnTabId) {
    const rec = await record();
    const hostId = rec.hostId || `urn:uuid:${crypto.randomUUID()}`; // opaque, once per install
    if (!rec.hostId) await save({ ...rec, hostId });
    const clientId = rec.clientId || 'dynamic_agent_client';
    const verifier = random(48), state = random(16), nonce = random(16);
    const params = new URLSearchParams({
      client_id: clientId, response_type: 'code', redirect_uri: REDIRECT, scope: SCOPE, resource: RESOURCE,
      state, nonce, code_challenge: await challenge(verifier), code_challenge_method: 'S256', ext_agent_host_id: hostId,
      ...(rec.clientId ? {} : { agent_name_hint: 'Meet Enhancer' }),
      ...(rec.profile?.email ? { login_hint: rec.profile.email } : {}),
    });
    const tab = await chrome.tabs.create({ url: `${AUTHORIZE}?${params}` });
    // Kept in session storage so a restarted worker can still finish the sign-in.
    await chrome.storage.session.set({ [PENDING]: { state, verifier, clientId, tabId: tab.id, returnTabId: returnTabId ?? null, at: Date.now() } });
    return { started: true };
  }

  async function onCallback(url, tabId) {
    const pending = (await chrome.storage.session.get(PENDING))[PENDING];
    if (!pending || pending.tabId !== tabId) return;
    await chrome.storage.session.remove(PENDING);
    void chrome.tabs.remove(tabId).catch(() => {});
    if (pending.returnTabId != null) void chrome.tabs.update(pending.returnTabId, { active: true }).catch(() => {});
    const params = new URL(url).searchParams;
    const fail = async (error) => { await chrome.storage.local.set({ chatgptAuthError: error }); announce(); };
    if (params.get('error')) return fail(params.get('error') === 'access_denied' ? 'declined' : 'failed');
    if (params.get('state') !== pending.state || !params.get('code')) return fail('failed');
    // First registration returns the issued client id; it is saved and used from now on.
    const clientId = params.get('client_id') || pending.clientId;
    const { ok, json } = await postForm(TOKEN, {
      grant_type: 'authorization_code', client_id: clientId, code: params.get('code'),
      code_verifier: pending.verifier, redirect_uri: REDIRECT, resource: RESOURCE,
    }).catch(() => ({ ok: false, json: {} }));
    if (!ok || !json.access_token) return fail('failed');
    const granted = String(json.scope || params.get('scope') || '').split(/[\s+]+/);
    const rec = { ...(await record()), clientId };
    await storeTokens(rec, json);
    await chrome.storage.local.set({ chatgptAuthError: granted.includes('chatgpt.tokens.use.direct') ? null : 'no_plan_scope' });
    announce();
  }

  // ----- tokens -----
  async function accessToken() {
    const rec = await record();
    if (!rec.sealed) return null;
    const tokens = await unseal(rec.sealed);
    if (tokens.expiresAt - Date.now() > 60000) return tokens.access;
    refreshing ??= (async () => {
      try {
        const { ok, json } = await postForm(TOKEN, { grant_type: 'refresh_token', client_id: rec.clientId, refresh_token: tokens.refresh, resource: RESOURCE });
        if (ok && json.access_token) {
          await storeTokens(rec, { ...json, refresh_token: json.refresh_token || tokens.refresh });
          return json.access_token;
        }
        if (FATAL_REFRESH.includes(json.error)) { await clearTokens(); return null; }
        throw new Error(json.error || 'refresh_failed');
      } finally { refreshing = null; }
    })();
    return refreshing;
  }

  async function clearTokens() {
    const { sealed, ...rest } = await record();
    await save(rest); // keeps the registered client id and host id
    announce();
  }

  async function logout() {
    const rec = await record();
    if (rec.sealed) {
      try {
        const tokens = await unseal(rec.sealed);
        const { revocation_endpoint: endpoint } = await (await fetch(DISCOVERY)).json();
        if (endpoint) await postForm(endpoint, { token: tokens.refresh, token_type_hint: 'refresh_token', client_id: rec.clientId });
      } catch { /* sign out locally anyway */ }
    }
    const { sealed, profile, ...rest } = rec;
    await save(rest);
    announce();
    return { signedOut: true };
  }

  async function status() {
    const rec = await record();
    const { chatgptAuthError: error = null } = await chrome.storage.local.get('chatgptAuthError');
    const pending = (await chrome.storage.session.get(PENDING))[PENDING];
    return { signedIn: !!rec.sealed, profile: rec.profile || null, error, pending: !!pending && Date.now() - pending.at < 10 * 60000 };
  }

  // ----- wiring (registered at top level so events wake the worker) -----
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.url && change.url.startsWith(`${REDIRECT}?`)) void onCallback(change.url, tabId);
  });
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    const fromExtension = sender.id === chrome.runtime.id && String(sender.url || '').startsWith(chrome.runtime.getURL(''));
    if (!fromExtension || typeof message?.type !== 'string' || !message.type.startsWith('chatgpt-') || message.type === 'chatgpt-auth-changed') return;
    const run = {
      'chatgpt-status': () => status(),
      'chatgpt-login': () => login(sender.tab?.id),
      'chatgpt-token': async () => ({ token: await accessToken() }),
      'chatgpt-logout': () => logout(),
      'chatgpt-dismiss-error': async () => { await chrome.storage.local.set({ chatgptAuthError: null }); return {}; },
    }[message.type];
    if (!run) return;
    run().then(respond, (error) => respond({ error: String(error?.message || error) }));
    return true;
  });

  return { status, accessToken, logout };
})();
