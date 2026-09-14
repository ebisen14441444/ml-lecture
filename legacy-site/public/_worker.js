const SITE_ORIGIN = "https://ml-lecture.com";

export default {
  fetch(request) {
    const source = new URL(request.url);
    const destination = new URL(SITE_ORIGIN);

    // Assign paths instead of resolving them: a leading // must not change hosts.
    destination.pathname = source.pathname;
    destination.search = source.search;

    return new Response(null, {
      status: 302,
      headers: {
        Location: destination.toString(),
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  },
};
