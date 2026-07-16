import { authJson, getSession, recordAccess } from "./auth.js";

const PUBLIC_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/callback",
  "/api/auth/logout",
]);
const LOGGED_EXTENSIONS = new Set(["", ".html", ".pdf", ".ppt", ".pptx", ".ipynb", ".json"]);

function isPublicPath(pathname) {
  return PUBLIC_PATHS.has(pathname) || pathname.startsWith("/assets/");
}

function shouldLogPage(request, pathname) {
  if (request.method !== "GET" || pathname.startsWith("/api/")) {
    return false;
  }
  const fileName = pathname.split("/").pop() || "";
  const dot = fileName.lastIndexOf(".");
  const extension = dot >= 0 ? fileName.slice(dot).toLowerCase() : "";
  return pathname.endsWith("/") || LOGGED_EXTENSIONS.has(extension);
}

function protectedResponse(response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Vary", "Cookie");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function onRequest(context) {
  const { env, request } = context;
  const url = new URL(request.url);

  if (isPublicPath(url.pathname)) {
    return context.next();
  }

  if (!env.TRAQ_CLIENT_ID || !env.TRAQ_CLIENT_SECRET) {
    return authJson({ error: "traQ authentication is not configured" }, 503);
  }

  const session = await getSession(request, env);
  if (!session) {
    if (url.pathname.startsWith("/api/")) {
      return authJson({ error: "Authentication required" }, 401);
    }

    const returnTo = `${url.pathname}${url.search}`;
    const loginUrl = new URL("/api/auth/login", url.origin);
    loginUrl.searchParams.set("return_to", returnTo);
    return new Response(null, {
      status: 302,
      headers: {
        Location: loginUrl.toString(),
        "Cache-Control": "no-store",
        Vary: "Cookie",
      },
    });
  }

  context.data.authSession = session;
  if (shouldLogPage(request, url.pathname)) {
    context.waitUntil(
      recordAccess(request, env, session).catch((error) => {
        console.error("Failed to record access", error);
      })
    );
  }

  return protectedResponse(await context.next());
}
