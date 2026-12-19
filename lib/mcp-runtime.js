/**
 * dsh-skills-ext — MCP runtime: contributes this plugin's configured servers
 * to the harness MCP manager (`ctx.mcpManager`).
 *
 * The manager merges profile-configured servers with plugin registrations,
 * mounts the `@deepseek-ai/dsh-mcp-client` instances, owns OAuth
 * authorization and publishes status. This plugin's `mcp.json` stays the
 * configuration source: on every sync it registers, replaces and removes its
 * entries for the plugin's lifetime.
 */

import { serverToolPrefix } from "./mcp.js";

/**
 * @param {unknown} error - thrown value.
 * @returns {string} short message.
 */
function textOf(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Project one normalised server into a manager registration entry.
 * @param {object} server - normalised server.
 * @returns {object} registration entry (no enabled field).
 */
function registrationEntry(server) {
  /** @type {Record<string, unknown>} */
  const entry = { transport: server.transport };
  if (server.transport === "stdio") {
    entry.command = server.command;
    if (Array.isArray(server.args)) entry.args = [...server.args];
    if (server.env !== undefined) entry.env = { ...server.env };
    if (typeof server.cwd === "string" && server.cwd !== "") entry.cwd = server.cwd;
  } else {
    entry.url = server.url;
    if (server.headers !== undefined) entry.headers = { ...server.headers };
    if (server.oauth !== undefined) entry.oauth = { ...server.oauth };
  }
  for (const key of ["toolCallTimeoutMs", "startupTimeoutMs", "closeTimeoutMs", "reconnect", "toolLoading"]) {
    if (server[key] !== undefined) entry[key] = server[key];
  }
  return entry;
}

/**
 * Map a manager connection status to the plugin page's compact status view.
 * @param {object | undefined} status - manager status object.
 * @param {object | undefined} view - manager list view (for authorization view).
 * @returns {{ phase: string, toolCount: number, error?: string, reason?: string }}
 */
function compactStatus(status, view) {
  const state = status && typeof status === "object" ? status.state : undefined;
  switch (state) {
    case "connected":
      return { phase: "active", toolCount: Number(status.toolCount) || 0 };
    case "connecting":
    case "reconnecting":
      return { phase: "pending", toolCount: 0 };
    case "waiting-authorization":
      return {
        phase: "auth",
        toolCount: 0,
        ...(typeof status.reason === "string" ? { reason: status.reason } : {}),
      };
    case "waiting-credentials":
      return {
        phase: "failed",
        toolCount: 0,
        ...(typeof status.lastError === "string" ? { error: status.lastError } : {}),
      };
    case "failed":
      return {
        phase: "failed",
        toolCount: 0,
        ...(typeof status.lastError === "string" && status.lastError !== ""
          ? { error: status.lastError }
          : { error: `MCP ${status.reason ?? "failed"}` }),
      };
    case "disabled":
    case "closed":
      return { phase: "stopped", toolCount: 0 };
    default:
      return { phase: "pending", toolCount: 0 };
  }
}

/**
 * Create the runtime bound to one service instance.
 * @param {object} ctx - the plugin context.
 * @returns {{
 *   sync: (servers: readonly object[]) => Promise<void>,
 *   unmount: (name: string) => Promise<void>,
 *   restart: (server: object) => Promise<void>,
 *   status: (server: object) => { phase: string, toolCount: number, error?: string },
 *   authorizationOf: (serverName: string) => (object | undefined),
 *   toolCount: (serverName: string) => number,
 *   toolsOf: (serverName: string) => Array<{name: string, description: string}>,
 *   authorize: (server: object) => Promise<object>,
 *   signOut: (server: object) => Promise<void>,
 *   available: () => boolean,
 *   dispose: () => Promise<void>,
 * }}
 */
export function createMcpRuntime(ctx) {
  /** The host MCP manager service, read lazily so activation order does not matter. */
  const manager = () => (typeof ctx.get === "function" ? ctx.get("mcpManager") : undefined);
  /** @type {Map<string, { dispose: () => void, signature: string }>} */
  const registered = new Map();
  /** @type {Map<string, string>} */
  const errors = new Map();

  /** The server's currently registered tools, with the shared prefix stripped. */
  const toolsOf = (serverName) => {
    const tools = typeof ctx.get === "function" ? ctx.get("tools") : undefined;
    if (!tools) return [];
    let schemas;
    try {
      // DSH >= 0.3 removed `ctx.tools.schemas()`; DSH <= 0.2.x keeps it.
      if (typeof tools.getAll === "function") schemas = tools.getAll();
      else if (typeof tools.schemas === "function") schemas = tools.schemas();
      else return [];
    } catch {
      return [];
    }
    if (!Array.isArray(schemas)) return [];
    const prefix = serverToolPrefix(serverName);
    try {
      return schemas
        .filter((schema) => schema && typeof schema.name === "string" && schema.name.startsWith(prefix))
        .map((schema) => ({
          name: String(schema.name).slice(prefix.length),
          description: typeof schema.description === "string" ? schema.description : "",
        }));
    } catch {
      return [];
    }
  };

  /** How many tools the server currently owns. */
  const toolCount = (serverName) => toolsOf(serverName).length;

  const signatureOf = (server) => JSON.stringify(registrationEntry(server));

  /** Drop one registration from the manager. */
  const drop = (name) => {
    const record = registered.get(name);
    if (record === undefined) return;
    registered.delete(name);
    try {
      record.dispose();
    } catch {
      /* the manager is going away or already removed it */
    }
  };

  /** Reconcile the registered set with the configured server list. */
  const sync = async (servers) => {
    const mgr = manager();
    if (!mgr || typeof mgr.register !== "function") return;
    const wanted = new Map();
    for (const server of servers) {
      if (server && server.enabled !== false && typeof server.serverName === "string") {
        wanted.set(server.serverName, server);
      }
    }
    for (const name of [...registered.keys()]) {
      const target = wanted.get(name);
      if (target === undefined || registered.get(name).signature !== signatureOf(target)) {
        drop(name);
        // Let the manager's removal effect settle before re-registering the same name.
        await Promise.resolve();
      }
    }
    for (const [name, server] of wanted) {
      if (registered.has(name)) continue;
      try {
        const dispose = mgr.register(name, registrationEntry(server));
        registered.set(name, {
          dispose,
          signature: signatureOf(server),
        });
        errors.delete(name);
      } catch (error) {
        errors.set(name, textOf(error));
      }
    }
    for (const name of [...errors.keys()]) {
      if (!wanted.has(name)) errors.delete(name);
    }
  };

  /** Drop one mounted server by name. */
  const unmount = async (name) => {
    drop(name);
    errors.delete(name);
  };

  /** Restart one server with its current configuration. */
  const restart = async (server) => {
    const mgr = manager();
    if (!mgr || typeof mgr.restart !== "function") return;
    try {
      await mgr.restart(server.serverName);
      errors.delete(server.serverName);
    } catch (error) {
      errors.set(server.serverName, textOf(error));
    }
  };

  /** Current status of one configured server. */
  const status = (server) => {
    if (server.enabled === false) return { phase: "stopped", toolCount: 0 };
    const name = server.serverName;
    const error = errors.get(name);
    if (error !== undefined) return { phase: "failed", toolCount: 0, error };
    const mgr = manager();
    if (!mgr || typeof mgr.list !== "function") return { phase: "stopped", toolCount: 0 };
    let view;
    try {
      view = mgr.list().find((entry) => entry.name === name);
    } catch {
      view = undefined;
    }
    if (view === undefined) return { phase: "pending", toolCount: 0 };
    return compactStatus(view.status, view);
  };

  /** The manager's current authorization attempt view for one server, when one exists. */
  const authorizationOf = (serverName) => {
    const mgr = manager();
    if (!mgr || typeof mgr.list !== "function") return undefined;
    try {
      const view = mgr.list().find((entry) => entry.name === serverName);
      return view !== undefined && view.authorization !== undefined ? view.authorization : undefined;
    } catch {
      return undefined;
    }
  };

  /** Begin (or resume) OAuth authorization for one server. */
  const authorize = async (server) => {
    const mgr = manager();
    if (!mgr || typeof mgr.startAuthorization !== "function") {
      throw new Error("the host MCP manager is unavailable");
    }
    return await mgr.startAuthorization(server.serverName);
  };

  /** Remove the saved OAuth grant for one server. */
  const signOut = async (server) => {
    const mgr = manager();
    if (!mgr || typeof mgr.signOut !== "function") {
      throw new Error("the host MCP manager is unavailable");
    }
    await mgr.signOut(server.serverName);
  };

  return {
    sync,
    unmount,
    restart,
    status,
    authorizationOf,
    toolCount,
    toolsOf,
    authorize,
    signOut,
    available: () => {
      const mgr = manager();
      return Boolean(mgr && typeof mgr.register === "function");
    },
    dispose: async () => {
      for (const name of [...registered.keys()]) drop(name);
      errors.clear();
    },
  };
}
