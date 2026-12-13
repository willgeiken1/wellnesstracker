# First TestFlight build (M4-02)

The store build runs on EAS cloud's free tier, as the plan decided (O-12). Everything else stays local.
Only Will does the steps that sign in to Apple or Expo. Agents never handle his passwords, keys or codes.

## Automatic deploys (Will approved, Nov 27 2026)

Will asked for builds and updates to happen on their own after each merge to main, replacing the manual steps below.
- `.github/workflows/deploy-ios.yml` runs on GitHub when a change to the app merges to main (docs, design notes, UI test flows and tests don't count). If a TestFlight build already has this native code (an EAS build with the same fingerprint), it publishes an over-the-air update to the `production` channel. If the native code changed, it builds nothing and publishes nothing (an update would need native code no installed app has): the change waits on main, and so does every merge after it, until a **Build now** run. Since Dec 5 2026 (Will: bundle changes into fewer builds), native changes no longer build on merge. Since Dec 4 2026 this runs on GitHub's free runner instead of Expo Workflows, so merges use no Expo CI/CD minutes; it replaced `.eas/workflows/deploy-production.yml`.
- **Build now** builds main as it is and sends it to TestFlight: everything merged since the last build, in one build (the build number rises on its own). Each one is Will's OK for that build. Claude starts it on Will's tap with `gh api -X POST repos/willgeiken1/wellnesstracker/actions/workflows/deploy-ios.yml/dispatches -f ref=main -f 'inputs[mode]=build'`; by hand it is GitHub's Actions tab, Deploy iOS, Run workflow, mode `build`. It spends no build when a build with this native code already exists or is running (tick force to build anyway). Mode `check` builds nothing and only lists what is waiting; mode `update` publishes an update the way a merge would, to resend one that failed.
- Each run's summary (Actions tab, the run) says whether it published, waited or built. A manual run's summary, and a waiting merge's, also lists the merges since the last TestFlight build, with ⚙️ on the ones that touch native files. The decision is in `scripts/deploy-ios-plan.sh` (`tests/deploy-ios-plan.test.mjs`).
- The store build includes expo-updates (`runtimeVersion` policy `fingerprint`, checked on launch, waiting up to 5 s for a newer update before running the stored one; since Dec 4, after an update that crashed at launch couldn't be replaced by its fix). The phone-only `free-iphone` build keeps updates off. Updates reach only builds that include expo-updates.
- **Will approves each ship (Dec 11 2026, Will: "Do both").** The workflow has two jobs. `plan` decides and runs the app's checks in the `expo-plan` environment (main only, no approval) with its `EXPO_VIEW_TOKEN`. `ship` runs only when plan says build or update, in the `expo-release` environment: GitHub holds it until Will approves it (the email or notification from GitHub, then Review deployments, tick expo-release, Approve and deploy), and only that environment holds `EXPO_PUBLISH_TOKEN`, the token that can publish. Ship refuses to run if expo-release has lost its required reviewer or its main-only rule. A merge that waits for Build now, and every check run, asks for nothing. Build now asks once more after its Run workflow tap; a merge that lands while that approval waits keeps waiting for it (up to 200 minutes). While one ship waits for approval, later merges queue behind it and collapse into one run, which asks only after the first is approved or rejected; rejecting publishes nothing and lets the newest one ask. An unanswered approval expires after 30 days. Build Android runs in `expo-release` too. A missing token fails the run in red; nothing skips in silence. Agents never approve a deployment, even if their GitHub access could.
- One-time setup, Will only (settings no agent can change), in this order so deploys never stop:
  1. GitHub, this repo, Settings, Environments, New environment `expo-release`. Tick Required reviewers and add willgeiken1. Leave Prevent self-review unticked (he is the only reviewer) and Allow administrators to bypass unticked. Deployment branches: Selected branches, add `main`.
  2. expo.dev, Access tokens: create a new token named `github-publish`. In `expo-release`, add it as the environment secret `EXPO_PUBLISH_TOKEN`.
  3. New environment `expo-plan`: no reviewers, Deployment branches: Selected branches, add `main`. Add the environment secret `EXPO_VIEW_TOKEN`: a token from an Expo robot user with the Viewer role if the account offers robot users, otherwise a second regular token named `github-plan` (still kept off other branches by expo-plan).
  4. Merge the change. The next deploy asks for approval; approve it and check the run's summary says it published or built.
  5. Settings, Secrets and variables, Actions: delete the repository secret `EXPO_TOKEN`. At expo.dev, revoke the old token it held.
  If a Viewer token can't plan (the run fails at "Fingerprint native code", or every merge waits for Build now though no native code changed), replace `EXPO_VIEW_TOKEN` with a regular token.
- Earlier setup: connect the repo in the Expo project's GitHub settings with base directory `native`; let EAS store the App Store Connect API key (`npx eas-cli@latest credentials --platform ios`, production, App Store Connect API Key, set up for EAS Submit). The app's App Store ID (6835021129) is in `eas.json` as `submit.production.ios.ascAppId`. The GitHub part works from a phone in Safari: link GitHub under expo.dev account settings, Connections, then connect the repo with base directory `native` in the project's Project settings, GitHub; the Expo GitHub link is no longer needed for deploys.
- Free plan: 15 iOS builds and 60 CI/CD minutes a month; this deploy uses no CI/CD minutes. Each Build now uses a build, however many native changes it carries; JavaScript-only merges use only update downloads (1,000 monthly users on Free).

## What this repo sets up

- `eas.json` has a `production` profile: store distribution, Release build, build number kept by EAS and raised on every build (`appVersionSource: remote`, `autoIncrement`), and Node pinned to the CI version. The `free-iphone` profile is unchanged.
- `app.json` sets `ios.config.usesNonExemptEncryption: false`, so each build says the app only uses standard encryption (HTTPS) and TestFlight stops asking the export question.
- Capabilities come from the config plugins: HealthKit and the App Group `group.com.insightwellness.app` on `com.insightwellness.app`, and the App Group on the share extension `com.insightwellness.app.share`. EAS registers the extension and the App Group and turns the capabilities on during the first build.

## Will's one-time steps

1. **Register the App ID.** At developer.apple.com/account, open Certificates, Identifiers & Profiles, then Identifiers, then +. Pick App IDs, then App. Description `Insight Wellness`, Bundle ID Explicit `com.insightwellness.app`. Tick **HealthKit** and **App Groups**, then Register. If Apple says the ID is taken, stop and tell Claude; don't pick another one.
2. **Create the app record.** At appstoreconnect.apple.com, open Apps, then + and New App. Platform iOS, name `Insight Wellness`, primary language English (U.S.), bundle ID `com.insightwellness.app`, SKU `insight-wellness` (any unique text works; nobody sees it), Full Access. If the name is taken, stop and tell Claude. On an individual account, the App Store shows your legal name as the seller. The name under the icon also reads `Insight Wellness` (from `app.json`).
3. **Create the Expo project.** Sign in or sign up (free) at expo.dev and create a project with the slug `insight-daily`. Done Nov 15: its ID is in `app.json` as `extra.eas.projectId`.
4. **Account/sync settings only, if approved for this build.** `EXPO_PUBLIC_` values are baked into the app when it is built, and the cloud build never reads a `.env` file or your Mac's shell (`EXPO_NO_DOTENV=1`). A setting missing from the Expo project's **production** environment is missing from that build, and adding it later needs a new build. Only the two public account/sync values below belong in this step. Database changes and enabling accounts/sync require their own release approval; these are not telemetry settings:

   ```sh
   npx eas-cli@latest env:create --environment production --visibility plaintext --name EXPO_PUBLIC_SUPABASE_URL --value https://pvodxxmfgflvgvbdotlv.supabase.co
   npx eas-cli@latest env:create --environment production --visibility plaintext --name EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY --value "PASTE_PUBLISHABLE_KEY_HERE"
   ```

   - Replace `PASTE_PUBLISHABLE_KEY_HERE` with the key and keep the quotes. Angle brackets would break the command in Terminal.

   - The publishable key starts with `sb_publishable_` and is under Project Settings, API Keys in the Supabase dashboard. Never use the secret or service-role key; `native/src/auth/config.ts` refuses anything else.
   - For an account-enabled build, reconcile the row-sync flag and the separate schema-deployment receipt against the intended target. A flag is not a migration receipt. If either is unknown, stop; do not run a migration to resolve conflicting records. See `docs/DEPLOY.md`, "Row-sync tables for the iPhone app", for the separately approved process.
   - **Reporting hold:** do not request, create, copy, or set a Sentry DSN or PostHog key for this build. If previous build settings might supply either, stop and have the authorized release owner verify the effective configuration privately. Do not paste configuration values into logs, tickets, or chat.
   - **Before building or uploading:** require the reviewed reporting-hold source and a verified build configuration. Do not treat missing keys, this documentation change, or a source test as proof that an installed build sends nothing. Inspect the exact built artifact before a separately approved upload. A TestFlight-only device check can follow a restricted internal install for that purpose: validate that same build with synthetic inputs, including upgrade and queued-report behavior, before broader distribution. Historical reports and older installed clients remain separate reviews.

## Readable crash reports (only once reporting is approved)

Store builds upload their source maps and debug symbols to Sentry, so crash reports show real file names and lines. The upload runs only in a build that has `SENTRY_AUTH_TOKEN`; without it the build skips the upload and still succeeds. The reporting hold above still applies: don't add this token for a build that is under the hold.

1. In Sentry (US), create a React Native project named `insight-app` in the `insight-0j` organization. Its DSN is the `EXPO_PUBLIC_SENTRY_DSN` setting.
2. In Sentry, open Settings, then Organization Tokens, and create a token. Organization tokens can only upload source maps and debug files.
3. Store it as a secret in the Expo project's production environment, pasting the token in place of the placeholder and keeping the quotes:

   ```sh
   npx eas-cli@latest env:create --environment production --visibility secret --name SENTRY_AUTH_TOKEN --value "PASTE_SENTRY_TOKEN_HERE"
   ```

4. Over-the-air updates publish from GitHub, not from EAS, so they read their own copy of the token. Add the same token as the `SENTRY_AUTH_TOKEN` repository secret on GitHub (Settings, Secrets and variables, Actions). Each update's source maps then go to Sentry right after it publishes. Without the secret the step is skipped and the update still publishes.

## Build and upload (Will's Mac, after the PR merges)

From `native/` on an up-to-date `main`:

```sh
npm ci
npx eas-cli@latest login
npx eas-cli@latest build --platform ios --profile production
```

- When asked, sign in to your Apple account in the terminal and pick the team **WILLIAM GERHARD GEIKEN**. Let EAS create the distribution certificate and the provisioning profiles for the app and the share extension.
- Do not auto-submit. Record the exact build ID. Once the release owner has verified pre-upload source, configuration, and artifact evidence and approved upload, submit that specific artifact, not the latest build. Internal distribution or any public release is a separate decision. For an authorized upload, EAS can store an App Store Connect API key on Expo for later uploads.
- This uses one of EAS's free monthly builds. Free builds can wait in a queue before they start.

## Install on the iPhone

1. When the build finishes processing in App Store Connect (usually 10 to 30 minutes), open the app's **TestFlight** tab.
2. Under Internal Testing, add a group, add yourself, and turn on the build.
3. Install **TestFlight** from the App Store on the iPhone and accept the invite.

Internal testing needs no Beta App Review. External testing (M4-11) does.
