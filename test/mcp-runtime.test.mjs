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

if (failures > 0) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
