import { MUST_FAIL_WITH, test } from "./fixtures/app.mjs";

// The fixture teardown calls assertClean() and throws. test.fail() would treat
// any error as success; the annotation requires the guard's message. If the
// teardown check is removed, this test passes and the witness fails the run.
// The host is reserved (.invalid) and is not a real service.
// The page's content security policy now stops a fetch to that host before the
// browser sends it, so the probe is a top-level navigation, which the policy does
// not cover and the route layer must catch.
test.fail("a guard hit fails the test", {
  annotation: {
    type: MUST_FAIL_WITH,
    description: "Network guard blocked requests that must not leave the runner",
  },
}, async ({ page }) => {
  await page.goto("/index.html");
  const probe = page.waitForRequest(/leak-probe\.invalid/, { timeout: 10000 });
  await page.evaluate(() => { location.href = "https://leak-probe.invalid/must-not-leave"; }).catch(() => { /* the page is leaving */ });
  await probe;
  await page.waitForTimeout(200);
});
