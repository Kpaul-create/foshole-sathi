// Pages serves the UI from its edge cache. Keep all private requests same-origin.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/') && url.pathname !== '/health') {
      return env.ASSETS.fetch(request);
    }
    const origin = request.headers.get('Origin');
    if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
      return Response.json({ error: 'origin' }, { status: 403 });
    }
    // Switch only after the private cloud runtime has passed its live tests
    // and the migration accounts and session digests have been checked.
    const target = new URL(env.SATHI_ORIGIN === 'desktop'
      ? 'https://foshole-sathi.kpaul-create.workers.dev'
      : 'https://fsathi-runtime.kpaul-create.workers.dev');
    target.pathname = url.pathname;
    target.search = url.search;
    const headers = new Headers();
    for (const name of ['Content-Type', 'Cookie', 'X-Sathi-Session', 'X-Sathi-Boundary']) {
      if (request.headers.has(name)) headers.set(name, request.headers.get(name));
    }
    return fetch(target, { method: request.method, body: request.body, headers, redirect: 'manual' });
  }
};
