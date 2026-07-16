import { authJson } from "../../auth.js";

export async function onRequestGet({ data }) {
  const session = data.authSession;
  if (!session) {
    return authJson({ error: "Authentication required" }, 401);
  }

  return authJson({
    user: {
      id: session.userId,
      username: session.username,
      displayName: session.displayName,
    },
  });
}
