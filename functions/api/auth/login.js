import {
  canonicalOrigin,
  createOAuthRequest,
  getSession,
  oauthCookie,
  safeReturnTo,
} from "../../auth.js";

function redirect(location, setCookie = "") {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store",
  });
  if (setCookie) {
    headers.append("Set-Cookie", setCookie);
  }
  return new Response(null, { status: 302, headers });
}

export async function onRequestGet({ env, request }) {
  const url = new URL(request.url);
  const returnTo = safeReturnTo(url.searchParams.get("return_to"));
  const origin = canonicalOrigin(request, env);

  if (url.origin !== origin) {
    const canonicalLogin = new URL("/api/auth/login", origin);
    canonicalLogin.searchParams.set("return_to", returnTo);
    return redirect(canonicalLogin.toString());
  }

  const session = await getSession(request, env);
  if (session) {
    return redirect(returnTo);
  }

  try {
    const oauth = await createOAuthRequest(request, env, returnTo);
    return redirect(oauth.authorizeUrl, oauthCookie(oauth.browserToken));
  } catch (error) {
    console.error("Failed to start traQ OAuth", error);
    return new Response("traQログインを開始できませんでした。", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }
}
