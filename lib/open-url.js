/** Open an http(s) URL in the default browser of the machine running the Host. */
import { spawn } from "node:child_process";

/**
 * Whether a value is an absolute http(s) URL this module may hand to a browser.
 * @param {unknown} value - candidate URL.
 * @returns {boolean} true for http(s) URLs.
 */
export function isHttpUrl(value) {
  return typeof value === "string" && /^https?:\/\//i.test(value);
}

/**
 * The platform command that opens a URL in the default browser.
 * @param {string} url - validated http(s) URL.
 * @param {string} [platform] - Node's `process.platform`.
 * @returns {{ command: string, args: string[], windowsVerbatimArguments?: boolean }} command and arguments.
 */
export function openCommand(url, platform = process.platform) {
  // `start` is cmd's documented builtin: the empty quoted title keeps the URL
  // from being taken as the window title, and quoting the URL protects `&` and
  // `%` sequences from cmd's own parsing. windowsVerbatimArguments keeps Node
  // from re-quoting the already quoted command line.
  if (platform === "win32") {
    return {
      command: process.env.ComSpec || "cmd.exe",
      args: ["/d", "/c", `start "" "${url}"`],
      windowsVerbatimArguments: true,
    };
  }
  if (platform === "darwin") return { command: "open", args: [url] };
  return { command: "xdg-open", args: [url] };
}

/**
 * Launch the host machine's default browser for one URL without waiting for it.
 * @param {string} url - http(s) URL to open.
 * @returns {boolean} true once the spawn was started.
 * @throws when the URL is not http(s).
 */
export function openExternalUrl(url) {
  if (!isHttpUrl(url)) throw new Error("openExternalUrl: expected an http(s) URL");
  const plan = openCommand(url);
  const child = spawn(plan.command, plan.args, {
    detached: true,
    stdio: "ignore",
    ...(plan.windowsVerbatimArguments === true ? { windowsVerbatimArguments: true } : {}),
  });
  child.on("error", () => {
    /* a missing opener leaves the printed link usable */
  });
  child.unref();
  return true;
}
