// Cloudflare Worker entry. Storage = D1 (binding DB). Secret: TOOLS_TOKEN (long random string you also paste into
// your voice platform's tool URLs). Create the tables once: `npm run db:local` or `npm run db:remote`.
import { handleTool } from "./tools.js";
import { SHOP } from "./shop.js";

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/tools/")) {
      try {
        return await handleTool(request, pathname, { db: env.DB, shop: SHOP, token: env.TOOLS_TOKEN });
      } catch (err) {
        console.error(err);
        // Even on a server error, give the model something safe to say.
        return Response.json({ result: "The booking system had a problem. Offer to take a message instead." });
      }
    }
    return new Response("Not found", { status: 404 });
  },
};
