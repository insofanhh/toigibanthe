// Local-only HTTP fixture. Load into a test server with node --require.
const fs = require("node:fs");
const statePath = process.env.TEST_GOONG_STUB_FILE;
if (statePath) {
  const database = new URL(process.env.DATABASE_URL);
  const site = new URL(process.env.SITE_URL);
  if (database.hostname !== "127.0.0.1" || database.port !== "3328" ||
      !database.pathname.startsWith("/qa_") || site.hostname !== "127.0.0.1")
    throw Error("Goong fixture requires an isolated local test server");
  process.env.GOONG_API_KEY = "local-fixture-only";
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.hostname !== "rsapi.goong.io") return realFetch(input, init);
    const state = JSON.parse(fs.readFileSync(statePath, "utf8"));
    if (state.fail) return new Response("Unavailable", {status:503});
    return Response.json({routes:[{legs:[{
      distance:{value:state.metres ?? 2400}, duration:{value:0},
    }],overview_polyline:{points:""}}]});
  };
}
