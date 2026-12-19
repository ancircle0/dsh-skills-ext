/**
 * dsh-skills-ext — model-facing surface.
 *
 * Registers two agent tools and one runtime skill:
 *   - `skills_ext_mcp`: install / update / enable / restart / remove / authorize
 *     MCP servers through the plugin's own `mcp.json` (the same list the
 *     Settings page edits), and wait for a server to connect and expose its tools.
 *   - `skills_ext_skills`: list the preset skills and link / unlink them into the
 *     user skill root.
 *   - the `skills-ext` skill tells the model when and how to use both.
 *
 * The tools reuse the plugin's core functions and Host service, so the JSON
 * file stays the single configuration source.
 */

import { defineTool } from "@deepseek-ai/dsh-tools";
import { openExternalUrl } from "./open-url.js";
import {
  addPreset,
  linkPresetSkills,
  linkSkill,
  removePreset,
  setScanDepth as storeScanDepth,
  unlinkPresetSkills,
  unlinkSkill,
} from "./core.js";
import { insertServer, removeServer, replaceServer } from "./mcp.js";

/** The runtime skill text: when to use this plugin and the tool workflow. */
const SKILL_CONTENT = `# Skills & MCP (skills-ext)

This plugin owns two things in DSH:

- **MCP servers** configured in \`~/.dsh/skills-ext/mcp.json\` (Settings → Skills与MCP管理 → MCP 服务器), exposed by the
  \`skills_ext_mcp\` tool. Installing an MCP server means adding an entry to that file through the tool — not writing
  profile rows or creating connector bundles.
- **Preset skill directories** whose skills are linked into the user skill root, managed by \`skills_ext_skills\`.

## Installing an MCP server

When the user asks to install / add / configure an MCP server, use \`skills_ext_mcp\` with \`action: "add"\` and:

- \`name\`: the server name (becomes the \`mcp__<name>__<tool>\` prefix).
- \`server\`: the entry, in the common \`mcpServers\` shape:
  - Streamable HTTP, no auth: \`{ "url": "https://example.com/mcp", "headers": { ... } }\`
  - Streamable HTTP, OAuth: \`{ "url": "https://example.com/mcp", "oauth": true }\` (or
    \`"oauth": { "credentialKey": "mcp-client/<name>", "clientId": "...", "scope": "..." }\`).
  - Local stdio: \`{ "command": "npx", "args": ["-y", "some-mcp-server"], "env": { }, "cwd": "..." }\`.

OAuth servers need the user to authorize in a browser. After adding or updating an OAuth server, call
\`skills_ext_mcp\` with \`action: "wait"\`; if the status phase is \`auth\`, first ask the user for confirmation
with the \`ask_user_question\` tool: e.g. question “「<name>」需要 OAuth 授权，是否现在打开外部浏览器完成授权？”
with options "打开外部浏览器" and "暂不打开" (if \`ask_user_question\` is unavailable, ask in plain text). Only when
the user confirms, call \`skills_ext_mcp\` with \`action: "authorize"\` and the server \`name\`. By default it starts
the authorization flow and, as soon as the manager publishes \`authorizationUrl\`, opens that URL in the default
browser of the machine running DSH (pass \`open: false\` to only return the URL). After the browser opens, wait
for its callback: call \`wait\` with \`name\` and \`timeoutMs: 60000\`. While an authorization attempt is active,
\`wait\` keeps polling until the status becomes \`active\` (authorized) or about 60 seconds pass
(\`timedOut: true\`). If it times out with no callback, stop waiting and continue with other work or retry later —
do not spin in a loop. Wait is a blocking call: its result includes \`waitedMs\` (the real elapsed time) — trust
that value and never claim you waited \`timeoutMs\` unless \`waitedMs\` shows it. While waiting, do not use
computer-use/CUA or otherwise inspect or touch the browser window; only wait or ask the user. If the user closed
the tab and wants to reopen the same page, call
\`open_authorization\` with \`name\` — it opens the still-pending \`authorizationUrl\` without starting a new attempt.
If the user prefers to press Connect in the DSH settings page instead, that click is the confirmation and the page
opens the browser itself. A connected server's tools are named \`mcp__<name>__<toolName>\` and can be called directly.

If the user wants to use a skill or capability that depends on a configured MCP server, first call
\`skills_ext_mcp\` with \`action: "ensure"\` for that server (it enables a disabled server, mounts it and waits for its
tools) and then call the \`mcp__<name>__*\` tools it exposes. Use \`skills_ext_mcp\` \`list\` to see configured servers.

For skill management use \`skills_ext_skills\`: \`list\`, \`add_preset\`, \`remove_preset\`, \`link\`, \`unlink\`,
\`link_preset\`, \`unlink_preset\`, \`set_scan_depth\`, \`refresh\`.
`;

const SKILL_DESCRIPTION =
  "Use when the user asks to install or manage an MCP server (including OAuth HTTP servers) in the Skills & MCP plugin, or to manage preset skill directories. Explains the skills_ext_mcp / skills_ext_skills tools and the mcpServers workflow.";

/**
 * Turn a thrown value (including a RemoteError from the Host service) into a tool result.
 * @param {unknown} error - thrown value.
 * @returns {{ ok: false, error: { code: string, message: string } }}
 */
function failure(error) {
  if (error !== null && typeof error === "object" && typeof error.code === "string") {
    const message = typeof error.message === "string" ? error.message : error.code;
    return { ok: false, error: { code: error.code, message } };
  }
  return { ok: false, error: { code: "unknown", message: error instanceof Error ? error.message : String(error) } };
}

/** A compact JSON-safe view of a mcpSnapshot for a tool result. */
function viewOf(snapshot) {
  return {
    available: snapshot.available === true,
    file: snapshot.file,
    servers: (Array.isArray(snapshot.servers) ? snapshot.servers : []).map((server) => ({
      name: server.serverName,
      transport: server.transport,
      enabled: server.enabled !== false,
      endpoint: server.endpoint,
      oauth: server.oauth !== undefined,
      status: server.status,
      ...(server.authorization !== undefined ? { authorization: server.authorization } : {}),
      tools: (Array.isArray(server.tools) ? server.tools : []).map((tool) => tool.name),
    })),
  };
}

/** Find one server in a snapshot by serverName or internal id. */
function findServer(snapshot, name) {
  return (snapshot.servers || []).find((server) => server.serverName === name || server.id === name);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether a manager authorization attempt is still in flight for this server. */
function authorizationActive(server) {
  const authorization = server.authorization;
  return (
    authorization !== undefined &&
    authorization !== null &&
    typeof authorization === "object" &&
    typeof authorization.phase === "string" &&
    ["starting", "waiting-browser", "exchanging", "committing"].includes(authorization.phase)
  );
}

/**
 * Wait until a server leaves pending, or the timeout elapses.
 * @param {object} service - SkillsExtService instance.
 * @param {string} name - server name.
 * @param {number} timeoutMs - max wait.
 * @param {AbortSignal | undefined} signal - tool cancellation.
 * @returns {Promise<object>} tool result.
 */
async function waitForServer(service, name, timeoutMs, signal) {
  const startedAt = Date.now();
  const deadline = startedAt + Math.min(120_000, Math.max(100, Number.isFinite(timeoutMs) ? timeoutMs : 60_000));
  let snapshot = service.mcpSnapshot();
  for (;;) {
    const target = findServer(snapshot, name);
    if (target === undefined) return { ok: false, error: { code: "mcp-missing", message: `unknown MCP server: ${name}` } };
    const phase = target.status && target.status.phase;
    const waitedMs = Date.now() - startedAt;
    if (target.enabled === false) return { ok: true, disabled: true, waitedMs, ...viewOf(snapshot) };
    if (phase === "active") return { ok: true, waitedMs, ...viewOf(snapshot) };
    if (phase === "failed") return { ok: true, waitedMs, ...viewOf(snapshot) };
    // `auth` is only terminal when no authorization attempt is active; while
    // the browser callback is pending, keep waiting.
    if (phase === "auth" && !authorizationActive(target)) {
      return {
        ok: true,
        waitedMs,
        ...viewOf(snapshot),
        instruction: "Authorization is required but no attempt is active. Ask the user for confirmation, then call authorize to open the browser.",
      };
    }
    if (Date.now() >= deadline || (signal && signal.aborted)) {
      return {
        ok: true,
        timedOut: true,
        waitedMs: Date.now() - startedAt,
        ...viewOf(snapshot),
        instruction:
          "Wait timed out before the browser callback arrived. Stop waiting and continue with other work or retry later; do not call computer-use or inspect the browser window.",
      };
    }
    await sleep(250);
    snapshot = service.mcpSnapshot();
  }
}

/** One argument object merged with a possible JSON-string server value. */
function readServerArg(value) {
  let raw = value;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      return { ok: false, error: { code: "invalid-server", message: "server must be a JSON object" } };
    }
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: { code: "invalid-server", message: "server must be a JSON object" } };
  }
  return { ok: true, value: raw };
}

/** Run one skills_ext_mcp action. */
async function runMcpTool(service, args, exec) {
  try {
    const action = typeof args.action === "string" ? args.action : "";
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (action === "list") return { ok: true, ...viewOf(service.mcpSnapshot()) };
    if (action === "add") {
      if (name === "") return { ok: false, error: { code: "mcp-invalid-name", message: "name is required" } };
      const parsed = readServerArg(args.server);
      if (!parsed.ok) return parsed;
      const candidate = { ...parsed.value, serverName: name };
      const { layout, config } = service.readMcpServers();
      const existing = config.servers.find((server) => server.serverName === name || server.id === name);
      const result =
        existing === undefined
          ? insertServer(config.servers, candidate)
          : replaceServer(config.servers, existing.id, candidate);
      if (!result.ok) return { ok: false, error: result.error };
      const snapshot = await service.applyMcpServers(layout, result.value.servers);
      return { ok: true, ...viewOf(snapshot) };
    }
    if (action === "remove") {
      if (name === "") return { ok: false, error: { code: "mcp-missing", message: "name is required" } };
      const snapshot = service.mcpSnapshot();
      const target = findServer(snapshot, name);
      if (target === undefined) return { ok: false, error: { code: "mcp-missing", message: `unknown MCP server: ${name}` } };
      return { ok: true, ...viewOf(await service.mcpRemove({ id: target.id })) };
    }
    if (action === "set_enabled") {
      const snapshot = service.mcpSnapshot();
      const target = findServer(snapshot, name);
      if (target === undefined) return { ok: false, error: { code: "mcp-missing", message: `unknown MCP server: ${name}` } };
      const enabled = args.enabled === true;
      return { ok: true, ...viewOf(await service.mcpToggle({ id: target.id, enabled })) };
    }
    if (action === "restart") {
      const snapshot = service.mcpSnapshot();
      const target = findServer(snapshot, name);
      if (target === undefined) return { ok: false, error: { code: "mcp-missing", message: `unknown MCP server: ${name}` } };
      return { ok: true, ...viewOf(await service.mcpRestart({ id: target.id })) };
    }
    if (action === "authorize") {
      const snapshot = service.mcpSnapshot();
      const target = findServer(snapshot, name);
      if (target === undefined) return { ok: false, error: { code: "mcp-missing", message: `unknown MCP server: ${name}` } };
      if (target.oauth === undefined) {
        return { ok: false, error: { code: "mcp-invalid-oauth", message: "this server has no oauth configuration" } };
      }
      const attempt = await service.mcpAuthorize({ id: target.id });
      const authorizationUrl =
        attempt !== null && attempt !== undefined && typeof attempt.authorizationUrl === "string"
          ? attempt.authorizationUrl
          : undefined;
      if (authorizationUrl === undefined) {
        return {
          ok: true,
          attempt: attempt === undefined ? null : attempt,
          ...(attempt !== null && attempt !== undefined && attempt.phase === "failed"
            ? { instruction: "Authorization failed; see attempt.lastError and retry authorize." }
            : { instruction: `Authorization is still starting; call wait (name "${name}", timeoutMs 60000) or list shortly to see attempt.authorizationUrl.` }),
        };
      }
      const waitHint =
        `Wait for the browser callback: call skills_ext_mcp with action "wait", name "${name}", timeoutMs 60000. ` +
        "The call returns when authorization completes (status active) or after about 60 seconds with `timedOut: true`. " +
        "If it times out with no callback, stop waiting and continue with other work (or retry later); otherwise use the returned status.";
      if (args.open === false) {
        return {
          ok: true,
          attempt,
          instruction:
            `authorizationUrl is ready but open is false so the browser was not opened. Show this URL to the user, ` +
            `or call open_authorization with name "${name}" to open it. ` + waitHint,
        };
      }
      try {
        openExternalUrl(authorizationUrl);
      } catch (error) {
        return {
          ok: true,
          attempt,
          instruction:
            `Could not open the browser automatically (${error instanceof Error ? error.message : String(error)}). ` +
            "Show this authorizationUrl to the user to open manually. " + waitHint,
        };
      }
      return {
        ok: true,
        attempt,
        opened: true,
        instruction: "The authorization URL was opened in the host default browser. Ask the user to finish signing in there. " + waitHint,
      };
    }
    if (action === "open_authorization") {
      const snapshot = service.mcpSnapshot();
      const target = findServer(snapshot, name);
      if (target === undefined) return { ok: false, error: { code: "mcp-missing", message: `unknown MCP server: ${name}` } };
      const authorization = target.authorization;
      const authorizationUrl =
        authorization !== undefined &&
        authorization !== null &&
        typeof authorization === "object" &&
        typeof authorization.authorizationUrl === "string"
          ? authorization.authorizationUrl
          : "";
      if (authorizationUrl === "") {
        return {
          ok: false,
          error: {
            code: "mcp-oauth-url-missing",
            message: "No pending authorization URL for this server; call authorize first and wait for its authorizationUrl.",
          },
        };
      }
      try {
        openExternalUrl(authorizationUrl);
      } catch (error) {
        return failure(error);
      }
      return { ok: true, opened: true, authorizationUrl };
    }
    if (action === "sign_out") {
      const snapshot = service.mcpSnapshot();
      const target = findServer(snapshot, name);
      if (target === undefined) return { ok: false, error: { code: "mcp-missing", message: `unknown MCP server: ${name}` } };
      return { ok: true, ...viewOf(await service.mcpSignOut({ id: target.id })) };
    }
    if (action === "wait" || action === "ensure") {
      if (name === "") return { ok: false, error: { code: "mcp-missing", message: "name is required" } };
      let snapshot = service.mcpSnapshot();
      const target = findServer(snapshot, name);
      if (target === undefined) return { ok: false, error: { code: "mcp-missing", message: `unknown MCP server: ${name}` } };
      if (action === "ensure" && target.enabled === false) {
        snapshot = await service.mcpToggle({ id: target.id, enabled: true });
      }
      return await waitForServer(service, name, args.timeoutMs === undefined ? 60_000 : Number(args.timeoutMs), exec && exec.signal);
    }
    return { ok: false, error: { code: "unknown-action", message: `unknown action: ${action}` } };
  } catch (error) {
    return failure(error);
  }
}

/** Run one skills_ext_skills action. */
async function runSkillsTool(service, args) {
  try {
    const action = typeof args.action === "string" ? args.action : "";
    if (action === "list" || action === "refresh") {
      if (action === "refresh") {
        const current = service.ctx && typeof service.ctx.get === "function" ? service.ctx.get("skills") : undefined;
        if (current && typeof current.invalidateCache === "function") current.invalidateCache();
      }
      return { ok: true, ...viewSkills(await service.state()) };
    }
    if (action === "add_preset") return { ok: true, ...viewSkills(await service.addPreset({ path: args.path })) };
    if (action === "remove_preset") return { ok: true, ...viewSkills(await service.removePreset({ path: args.path })) };
    if (action === "set_scan_depth") return { ok: true, ...viewSkills(await service.setScanDepth({ depth: args.depth })) };
    if (action === "link_preset") return { ok: true, ...viewSkills(await service.linkPreset({ path: args.path })) };
    if (action === "unlink_preset") return { ok: true, ...viewSkills(await service.unlinkPreset({ path: args.path })) };
    if (action === "link" || action === "unlink") {
      const name = typeof args.name === "string" ? args.name.trim() : "";
      if (name === "") return { ok: false, error: { code: "invalid-name", message: "name is required" } };
      if (action === "unlink") return { ok: true, ...viewSkills(await service.unlink({ name })) };
      let dir = typeof args.dir === "string" ? args.dir : "";
      if (dir === "") {
        const snapshot = await service.state();
        const skill = (snapshot.skills || []).find((entry) => entry.name === name);
        if (skill === undefined) return { ok: false, error: { code: "skill-not-found", message: `unknown skill: ${name}` } };
        dir = skill.dir;
      }
      return { ok: true, ...viewSkills(await service.link({ name, dir })) };
    }
    return { ok: false, error: { code: "unknown-action", message: `unknown action: ${action}` } };
  } catch (error) {
    return failure(error);
  }
}

/** Compact skill state for a tool result. */
function viewSkills(snapshot) {
  return {
    skillsRoot: snapshot.skillsRoot,
    scanDepth: snapshot.scanDepth,
    presets: snapshot.presets,
    skills: (Array.isArray(snapshot.skills) ? snapshot.skills : []).map((skill) => ({
      name: skill.name,
      description: skill.description,
      dir: skill.dir,
      link: skill.link,
      ...(skill.duplicate === true ? { duplicate: true } : {}),
    })),
    warnings: snapshot.warnings,
  };
}

/**
 * Register the agent-facing tools and runtime skill on the plugin context.
 * @param {{ ctx: object, service: object }} options - plugin context and service instance.
 * @returns {void}
 */
export function registerAgentSurface({ ctx, service }) {
  const disposers = [];
  const tools = typeof ctx.get === "function" ? ctx.get("tools") : undefined;
  if (tools && typeof tools.register === "function") {
    disposers.push(
      tools.register(
      defineTool({
        name: "skills_ext_mcp",
        description:
          "Manage MCP servers stored by the Skills & MCP plugin (settings → Skills与MCP管理 → MCP 服务器, file ~/.dsh/skills-ext/mcp.json). " +
          'Actions: "list" shows configured servers with status and tool names; "add" adds or replaces a server from `name` + `server` ' +
          '(mcpServers entry: url/headers or oauth for streamable HTTP, command/args/env/cwd for stdio; `oauth: true` uses credentialKey mcp-client/<name>); ' +
          '"remove" deletes one; "set_enabled" toggles enabled; "restart" reconnects; "authorize" starts OAuth authorization for an OAuth server and, once its authorizationUrl is ready, opens it in the host default browser (ask the user first; pass open=false to only return the URL); ' +
          '"open_authorization" opens the already-pending authorizationUrl in the host default browser again (use to reopen an existing page without starting a new attempt); ' +
          '"sign_out" clears its saved OAuth grant; "wait" waits until connected/failed/auth-required — while an OAuth attempt is active it keeps polling for the browser callback up to timeoutMs (default 60000); "ensure" enables if needed and waits, returning its mcp__<name>__* tool names.',
        // Long enough for a wait with the maximum timeoutMs (120s).
        timeoutMs: 180_000,
        parameters: {
          action: {
            type: "string",
            required: true,
            enum: ["list", "add", "remove", "set_enabled", "restart", "authorize", "open_authorization", "sign_out", "wait", "ensure"],
            description: "Operation to perform.",
          },
          name: { type: "string", description: "Server name for add/remove/set_enabled/restart/authorize/open_authorization/sign_out/wait/ensure." },
          server: { type: "json", description: "For add: the server entry object (mcpServers shape)." },
          enabled: { type: "boolean", description: "For set_enabled: desired enabled state." },
          open: { type: "boolean", description: "For authorize: open the authorization URL in the host default browser (default true)." },
          timeoutMs: { type: "number", description: "For wait/ensure: maximum wait in milliseconds (default 60000, max 120000)." },
        },
        output: {
          schema: { type: "json" },
          render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 2) }],
        },
        async execute(args, exec) {
          return await runMcpTool(service, args && typeof args === "object" ? args : {}, exec);
        },
      }),
      ),
    );
    disposers.push(
      tools.register(
      defineTool({
        name: "skills_ext_skills",
        description:
          "Manage preset skill directories of the Skills & MCP plugin: list preset paths and discovered skills (with link status), add/remove a preset path, link/unlink a skill into the DSH user skill root, link/unlink every skill under a preset, set the scan depth, or refresh the skill catalog. " +
          'Actions: "list", "add_preset" (path), "remove_preset" (path), "link" (name, optional dir), "unlink" (name), "link_preset" (path), "unlink_preset" (path), "set_scan_depth" (depth 1–10), "refresh".',
        parameters: {
          action: {
            type: "string",
            required: true,
            enum: ["list", "add_preset", "remove_preset", "link", "unlink", "link_preset", "unlink_preset", "set_scan_depth", "refresh"],
            description: "Operation to perform.",
          },
          path: { type: "string", description: "Preset directory path for add_preset/remove_preset/link_preset/unlink_preset." },
          name: { type: "string", description: "Skill name for link/unlink." },
          dir: { type: "string", description: "Skill directory for link; omitted looks the skill up in the current state." },
          depth: { type: "number", description: "Global scan depth 1–10 for set_scan_depth." },
        },
        output: {
          schema: { type: "json" },
          render: (_args, value) => [{ type: "text", text: JSON.stringify(value, null, 2) }],
        },
        async execute(args) {
          return await runSkillsTool(service, args && typeof args === "object" ? args : {});
        },
      }),
      ),
    );
  }
  const skills = typeof ctx.get === "function" ? ctx.get("skills") : undefined;
  if (skills && typeof skills.register === "function") {
    disposers.push(
      skills.register({
        name: "skills-ext",
        description: SKILL_DESCRIPTION,
        source: "runtime",
        provider: "dsh-skills-ext",
        content: SKILL_CONTENT,
      }),
    );
  }
  if (disposers.length > 0 && typeof ctx.effect === "function") {
    ctx.effect(
      () => () => {
        for (const dispose of disposers) {
          try {
            if (typeof dispose === "function") dispose();
          } catch {
            /* the owning registry may already be gone */
          }
        }
      },
      "skills-ext: agent surface",
    );
  }
}
