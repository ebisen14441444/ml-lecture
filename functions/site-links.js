const LEGACY_HOSTS = new Set([
  "ml-lecture.pages.dev",
  "ml-lecture-site.pages.dev",
]);

// Old Pages deployments are closed independently of the current portal.
// Existing database links must always use the authenticated, current site.
export function normalizeSiteLink(value) {
  if (!value) return "";
  try {
    const url = new URL(value);
    const isLegacyHost = LEGACY_HOSTS.has(url.hostname) ||
      url.hostname.endsWith(".ml-lecture.pages.dev") ||
      url.hostname.endsWith(".ml-lecture-site.pages.dev");
    if (["http:", "https:"].includes(url.protocol) && isLegacyHost) {
      return `https://ml-lecture.com${url.pathname}${url.search}${url.hash}`;
    }
  } catch {
    // Relative links already use the current site.
  }
  return value;
}
