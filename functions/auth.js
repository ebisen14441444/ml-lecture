const TRAQ_API_BASE = "https://q.trap.jp/api/v3";
const AUTHORIZE_URL = `${TRAQ_API_BASE}/oauth2/authorize`;
const TOKEN_URL = `${TRAQ_API_BASE}/oauth2/token`;
const USERINFO_URL = `${TRAQ_API_BASE}/users/me/oidc`;

export const SESSION_COOKIE_NAME = "__Host-ml_lecture_session";
export const OAUTH_COOKIE_NAME = "__Host-ml_lecture_oauth";

const OAUTH_STATE_TTL_SECONDS = 10 * 60;
const SESSION_TTL_SECONDS = 24 * 60 * 60;

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function randomToken(byteLength = 32) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToBase64Url(bytes);
}

export async function sha256Base64Url(value) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(String(value))
  );
  return bytesToBase64Url(new Uint8Array(digest));
}

export function parseCookies(request) {
  const cookies = {};
  const header = request.headers.get("Cookie") || "";
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) {
      continue;
    }
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(value);
      } catch {
        cookies[key] = value;
      }
    }
  }
  return cookies;
}

function cookie(name, value, maxAge) {
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function sessionCookie(value) {
  return cookie(SESSION_COOKIE_NAME, value, SESSION_TTL_SECONDS);
}

export function clearSessionCookie() {
  return cookie(SESSION_COOKIE_NAME, "", 0);
}

export function oauthCookie(value) {
  return cookie(OAUTH_COOKIE_NAME, value, OAUTH_STATE_TTL_SECONDS);
}

export function clearOAuthCookie() {
  return cookie(OAUTH_COOKIE_NAME, "", 0);
}

export function safeReturnTo(value) {
  const candidate = String(value || "/");
  if (!candidate.startsWith("/") || candidate.startsWith("//")) {
    return "/";
  }

  try {
    const parsed = new URL(candidate, "https://ml-lecture.com");
    if (parsed.origin !== "https://ml-lecture.com") {
      return "/";
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

export function canonicalOrigin(request, env = {}) {
  const requestUrl = new URL(request.url);
  if (["localhost", "127.0.0.1", "::1"].includes(requestUrl.hostname)) {
    return requestUrl.origin;
  }

  try {
    return new URL(env.SITE_ORIGIN || "https://ml-lecture.com").origin;
  } catch {
    return "https://ml-lecture.com";
  }
}

export function callbackUrl(request, env = {}) {
  return `${canonicalOrigin(request, env)}/api/auth/callback`;
}

function assertOAuthConfig(env) {
  if (!env.TRAQ_CLIENT_ID || !env.TRAQ_CLIENT_SECRET) {
    throw new Error("traQ OAuth is not configured");
  }
}

export async function getSession(request, env) {
  const rawToken = parseCookies(request)[SESSION_COOKIE_NAME];
  if (!rawToken || !env.DB) {
    return null;
  }

  const tokenHash = await sha256Base64Url(rawToken);
  const row = await env.DB.prepare(
    `SELECT user_id, username, display_name, groups_json, expires_at
     FROM auth_sessions WHERE token_hash = ?`
  )
    .bind(tokenHash)
    .first();

  if (!row) {
    return null;
  }

  const now = Math.floor(Date.now() / 1000);
  if (row.expires_at <= now) {
    await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?")
      .bind(tokenHash)
      .run();
    return null;
  }

  let groups = [];
  try {
    groups = JSON.parse(row.groups_json || "[]");
  } catch {
    groups = [];
  }

  if (env.TRAQ_ALLOWED_GROUP_ID && !groups.includes(env.TRAQ_ALLOWED_GROUP_ID)) {
    await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?")
      .bind(tokenHash)
      .run();
    return null;
  }

  return {
    tokenHash,
    userId: row.user_id,
    username: row.username,
    displayName: row.display_name,
    groups,
    expiresAt: row.expires_at,
  };
}

export async function createOAuthRequest(request, env, returnTo) {
  assertOAuthConfig(env);

  const state = randomToken(32);
  const browserToken = randomToken(32);
  const codeVerifier = randomToken(64);
  const [stateHash, browserTokenHash, codeChallenge] = await Promise.all([
    sha256Base64Url(state),
    sha256Base64Url(browserToken),
    sha256Base64Url(codeVerifier),
  ]);
  const now = Math.floor(Date.now() / 1000);

  await env.DB.batch([
    env.DB.prepare("DELETE FROM oauth_login_states WHERE expires_at <= ?").bind(now),
    env.DB.prepare(
      `INSERT INTO oauth_login_states
        (state_hash, browser_token_hash, code_verifier, return_to, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).bind(
      stateHash,
      browserTokenHash,
      codeVerifier,
      safeReturnTo(returnTo),
      now + OAUTH_STATE_TTL_SECONDS,
      new Date().toISOString()
    ),
  ]);

  const authorizeUrl = new URL(AUTHORIZE_URL);
  authorizeUrl.searchParams.set("response_type", "code");
  authorizeUrl.searchParams.set("client_id", env.TRAQ_CLIENT_ID);
  authorizeUrl.searchParams.set("redirect_uri", callbackUrl(request, env));
  authorizeUrl.searchParams.set("scope", "openid profile");
  authorizeUrl.searchParams.set("state", state);
  authorizeUrl.searchParams.set("code_challenge", codeChallenge);
  authorizeUrl.searchParams.set("code_challenge_method", "S256");

  return { authorizeUrl: authorizeUrl.toString(), browserToken };
}

export async function consumeOAuthRequest(request, env, state) {
  const browserToken = parseCookies(request)[OAUTH_COOKIE_NAME];
  if (!state || !browserToken) {
    return null;
  }

  const [stateHash, browserTokenHash] = await Promise.all([
    sha256Base64Url(state),
    sha256Base64Url(browserToken),
  ]);
  const row = await env.DB.prepare(
    `SELECT browser_token_hash, code_verifier, return_to, expires_at
     FROM oauth_login_states WHERE state_hash = ?`
  )
    .bind(stateHash)
    .first();

  await env.DB.prepare("DELETE FROM oauth_login_states WHERE state_hash = ?")
    .bind(stateHash)
    .run();

  const now = Math.floor(Date.now() / 1000);
  if (!row || row.expires_at <= now || row.browser_token_hash !== browserTokenHash) {
    return null;
  }

  return {
    codeVerifier: row.code_verifier,
    returnTo: safeReturnTo(row.return_to),
  };
}

export async function exchangeAuthorizationCode(request, env, code, codeVerifier) {
  assertOAuthConfig(env);

  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: callbackUrl(request, env),
    client_id: env.TRAQ_CLIENT_ID,
    client_secret: env.TRAQ_CLIENT_SECRET,
    code_verifier: codeVerifier,
  });
  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  });

  if (!response.ok) {
    throw new Error(`traQ token exchange failed (${response.status})`);
  }

  const token = await response.json();
  if (!token.access_token || typeof token.access_token !== "string") {
    throw new Error("traQ token response did not include an access token");
  }
  return token.access_token;
}

export async function fetchTraqUser(accessToken, env = {}) {
  const response = await fetch(USERINFO_URL, {
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (!response.ok) {
    throw new Error(`traQ userinfo request failed (${response.status})`);
  }

  const info = await response.json();
  const username = info.preferred_username || info.name;
  const groups = Array.isArray(info.traq?.groups) ? info.traq.groups : [];
  if (!info.sub || !username) {
    throw new Error("traQ userinfo response was incomplete");
  }
  if (info.traq?.state !== 1 || info.traq?.bot === true) {
    const error = new Error("traQ account is not active");
    error.status = 403;
    throw error;
  }
  if (env.TRAQ_ALLOWED_GROUP_ID && !groups.includes(env.TRAQ_ALLOWED_GROUP_ID)) {
    const error = new Error("traQ group membership is required");
    error.status = 403;
    throw error;
  }

  return {
    userId: String(info.sub),
    username: String(username),
    displayName: String(info.traq?.display_name || username),
    groups,
  };
}

export async function createSession(env, user) {
  const rawToken = randomToken(48);
  const tokenHash = await sha256Base64Url(rawToken);
  const now = Math.floor(Date.now() / 1000);

  await env.DB.batch([
    env.DB.prepare("DELETE FROM auth_sessions WHERE expires_at <= ?").bind(now),
    env.DB.prepare(
      `INSERT INTO auth_sessions
        (token_hash, user_id, username, display_name, groups_json, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(
      tokenHash,
      user.userId,
      user.username,
      user.displayName,
      JSON.stringify(user.groups || []),
      now + SESSION_TTL_SECONDS,
      new Date().toISOString()
    ),
  ]);

  return rawToken;
}

export async function destroySession(request, env) {
  const rawToken = parseCookies(request)[SESSION_COOKIE_NAME];
  if (!rawToken || !env.DB) {
    return;
  }
  const tokenHash = await sha256Base64Url(rawToken);
  await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?")
    .bind(tokenHash)
    .run();
}

export async function recordAccess(request, env, session, resource = {}) {
  if (!session || !env.DB) {
    return;
  }

  const ip = request.headers.get("CF-Connecting-IP") || "";
  const day = new Date().toISOString().slice(0, 10);
  const salt = env.ACCESS_LOG_SALT || "";
  const ipHash = ip && salt ? await sha256Base64Url(`${day}:${salt}:${ip}`) : "";
  const requestUrl = new URL(request.url);

  await env.DB.prepare(
    `INSERT INTO access_logs
      (id, user_id, username, resource_type, resource_path, material_id,
       course_id, lecture_id, accessed_at, user_agent, ip_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      crypto.randomUUID(),
      session.userId,
      session.username,
      String(resource.resourceType || "page").slice(0, 32),
      String(resource.resourcePath || `${requestUrl.pathname}${requestUrl.search}`).slice(0, 2048),
      resource.materialId || null,
      resource.courseId || null,
      resource.lectureId || null,
      new Date().toISOString(),
      String(request.headers.get("User-Agent") || "").slice(0, 512),
      ipHash
    )
    .run();
}

export function authJson(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
