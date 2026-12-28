import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const script = new URL("../scripts/check-delete-contract.sh", import.meta.url).pathname;

// A stand-in for curl that answers from a list, one answer per call: "401 2" is a live contract-2 function,
// "401 -" an old function with no contract header, "500 -" a failing one, "down" no answer at all.
function run(answers) {
  const dir = mkdtempSync(join(tmpdir(), "gate-"));
  writeFileSync(join(dir, "answers"), answers.join("\n") + "\n");
  writeFileSync(join(dir, "count"), "0");
  writeFileSync(join(dir, "curl"), `#!/usr/bin/env bash
n=$(cat "${dir}/count"); n=$((n+1)); echo "$n" > "${dir}/count"
line=$(sed -n "\${n}p" "${dir}/answers"); [ -z "$line" ] && line=$(tail -n 1 "${dir}/answers")
[ "$line" = "down" ] && exit 7
set -- $line
printf 'HTTP/2 %s\\r\\n' "$1"
[ "$2" != "-" ] && printf 'x-insight-delete-contract: %s\\r\\n' "$2"
printf '\\r\\n'
`);
  chmodSync(join(dir, "curl"), 0o755);
  try {
    const out = execFileSync("bash", [script], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, ATTEMPTS: "4", SLEEP_SECONDS: "0" }, encoding: "utf8" });
    return { ok: true, out, calls: Number(readFileSync(join(dir, "count"), "utf8")) };
  } catch (error) {
    return { ok: false, out: String(error.stdout), calls: Number(readFileSync(join(dir, "count"), "utf8")) };
  }
}

test("a live contract-2 function lets the update go on", () => {
  const r = run(["401 2"]);
  assert.equal(r.ok, true); assert.equal(r.calls, 1);
});
test("a deploy still queued or running gets time to land", () => {
  const r = run(["401 -", "401 -", "401 2"]);
  assert.equal(r.ok, true); assert.equal(r.calls, 3);
});
test("an old function that keeps answering stops the update", () => {
  const r = run(["401 -"]);
  assert.equal(r.ok, false); assert.equal(r.calls, 4); assert.match(r.out, /Nothing was published or built/);
});
test("a failed deploy or no answer stops the update", () => {
  assert.equal(run(["500 -"]).ok, false);
  assert.equal(run(["down"]).ok, false);
  // A 200 can't be a request with no sign-in, so it never counts, even with the header.
  assert.equal(run(["200 2"]).ok, false);
});
test("the ship job runs the gate before anything is published or built", () => {
  const workflow = readFileSync(new URL("../.github/workflows/deploy-ios.yml", import.meta.url), "utf8");
  const ship = workflow.slice(workflow.indexOf("\n  ship:"));
  const gate = ship.indexOf("bash scripts/check-delete-contract.sh");
  assert.ok(gate > 0, "gate step in ship");
  assert.ok(gate < ship.indexOf("Build and send to TestFlight"));
  assert.ok(gate < ship.indexOf("Publish the update (production channel)"));
  assert.ok(gate < ship.indexOf("EXPO_PUBLISH_TOKEN }}"), "gate runs before the publish token is used");
});
