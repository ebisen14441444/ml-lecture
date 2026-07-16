import {
  authJson,
  clearOAuthCookie,
  consumeOAuthRequest,
  createSession,
  exchangeAuthorizationCode,
  fetchTraqUser,
  sessionCookie,
} from "../../auth.js";

function callbackError(message, status = 400) {
  const response = authJson({ error: message, retry: "/api/auth/login" }, status);
  const headers = new Headers(response.headers);
  headers.append("Set-Cookie", clearOAuthCookie());
  return new Response(response.body, { status: response.status, headers });
}

export async function onRequestGet({ env, request }) {
  const url = new URL(request.url);
  if (url.searchParams.get("error")) {
    return callbackError("traQログインがキャンセルされました。", 401);
  }

  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  if (!code || !state) {
    return callbackError("traQから必要な認証情報を受け取れませんでした。");
  }

  const oauth = await consumeOAuthRequest(request, env, state);
  if (!oauth) {
    return callbackError("ログインの有効期限が切れたか、認証状態を確認できませんでした。");
  }

  try {
    const accessToken = await exchangeAuthorizationCode(
      request,
      env,
      code,
      oauth.codeVerifier
    );
    const user = await fetchTraqUser(accessToken, env);
    const rawSessionToken = await createSession(env, user);
    const headers = new Headers({
      Location: oauth.returnTo,
      "Cache-Control": "no-store",
    });
    headers.append("Set-Cookie", sessionCookie(rawSessionToken));
    headers.append("Set-Cookie", clearOAuthCookie());
    return new Response(null, { status: 302, headers });
  } catch (error) {
    console.error("traQ OAuth callback failed", error);
    return callbackError(
      error.status === 403
        ? "このtraQアカウントにはアクセス権がありません。"
        : "traQログインを完了できませんでした。",
      error.status || 502
    );
  }
}
