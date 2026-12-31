import { ImportPreviewConflict } from '../src/features/importer/errors';
import { Alert } from "react-native";
import { act, fireEvent, render, screen, within } from "@testing-library/react-native";
import { ImportScreen, LegacyImportPrompt } from "../src/features/importer/screen";
import { AuthContext, type AuthState } from "../src/auth/provider";
import { ThemeProvider } from "../src/design/theme-provider";
import { memoryRepository } from "./workout-repository";
import { useState } from "react";
import { router } from "expo-router";
import { legacyV1, legacyV2 } from "../fixtures/pwa-import";
import { pickBackup } from "../src/features/importer/files";
import { t } from "../src/i18n/en";
import { tokens } from "../src/design/tokens";
import { normalizePwa } from "../src/features/importer/local";
import { WorkoutStore } from "../src/data/workout/store";
import { createPhoneBackup } from "../src/phone-only/backup";
import { rpeKey } from "../src/features/workout/logger/model";
jest.mock("expo-router", () => ({
  Stack: { Screen: () => null },
  router: { push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({}),
}));
jest.mock("expo-sharing", () => ({
  getSharedPayloads: () => [],
  clearSharedPayloads: jest.fn(),
}));
jest.mock("../src/features/importer/files", () => ({
  pickBackup: jest.fn(),
  readBackup: jest.fn(),
}));
jest.mock("../src/auth/client", () => ({ getAuthClient: () => null }));
jest.mock("../src/data/database", () => ({ openLocalDatabase: jest.fn() }));
/** What the account answers when it has web app data to bring in, and when it has none. */
const webPlan = { version: 1 as const, rows: [], issues: [{ path: "sessions[0]", reason: "date", raw: null }], unmapped: [], legacy: {}, previewId: "fixture" };
const emptyPlan = { ...webPlan, issues: [] };
async function wrap(overrides: Partial<AuthState> = {}) {
  const repository = memoryRepository();
  Object.defineProperty(repository, "device", {
    value: "20000000-0000-4000-8000-000000000001",
  });
  const state: AuthState = {
    repository,
    session: null,
    demo: false,
    ready: true,
    configured: false,
    configError: null,
    pending: 0,
    conflicts: 0,
    syncStatus: "idle",
    lookAround: jest.fn(),
    signIn: jest.fn(),
    createAccount: jest.fn(),
    signOut: jest.fn(),
    syncNow: jest.fn(async () => {}),
    ...overrides,
  };
  await render(
    <AuthContext.Provider value={state}>
      <ThemeProvider>
        <ImportScreen />
      </ThemeProvider>
    </AuthContext.Provider>,
  );
  return repository;
}
test("file picking previews without writes and Cancel never merges", async () => {
  (pickBackup as jest.Mock).mockResolvedValue(legacyV2);
  const repo = await wrap(),
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await fireEvent.press(
    screen.getByRole("button", { name: t("importChoose") }),
  );
  expect(screen.getByText(t("importStepReview"))).toBeTruthy();
  expect(repo.list("sessions")).toHaveLength(0);
  await fireEvent.press(screen.getByRole("button", { name: t("importMerge") }));
  expect(alert).toHaveBeenLastCalledWith(
    t("importConfirmTitle"),
    t("importConfirmBody"),
    expect.any(Array),
  );
  expect(repo.list("sessions")).toHaveLength(0);
  alert.mockRestore();
});
test("Replace requires its own destructive confirmation and preview counts", async () => {
  (pickBackup as jest.Mock).mockResolvedValue(legacyV2);
  const repo = await wrap();
  await act(async () => {
    repo.save("sessions", { name: "Native fixture" });
  });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await fireEvent.press(
    screen.getByRole("button", { name: t("importChoose") }),
  );
  expect(screen.queryByLabelText(/^Will be removed/)).toBeNull();
  await fireEvent.press(
    screen.getByRole("radio", { name: new RegExp("^" + t("importSelectReplace")) }),
  );
  expect(screen.getByTestId("import-mode-replace")).toBeSelected();
  expect(screen.getByLabelText("Will be removed: 1")).toBeTruthy();
  await fireEvent.press(
    screen.getByRole("button", { name: t("importReplace") }),
  );
  expect(alert).toHaveBeenLastCalledWith(
    t("importReplaceTitle"),
    t("importReplaceBody"),
    expect.arrayContaining([
      expect.objectContaining({
        text: t("importReplaceConfirm"),
        style: "destructive",
      }),
    ]),
  );
  expect(repo.list("sessions")[0].data.name).toBe("Native fixture");
  alert.mockRestore();
});

test("exercise mapping remains editable while typing and updates the preview when valid", async () => {
  (pickBackup as jest.Mock).mockResolvedValue(legacyV1);
  await wrap();
  await fireEvent.press(
    screen.getByRole("button", { name: t("importChoose") }),
  );
  const label = t("importMapLabel").replace("{name}", "Fixture pulley");
  await fireEvent.changeText(screen.getByLabelText(label), "B");
  expect(screen.getByLabelText(label)).toHaveDisplayValue("B");
  expect(screen.getByRole("button", { name: t("importMerge") })).toBeDisabled();
  await fireEvent.changeText(screen.getByLabelText(label), "Bench Press");
  expect(screen.getByLabelText(label)).toHaveDisplayValue("Bench Press");
  expect(
    screen.getByRole("button", { name: t("importMerge") }),
  ).not.toBeDisabled();
});

test("account confirmation sends the UUID from the reviewed preview", async () => {
  const previewId = "10000000-0000-4000-8000-000000000019";
  const legacyImport = jest.fn(async () => ({ ...webPlan, previewId }));
  const alert = jest.spyOn(Alert,"alert").mockImplementation(() => {});
  try {
    await wrap({session: {user:{id:"demo"}} as AuthState["session"], initialPullComplete: true, legacyImport});
    await fireEvent.press(await screen.findByRole("button", {name:t("importAccount")}));
    await fireEvent.press(screen.getByRole("button", {name:t("importMerge")}));
    await act(async () => { alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    expect(legacyImport).toHaveBeenLastCalledWith("commit", {}, previewId);
  } finally { alert.mockRestore(); }
});

test("expired account preview shows an accessible Preview again message", async () => {
  const legacyImport = jest.fn(async (action: string) => {
    if (action === "commit") throw new ImportPreviewConflict();
    return webPlan;
  });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    await wrap({session: {user:{id:"demo"}} as AuthState["session"], initialPullComplete: true, legacyImport});
    await fireEvent.press(await screen.findByRole("button", {name:t("importAccount")}));
    await fireEvent.press(screen.getByRole("button", {name:t("importMerge")}));
    await act(async () => { alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    expect(screen.getByRole("alert")).toHaveTextContent(t("importPreviewAgain"));
    expect(screen.queryByText(t("importDone"))).toBeNull();
  } finally { alert.mockRestore(); }
});

test("opens with plain steps and no technical wording", async () => {
  await wrap();
  expect(screen.getByLabelText("Step 1: Choose your data")).toBeTruthy();
  expect(screen.getByText(/Bring in your data from a backup file/)).toBeTruthy();
  expect(screen.getByText("Use a backup file saved in this app or in the old Insight web app.")).toBeTruthy();
  expect(screen.queryByText(/Oura/)).toBeNull();
  expect(screen.queryByText(/PWA|JSON|native|legacy|\brows?\b/i)).toBeNull();
  // Nothing has been read yet, so no counts, result or error are shown.
  expect(screen.queryByTestId("import-summary")).toBeNull();
  expect(screen.queryByTestId("import-result")).toBeNull();
  expect(screen.queryByTestId("import-error")).toBeNull();
  expect(screen.queryByTestId("import-progress")).toBeNull();
});

test("text and buttons never touch in any of the screen's cards", async () => {
  (pickBackup as jest.Mock).mockReset().mockResolvedValue(legacyV1);
  await wrap({ session: { user: { id: "demo" } } as AuthState["session"], initialPullComplete: true, legacyImport: jest.fn(async () => webPlan) });
  // Two buttons, one above the other.
  const source = within(screen.getByTestId("import-step-source"));
  expect(source.getByRole("button", { name: t("importChoose") })).toBeTruthy();
  expect(await source.findByRole("button", { name: t("importAccount") })).toBeTruthy();
  await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
  for (const id of ["import-step-source", "import-step-review", "import-match", "import-step-confirm"])
    expect(screen.getByTestId(id)).toHaveStyle({ gap: tokens.spacing[2] });
});

test("a file that cannot be read shows a quiet inline row, and Retry picks a file again", async () => {
  (pickBackup as jest.Mock).mockReset().mockRejectedValueOnce(new Error("unreadable")).mockResolvedValue(legacyV2);
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    await wrap();
    await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
    expect(screen.getByTestId("import-error")).toHaveTextContent(new RegExp(t("importError")));
    expect(alert).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole("button", { name: "Retry" }));
    expect(pickBackup).toHaveBeenCalledTimes(2);
    expect(screen.queryByTestId("import-error")).toBeNull();
    expect(screen.getByLabelText("Step 2: Check what was found")).toBeTruthy();
  } finally { alert.mockRestore(); }
});

test("an out-of-date account preview retries by previewing the account again", async () => {
  const legacyImport = jest.fn(async (action: string) => {
    if (action === "commit") throw new ImportPreviewConflict();
    return webPlan;
  });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    await wrap({session: {user:{id:"demo"}} as AuthState["session"], initialPullComplete: true, legacyImport});
    await fireEvent.press(await screen.findByRole("button", {name:t("importAccount")}));
    expect(screen.getByTestId("import-step-review")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", {name:t("importMerge")}));
    await act(async () => { alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    const previews = () => legacyImport.mock.calls.filter(call => call[0] === "preview").length;
    const before = previews();
    await fireEvent.press(screen.getByRole("button", { name: "Retry" }));
    expect(previews()).toBe(before + 1);
    expect(screen.queryByTestId("import-error")).toBeNull();
  } finally { alert.mockRestore(); }
});

test("a finished import shows a result summary from the confirmed preview", async () => {
  (pickBackup as jest.Mock).mockReset().mockResolvedValue(legacyV2);
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    const repo = await wrap();
    Object.defineProperty(repo, "syncFlags", { value: { syncedV1Columns: true } });
    await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
    const found = screen.getByLabelText(/^Entries found: \d+$/).props.accessibilityLabel;
    expect(screen.getByRole("radio", { name: new RegExp("^" + t("importSelectMerge")) })).toBeSelected();
    await fireEvent.press(screen.getByRole("button", { name: t("importMerge") }));
    await act(async () => { alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    const result = within(screen.getByTestId("import-result"));
    expect(result.getByText(t("importDone"))).toBeTruthy();
    expect(result.getByLabelText(found)).toBeTruthy();
    expect(result.queryByLabelText(/^Will be removed/)).toBeNull();
    expect(repo.list("sessions").length).toBeGreaterThan(0);
    expect(screen.queryByTestId("import-step-review")).toBeNull();
    expect(screen.getByRole("button", { name: "Done" })).toBeTruthy();
  } finally { alert.mockRestore(); }
});
test("a backup file this app saved restores its workouts and the phone-side details with them", async () => {
  // Made-up workout on a guest's phone, saved with Save a backup file.
  const from = memoryRepository();
  Object.defineProperty(from, "owner", { value: "guest" });
  // Ids as a real phone makes them, so the restore's row checks pass.
  let n = 0;
  const save = from.save.bind(from);
  from.save = ((table: never, data: never, id?: string) => save(table, data, id ?? `30000000-0000-4000-8000-${String(++n).padStart(12, "0")}`)) as typeof from.save;
  const w = new WorkoutStore(from), s = w.start(undefined, Date.now() - 86_400_000);
  const entry = w.addExercise(s.id, "Squat", 3);
  w.editDraft(entry.id, 0, { weight: "135", reps: "5" }); w.toggleDone(entry.id, 0);
  w.editDraft(entry.id, 1, { weight: "145", reps: "" });
  from.localSave(rpeKey(entry.id, 0), 8);
  w.finish(s.id, { startedAt: Date.now() - 86_400_000, finishedAt: Date.now() - 86_400_000 + 3_600_000, notes: "" });
  (pickBackup as jest.Mock).mockResolvedValue(JSON.parse(createPhoneBackup(from)));
  const repo = await wrap();
  Object.defineProperty(repo, "syncFlags", { value: { syncedV1Columns: false } });
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
    expect(screen.getByText(t("importStepReview"))).toBeTruthy();
    expect(repo.list("sessions")).toHaveLength(0);
    await fireEvent.press(screen.getByRole("button", { name: t("importMerge") }));
    await act(async () => { alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    expect(repo.list("sessions").map((r) => r.id)).toEqual([s.id]);
    expect(repo.list("sets")).toHaveLength(1);
    const restored = new WorkoutStore(repo);
    expect(restored.drafts(entry.id)[1].weight).toBe("145");
    expect(repo.localGet(rpeKey(entry.id, 0))).toBe(8);
  } finally { alert.mockRestore(); }
});

/** A signed-in phone whose sync moves while the screen is open, as the app's provider reports it. */
async function signedIn(start: Partial<AuthState>) {
  const repository = memoryRepository();
  Object.defineProperty(repository, "device", { value: "20000000-0000-4000-8000-000000000001" });
  Object.defineProperty(repository, "syncFlags", { value: { syncedV1Columns: true } });
  const syncNow = jest.fn(async () => {});
  const now: { change: (patch: Partial<AuthState>) => void } = { change: () => {} };
  function Phone() {
    const [auth, setAuth] = useState<AuthState>({
      repository, session: { user: { id: "demo" } } as AuthState["session"], demo: false, ready: true, configured: true, configError: null,
      pending: 0, conflicts: 0, syncStatus: "syncing", initialPullComplete: false,
      lookAround: jest.fn(), signIn: jest.fn(), createAccount: jest.fn(), signOut: jest.fn(), syncNow, ...start,
    });
    now.change = patch => setAuth(a => ({ ...a, ...patch }));
    return <AuthContext.Provider value={auth}><ThemeProvider><ImportScreen /></ThemeProvider></AuthContext.Provider>;
  }
  await render(<Phone />);
  return { repository, syncNow, change: (patch: Partial<AuthState>) => act(async () => { now.change(patch); }) };
}
const choose = async () => {
  (pickBackup as jest.Mock).mockReset().mockResolvedValue(legacyV2);
  await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
};

test("a signed-in phone checks a backup only after its first sync, and then keeps the entries that came with it", async () => {
  const phone = await signedIn({});
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    await choose();
    const hold = within(screen.getByTestId("import-hold"));
    expect(hold.getByText(t("importHoldSyncing"))).toBeTruthy();
    expect(hold.getByText(/nothing has changed or been lost/)).toBeTruthy();
    expect(screen.queryByTestId("import-step-review")).toBeNull();
    expect(screen.queryByRole("button", { name: t("importMerge") })).toBeNull();
    expect(screen.queryByRole("button", { name: t("importReplace") })).toBeNull();
    // There is always a way out while it waits.
    expect(screen.getByRole("button", { name: t("importClose") })).toBeTruthy();
    // The sync brings down a newer copy of a workout the file also holds.
    const row = normalizePwa(legacyV2, []).rows.find(r => r.table === "sessions")!;
    await act(async () => { phone.repository.save("sessions", { ...row.data, notes: "Changed on another phone" }, row.id); });
    await phone.change({ initialPullComplete: true, syncStatus: "idle" });
    expect(screen.queryByTestId("import-hold")).toBeNull();
    expect(screen.getByLabelText("Already here: 1")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: t("importMerge") }));
    await act(async () => { alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    expect(screen.getByText(t("importDone"))).toBeTruthy();
    expect(phone.repository.get("sessions", row.id)?.data.notes).toBe("Changed on another phone");
  } finally { alert.mockRestore(); }
});

test.each(["offline", "attention"] as const)("a first sync that ends %s says so and can be tried again", async (syncStatus) => {
  const phone = await signedIn({ syncStatus });
  await choose();
  const hold = within(screen.getByTestId("import-hold"));
  expect(hold.getByText(t("importHoldFailed"))).toBeTruthy();
  expect(hold.getByText(/nothing has changed or been lost/)).toBeTruthy();
  await fireEvent.press(screen.getByTestId("import-hold-action"));
  expect(phone.syncNow).toHaveBeenCalledTimes(1);
  await phone.change({ syncStatus: "syncing" });
  expect(screen.getByText(t("importHoldSyncing"))).toBeTruthy();
  await phone.change({ syncStatus: "idle", initialPullComplete: true });
  expect(screen.getByTestId("import-step-review")).toBeTruthy();
  expect(pickBackup).toHaveBeenCalledTimes(1);
});

test("with sync turned off, the way on is the sync setting, and turning it on carries on from there", async () => {
  const phone = await signedIn({ syncStatus: "idle" });
  await act(async () => { phone.repository.localSave("settings-prefs", { sync: { on: false } }); });
  await choose();
  expect(within(screen.getByTestId("import-hold")).getByText(t("importHoldOff"))).toBeTruthy();
  await fireEvent.press(screen.getByTestId("import-hold-action"));
  expect(router.push).toHaveBeenLastCalledWith({ pathname: "/settings/[section]", params: { section: "account" } });
  expect(phone.syncNow).not.toHaveBeenCalled();
  await act(async () => { phone.repository.localSave("settings-prefs", { sync: { on: true } }); });
  expect(screen.getByText(t("importHoldSyncing"))).toBeTruthy();
});

test("signed out, a backup is checked straight away", async () => {
  await wrap();
  await choose();
  expect(screen.queryByTestId("import-hold")).toBeNull();
  expect(screen.getByTestId("import-step-review")).toBeTruthy();
});

const webButton = () => screen.queryByRole("button", { name: t("importAccount") });

test("an account with no web app data never hears about a web app account", async () => {
  const legacyImport = jest.fn(async () => emptyPlan);
  await signedIn({ initialPullComplete: true, syncStatus: "idle", legacyImport });
  expect(legacyImport).toHaveBeenCalledTimes(1);
  expect(legacyImport).toHaveBeenCalledWith("preview");
  expect(webButton()).toBeNull();
  expect(screen.queryByText(t("importAccountHint"))).toBeNull();
  expect(screen.queryByTestId("import-error")).toBeNull();
});

test("the web app account button waits for the first sync and the account's answer", async () => {
  let answer: (plan: typeof webPlan) => void = () => {};
  const legacyImport = jest.fn(() => new Promise<typeof webPlan>((resolve) => { answer = resolve; }));
  const phone = await signedIn({ legacyImport });
  expect(legacyImport).not.toHaveBeenCalled();
  await phone.change({ initialPullComplete: true, syncStatus: "idle" });
  expect(legacyImport).toHaveBeenCalledTimes(1);
  expect(webButton()).toBeNull();
  await act(async () => { answer(webPlan); });
  expect(webButton()).toBeTruthy();
  expect(screen.getByText(t("importAccountHint"))).toBeTruthy();
  // Out of reach again, it can't be used, so it isn't offered.
  await phone.change({ syncStatus: "offline" });
  expect(webButton()).toBeNull();
});

test("an account that can't be reached says nothing, and is asked again after a later sync", async () => {
  const legacyImport = jest.fn().mockRejectedValueOnce(new Error("unreachable")).mockResolvedValue(webPlan);
  const phone = await signedIn({ initialPullComplete: true, syncStatus: "idle", legacyImport });
  expect(webButton()).toBeNull();
  expect(screen.queryByTestId("import-error")).toBeNull();
  await phone.change({ syncStatus: "syncing" });
  await phone.change({ syncStatus: "idle" });
  expect(legacyImport).toHaveBeenCalledTimes(2);
  expect(webButton()).toBeTruthy();
});

test("once the web app data is in, its button goes", async () => {
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    await signedIn({ initialPullComplete: true, syncStatus: "idle", legacyImport: jest.fn(async () => webPlan) });
    await fireEvent.press(await screen.findByRole("button", { name: t("importAccount") }));
    await fireEvent.press(screen.getByRole("button", { name: t("importMerge") }));
    await act(async () => { alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    expect(screen.getByText(t("importDone"))).toBeTruthy();
    expect(webButton()).toBeNull();
  } finally { alert.mockRestore(); }
});

test("a file with nothing in it says so and offers nothing to bring in or replace", async () => {
  (pickBackup as jest.Mock).mockReset().mockResolvedValue({ version: 2, sessions: [], workouts: [] });
  await wrap();
  await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
  expect(screen.getByText(t("importNothing"))).toBeTruthy();
  expect(screen.queryByTestId("import-summary")).toBeNull();
  expect(screen.queryByTestId("import-step-confirm")).toBeNull();
  expect(screen.queryByRole("button", { name: t("importMerge") })).toBeNull();
});

test("a backup that only holds phone-side details can still be brought in", async () => {
  const from = memoryRepository();
  Object.defineProperty(from, "owner", { value: "guest" });
  from.localSave("foodWater", { log: { "2026-12-01": [{ id: "a", ml: 250 }] } });
  (pickBackup as jest.Mock).mockReset().mockResolvedValue(JSON.parse(createPhoneBackup(from)));
  const repo = await wrap();
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  try {
    await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
    expect(screen.getByText(t("importOnlyDetails"))).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: t("importMerge") }));
    await act(async () => { alert.mock.calls.at(-1)?.[2]?.[1].onPress?.(); });
    expect(repo.localGet("foodWater")).toEqual({ log: { "2026-12-01": [{ id: "a", ml: 250 }] } });
  } finally { alert.mockRestore(); }
});

test("the web app is only mentioned in the check for a file that came from it", async () => {
  await wrap();
  await choose();
  expect(screen.getByText(new RegExp(t("importWebDetails")))).toBeTruthy();
  const from = memoryRepository();
  Object.defineProperty(from, "owner", { value: "guest" });
  from.save("sessions", { name: "Fixture" }, "30000000-0000-4000-8000-000000000001");
  (pickBackup as jest.Mock).mockResolvedValue(JSON.parse(createPhoneBackup(from)));
  await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
  expect(screen.getByText(t("importFlags"))).toBeTruthy();
  expect(screen.queryByText(new RegExp(t("importWebDetails")))).toBeNull();
});

test("Settings says a restore adds or replaces, as the screen after it does", () => {
  expect(t("settingsRestoreMsg")).toMatch(/add it to what is here, or replace what is here/);
  expect(t("settingsRestoreMsg")).not.toMatch(/^This replaces/);
});

test.each([["found", webPlan, 1], ["none", emptyPlan, 0], ["unreachable", null, 0]] as const)(
  "after signing in, web app data is only announced when there is some: %s", async (_name, plan, alerts) => {
    const repository = memoryRepository();
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    try {
      const value = { repository, session: { user: { id: "demo" } }, ready: true, initialPullComplete: true,
        legacyImport: jest.fn(async () => { if (!plan) throw new Error("unreachable"); return plan; }) } as unknown as AuthState;
      await render(<AuthContext.Provider value={value}><LegacyImportPrompt /></AuthContext.Provider>);
      await act(async () => {});
      expect(value.legacyImport).toHaveBeenCalledTimes(1);
      expect(alert).toHaveBeenCalledTimes(alerts);
      if (alerts) expect(alert).toHaveBeenCalledWith(t("importAccountFound"), t("importAccountFoundBody"), expect.any(Array));
      // An account that couldn't be asked is asked again next time, so it isn't marked as done.
      expect(repository.localGet("pwaImportComplete") ?? null).toBe(plan === emptyPlan ? true : null);
    } finally { alert.mockRestore(); }
  });
const madeUp = (n: number) => `30000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** A phone with one kept workout and one made after its backup, with that backup picked and Replace chosen. */
async function replacing() {
  const from = memoryRepository();
  Object.defineProperty(from, "owner", { value: "guest" });
  const kept = from.save("sessions", { name: "Kept" }, madeUp(1)).id;
  (pickBackup as jest.Mock).mockResolvedValue(JSON.parse(createPhoneBackup(from)));
  const repo = await wrap();
  Object.defineProperty(repo, "syncFlags", { value: { syncedV1Columns: false } });
  const later = madeUp(2);
  await act(async () => { repo.save("sessions", { name: "Kept" }, kept); repo.save("sessions", { name: "Later" }, later); });
  await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
  await fireEvent.press(screen.getByTestId("import-mode-replace"));
  return { repo, kept, later };
}
/** Everything the repository holds, exactly. */
const held = (repo: ReturnType<typeof memoryRepository>) => JSON.stringify(repo.list("sessions").map((r) => [r.id, r.data]));
const button = (key: Parameters<typeof t>[0]) => screen.queryByRole("button", { name: t(key) });
test("something logged after a backup was picked stops a Replace until the numbers are checked again", async () => {
  const { repo, kept } = await replacing();
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  expect(button("importReplace")).toBeTruthy();
  // A setting is not something logged.
  await act(async () => repo.localSave("settings-prefs-note", 1));
  expect(button("importReplace")).toBeTruthy();
  await act(async () => { repo.save("sessions", { name: "While open" }); });
  expect(screen.getByText(t("importMoved"))).toBeTruthy();
  expect(button("importReplace")).toBeNull();
  await fireEvent.press(button("importCheckAgain")!);
  expect(screen.queryByText(t("importMoved"))).toBeNull();
  await fireEvent.press(button("importReplace")!);
  await act(async () => { alert.mock.calls.at(-1)![2]![1].onPress!(); });
  expect(repo.list("sessions").map((r) => r.id)).toEqual([kept]);
  alert.mockRestore();
});
test("something logged while the Replace question is up is kept, and the screen says why it stopped", async () => {
  const { repo } = await replacing();
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await fireEvent.press(button("importReplace")!);
  await act(async () => { repo.save("sessions", { name: "While asked" }); });
  const before = held(repo);
  await act(async () => { alert.mock.calls.at(-1)![2]![1].onPress!(); });
  expect(held(repo)).toBe(before);
  expect(screen.getByText(t("importMoved"))).toBeTruthy();
  expect(screen.queryByText(t("importError"))).toBeNull();
  alert.mockRestore();
});
test("something logged while a backup waits to be added never stops it, and stays", async () => {
  const { repo, kept, later } = await replacing();
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await fireEvent.press(screen.getByTestId("import-mode-merge"));
  const open = madeUp(3);
  await act(async () => { repo.save("sessions", { name: "While open" }, open); });
  expect(screen.queryByText(t("importMoved"))).toBeNull();
  await fireEvent.press(button("importMerge")!);
  await act(async () => { alert.mock.calls.at(-1)![2]![1].onPress!(); });
  expect(repo.list("sessions").map((r) => r.id).sort()).toEqual([kept, later, open].sort());
  alert.mockRestore();
});
test("a backup from a version this app does not know shows the error and changes nothing", async () => {
  const from = memoryRepository();
  Object.defineProperty(from, "owner", { value: "guest" });
  from.save("sessions", { name: "Kept" }, madeUp(1));
  const repo = await wrap();
  await act(async () => { repo.save("sessions", { name: "Later" }, madeUp(2)); });
  const before = held(repo);
  (pickBackup as jest.Mock).mockResolvedValue({ ...JSON.parse(createPhoneBackup(from)), version: 2 });
  await fireEvent.press(screen.getByRole("button", { name: t("importChoose") }));
  expect(screen.getByText(t("importError"))).toBeTruthy();
  expect(button("importMerge")).toBeNull();
  expect(button("importReplace")).toBeNull();
  expect(held(repo)).toBe(before);
});
