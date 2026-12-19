/**
 * Tests for the MCP runtime's tool inventory across DSH host generations.
 *
 * DSH <= 0.2.x exposed `ctx.tools.schemas()`; DSH >= 0.3 removed it and lists
 * the registered tool definitions through `ctx.tools.getAll()`.
 * Run: node test/mcp-runtime.test.mjs
 */
import { createMcpRuntime } from "../lib/mcp-runtime.js";

let failures = 0;
/**
 * Assert one condition and print its result.
 * @param {string} label - what is being checked.
 * @param {boolean} condition - expected truthiness.
 * @param {unknown} [detail] - printed on failure.
 */
function check(label, condition, detail) {
  if (condition) {
    console.log(`ok   ${label}`);
    return;
  }
  failures += 1;
  console.log(`FAIL ${label}`);
  if (detail !== undefined) console.log("     ", JSON.stringify(detail));
}

const definitions = [
  { name: "mcp__probe__echo", description: "Echo back" },
  { name: "mcp__probe__add", description: "Add numbers" },
  { name: "run_code", description: "Not an MCP tool" },
];

/** Build one runtime over a fake tools service. */
function runtimeWith(tools) {
  return createMcpRuntime({
    get: (name) => (name === "tools" ? tools : undefined),
  });
}

// --- DSH >= 0.3: ctx.tools.getAll() ---------------------------------------
const modern = runtimeWith({ getAll: () => definitions });
const modernTools = modern.toolsOf("probe");
check("0.3 getAll() inventory is read", modernTools.length === 2, modernTools);
check(
  "server prefix is stripped",
  modernTools[0].name === "echo" && modernTools[0].description === "Echo back",
  modernTools[0],
);
check("toolCount reads the same inventory", modern.toolCount("probe") === 2, modern.toolCount("probe"));
check("other servers' tools are ignored", modern.toolsOf("other").length === 0);

// --- DSH <= 0.2.x: ctx.tools.schemas() ------------------------------------
const legacy = runtimeWith({ schemas: () => definitions });
const legacyTools = legacy.toolsOf("probe");
check("0.2 schemas() inventory still works", legacyTools.length === 2, legacyTools);

// --- newer API wins when both exist ---------------------------------------
let schemasCalls = 0;
const both = runtimeWith({
  getAll: () => definitions,
  schemas: () => {
    schemasCalls += 1;
    return [];
  },
});
check("getAll() is preferred over the removed schemas()", both.toolsOf("probe").length === 2);
check("schemas() is not called when getAll() exists", schemasCalls === 0);

// --- missing / failing roots degrade to an empty inventory ----------------
check("no tools service yields no tools", runtimeWith(undefined).toolsOf("probe").length === 0);
check(
  "a throwing root yields no tools",
  runtimeWith({
    getAll: () => {
      throw new Error("no root registry");
    },
  }).toolsOf("probe").length === 0,
);
check(
  "a `tools` object without an inventory API yields no tools",
  runtimeWith({ get: () => undefined }).toolsOf("probe").length === 0,
);
check(
  "a non-array answer yields no tools",
  runtimeWith({ getAll: () => null }).toolsOf("probe").length === 0,
);

// --- host MCP manager registration ----------------------------------------
/** A tiny stand-in for the DSH mcpManager service. */
function fakeManager() {
  const entries = new Map();
  const calls = [];
  return {
    entries,
    calls,
    register(name, entry) {
      if (entries.has(name)) throw new Error(`already registered: ${name}`);
      entries.set(name, entry);
      calls.push(["register", name, entry]);
      return () => {
        entries.delete(name);
        calls.push(["dispose", name]);
      };
    },
    list() {
      return [...entries.keys()].map((name) => ({
        name,
        configured: false,
        status: { state: "connected", toolCount: 1, connectedAt: 1 },
      }));
    },
    async restart(name) {
      calls.push(["restart", name]);
    },
    async startAuthorization(name) {
      calls.push(["authorize", name]);
      return { id: "attempt-1", phase: "waiting-browser", authorizationUrl: "https://auth.example/page" };
    },
    async signOut(name) {
      calls.push(["signOut", name]);
    },
  };
}

const manager = fakeManager();
const runtime = createMcpRuntime({
  get: (name) => (name === "mcpManager" ? manager : name === "tools" ? { getAll: () => [] } : undefined),
});
check("manager makes the runtime available", runtime.available() === true);
const oauthServer = {
  id: "cf",
  serverName: "cf",
  transport: "streamable-http",
  enabled: true,
  url: "https://mcp.example/mcp",
  headers: { "X-Test": "1" },
  oauth: { credentialKey: "mcp-client/cf", scope: "read" },
};
await runtime.sync([oauthServer]);
check("sync registers the server with mcpManager", manager.entries.has("cf"), [...manager.entries.keys()]);
check(
  "registration carries url, headers and oauth",
  manager.entries.get("cf")?.url === "https://mcp.example/mcp" &&
    manager.entries.get("cf")?.headers["X-Test"] === "1" &&
    manager.entries.get("cf")?.oauth?.credentialKey === "mcp-client/cf" &&
    manager.entries.get("cf")?.oauth?.scope === "read",
  manager.entries.get("cf"),
);
check(
  "status maps connected to active",
  runtime.status(oauthServer).phase === "active" && runtime.status(oauthServer).toolCount === 1,
  runtime.status(oauthServer),
);
check(
  "authorize delegates to the manager",
  (await runtime.authorize(oauthServer)).authorizationUrl === "https://auth.example/page",
);
check("signOut delegates to the manager", (await runtime.signOut(oauthServer), manager.calls.some((call) => call[0] === "signOut")));
await runtime.restart(oauthServer);
check("restart delegates to the manager", manager.calls.some((call) => call[0] === "restart"));

// A disabled server is not registered; when re-enabled it registers again.
await runtime.sync([{ ...oauthServer, enabled: false }]);
check("disabled server is unregistered", manager.entries.has("cf") === false);
check("disabled server reports stopped", runtime.status({ ...oauthServer, enabled: false }).phase === "stopped");
await runtime.sync([oauthServer]);
check("re-enabling registers again", manager.entries.has("cf"));

// Changed config replaces the registration.
await runtime.sync([{ ...oauthServer, url: "https://mcp2.example/mcp" }]);
check(
  "changed config replaces the registration",
  manager.entries.get("cf")?.url === "https://mcp2.example/mcp",
  manager.entries.get("cf"),
);
await runtime.dispose();
check("dispose removes the registration", manager.entries.size === 0);

// OAuth waiting state comes through as the auth phase without an error line.
const authManager = fakeManager();
authManager.list = () => [
  { name: "cf", configured: false, status: { state: "waiting-authorization", reason: "missing", lastError: "MCP OAuth requires authorization: missing" } },
];
const authRuntime = createMcpRuntime({ get: (name) => (name === "mcpManager" ? authManager : undefined) });
check(
  "waiting-authorization maps to the auth phase",
  authRuntime.status(oauthServer).phase === "auth" && authRuntime.status(oauthServer).reason === "missing",
  authRuntime.status(oauthServer),
);

// The manager's live attempt view (including the browser URL) is exposed for the UI/tool poll.
const urlManager = fakeManager();
urlManager.list = () => [
  {
    name: "cf",
    configured: false,
    status: { state: "waiting-authorization", reason: "missing", lastError: "" },
    authorization: { id: "attempt-9", phase: "waiting-browser", authorizationUrl: "https://auth.example/start" },
  },
];
const urlRuntime = createMcpRuntime({ get: (name) => (name === "mcpManager" ? urlManager : undefined) });
check(
  "authorizationOf returns the manager's attempt view",
  urlRuntime.authorizationOf("cf")?.id === "attempt-9" &&
    urlRuntime.authorizationOf("cf")?.authorizationUrl === "https://auth.example/start",
  urlRuntime.authorizationOf("cf"),
);
check("authorizationOf is undefined for an unknown server", urlRuntime.authorizationOf("nope") === undefined);

// An unavailable manager reports unavailable and registers nothing.
const noManager = createMcpRuntime({ get: () => undefined });
await noManager.sync([oauthServer]);
check("no manager means unavailable", noManager.available() === false);

if (failures > 0) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
