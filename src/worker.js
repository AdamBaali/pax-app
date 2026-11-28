// Cloudflare Worker entry point.
//
// Static files in `public/` are served directly by Workers Static Assets (see
// `wrangler.jsonc`). Only `/api/*` requests reach this script, because
// `assets.run_worker_first` is limited to that path.

import { API_PREFIX, resolveApi } from './api.js';

export default {
  /**
   * @param {Request} request
   * @param {{ ASSETS: { fetch: (req: Request) => Promise<Response> } }} env
   */
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (!pathname.startsWith(API_PREFIX)) {
      return env.ASSETS.fetch(request);
    }

    const { status, body, matched } = resolveApi(request.method, pathname);
    if (!matched) console.warn(`Unhandled API call: ${request.method} ${pathname}`);

    return Response.json(body, {
      status,
      headers: { 'Cache-Control': 'no-store' },
    });
  },
};
