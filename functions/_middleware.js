import { authJson, getSession, recordAccess } from "./auth.js";
import { canAccessArchivePath, normalizedPathname } from "./archive-access.js";
import { serveArchivePdf } from "./archive-files.js";
import { notFound } from "./api/shared.js";

const PUBLIC_PATHS = new Set([
  "/api/auth/login",
  "/api/auth/callback",
  "/api/auth/logout",
]);
const LOGGED_EXTENSIONS = new Set(["", ".html", ".pdf", ".ppt", ".pptx", ".ipynb", ".json"]);
const PUBLIC_ASSETS = new Map([
  ["/assets/site.css", ["text/css"]],
  ["/assets/home.css", ["text/css"]],
  ["/assets/course.js", ["application/javascript", "text/javascript"]],
  ["/assets/home-library.js", ["application/javascript", "text/javascript"]],
  ["/assets/public-supplements.js", ["application/javascript", "text/javascript"]],
  ["/assets/public-ui.js", ["application/javascript", "text/javascript"]],
  ["/assets/trap-kaggle.png", ["image/png"]],
  ["/favicon.ico", ["image/vnd.microsoft.icon", "image/x-icon"]],
]);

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
  const pathname = normalizedPathname(url.pathname);
  if (pathname === null) return notFound();

  if (PUBLIC_PATHS.has(url.pathname)) {
    return context.next();
  }

  if (pathname === "/assets" || pathname.startsWith("/assets/") || pathname === "/favicon.ico") {
    const expectedTypes = PUBLIC_ASSETS.get(url.pathname);
    if (!expectedTypes || !["GET", "HEAD"].includes(request.method)) return notFound();
    const response = await context.next();
    const contentType = (response.headers.get("Content-Type") || "").split(";")[0].trim();
    const validType = expectedTypes.includes(contentType);
    // Pages falls back to index.html for missing files in an SPA deployment.
    return response.status === 304 || validType ? response : notFound();
  }

  if (!env.TRAQ_CLIENT_ID || !env.TRAQ_CLIENT_SECRET) {
    return authJson({ error: "traQ authentication is not configured" }, 503);
  }

  const session = await getSession(request, env);
  if (!session) {
    if (pathname.startsWith("/api/")) {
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
  if (pathname === "/years" || pathname.startsWith("/years/")) {
    const allowed = await canAccessArchivePath({ env, request, pathname, session });
    if (!allowed) return notFound();
    const fileResponse = await serveArchivePdf(context, pathname);
    if (fileResponse) return protectedResponse(fileResponse);
  }
  if (shouldLogPage(request, pathname)) {
    context.waitUntil(
      recordAccess(request, env, session).catch((error) => {
        console.error("Failed to record access", error);
      })
    );
  }

  return protectedResponse(await context.next());
}
