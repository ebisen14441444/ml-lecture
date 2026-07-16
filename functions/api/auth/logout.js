import { clearSessionCookie, destroySession } from "../../auth.js";

export async function onRequestGet({ env, request }) {
  await destroySession(request, env);
  return new Response(null, {
    status: 302,
    headers: {
      Location: "/",
      "Cache-Control": "no-store",
      "Set-Cookie": clearSessionCookie(),
    },
  });
}

export const onRequestPost = onRequestGet;
