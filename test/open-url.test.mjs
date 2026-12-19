/**
 * Tests for the Host-side external-browser opener used after the user confirms.
 * Run: node test/open-url.test.mjs
 */
import { isHttpUrl, openCommand } from "../lib/open-url.js";

let failures = 0;
/**
 * @param {string} label - check description.
 * @param {boolean} condition - expected truthiness.
 */
function check(label, condition) {
  if (condition) {
    console.log(`ok   ${label}`);
    return;
  }
  failures += 1;
  console.log(`FAIL ${label}`);
}

check("https URL is accepted", isHttpUrl("https://mcp.cloudflare.com/authorize?x=1"));
check("http loopback URL is accepted", isHttpUrl("http://127.0.0.1:57022/callback"));
check("javascript: is rejected", !isHttpUrl("javascript:alert(1)"));
check("file: is rejected", !isHttpUrl("file:///C:/Windows/win.ini"));
check("non-string is rejected", !isHttpUrl(null));

const win = openCommand("https://example.com/a?b=1", "win32");
check(
  "Windows uses cmd start with an empty title and a quoted URL",
  win.command.toLowerCase().endsWith("cmd.exe") &&
    win.args[0] === "/d" &&
    win.args[1] === "/c" &&
    win.args[2] === 'start "" "https://example.com/a?b=1"' &&
    win.windowsVerbatimArguments === true,
);
check("macOS uses open", openCommand("https://example.com", "darwin").command === "open");
check("Linux uses xdg-open", openCommand("https://example.com", "linux").command === "xdg-open");

if (failures > 0) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall checks passed");
