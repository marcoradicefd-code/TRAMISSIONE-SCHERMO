import assert from "node:assert/strict";
import { test } from "node:test";
import { createStick, StickError, type Adb, type AdbResult } from "./stick.ts";

const ADDRESS = "192.168.0.2:5555";
const PACKAGE = "com.schermotv.app";

type Reply = Partial<AdbResult>;

// A fake stick: answers adb calls by matching on the joined arguments.
function fakeAdb(replies: Record<string, Reply> = {}) {
  const calls: string[][] = [];
  const adb: Adb = async (args) => {
    calls.push(args);
    const joined = args.join(" ");
    const match = Object.keys(replies).find((key) => joined.includes(key));
    return { code: 0, stdout: "", stderr: "", ...(match ? replies[match] : {}) };
  };
  return { adb, calls };
}

const connected: Record<string, Reply> = {
  "connect ": { stdout: `connected to ${ADDRESS}\n` },
  "get-state": { stdout: "device\n" },
};

function makeStick(replies: Record<string, Reply> = {}) {
  const fake = fakeAdb({ ...connected, ...replies });
  const stick = createStick(fake.adb, {
    address: ADDRESS,
    packageName: PACKAGE,
    fileExists: () => true,
  });
  return { stick, calls: fake.calls };
}

test("status reports the model and that the app is running", async () => {
  const { stick } = makeStick({
    "getprop ro.product.model": { stdout: "AFTSS\n" },
    "pm path": { stdout: `package:/data/app/${PACKAGE}/base.apk\n` },
    pidof: { stdout: "4242\n" },
  });

  assert.deepEqual(await stick.status(), {
    address: ADDRESS,
    model: "AFTSS",
    installed: true,
    running: true,
  });
});

test("status reports an app that is not installed", async () => {
  const { stick } = makeStick({
    "getprop ro.product.model": { stdout: "AFTSS\n" },
    "pm path": { code: 1 },
    pidof: { code: 1 },
  });

  const status = await stick.status();
  assert.equal(status.installed, false);
  assert.equal(status.running, false);
});

test("a stick that cannot be reached gives an actionable error", async () => {
  const { stick } = makeStick({
    "connect ": { stdout: `failed to connect to ${ADDRESS}\n` },
  });

  await assert.rejects(stick.status(), (error: unknown) => {
    assert.ok(error instanceof StickError);
    assert.match(error.message, /non raggiungibile/);
    return true;
  });
});

test("an unauthorized stick asks to confirm on the TV", async () => {
  const { stick } = makeStick({
    "get-state": { code: 1, stderr: "error: device unauthorized.\n" },
  });

  await assert.rejects(stick.status(), /Conferma .* sulla TV/);
});

test("install replaces the app and then starts it", async () => {
  const { stick, calls } = makeStick();

  await stick.install("/tmp/app.apk");

  const commands = calls.map((args) => args.join(" "));
  const install = commands.findIndex((c) => c.includes("install -r /tmp/app.apk"));
  const start = commands.findIndex((c) => c.includes(`am start -n ${PACKAGE}/`));
  assert.ok(install >= 0, "the APK is installed");
  assert.ok(start > install, "the app starts after the install");
});

test("a start that am reports as an error is a failure, despite exit code 0", async () => {
  const { stick } = makeStick({
    "am start": { stdout: "Error: Activity class does not exist.\n" },
  });

  await assert.rejects(stick.start(), /Avvio non riuscito: Error: Activity class/);
});

test("install with a missing APK fails before touching the stick", async () => {
  const fake = fakeAdb(connected);
  const stick = createStick(fake.adb, {
    address: ADDRESS,
    packageName: PACKAGE,
    fileExists: () => false,
  });

  await assert.rejects(stick.install("/tmp/missing.apk"), /APK non trovato/);
  assert.equal(fake.calls.length, 0);
});

test("a failed install surfaces the reason from adb", async () => {
  const { stick } = makeStick({
    "install -r": { code: 1, stderr: "Failure [INSTALL_FAILED_NO_MATCHING_ABIS]\n" },
  });

  await assert.rejects(stick.install("/tmp/app.apk"), /INSTALL_FAILED_NO_MATCHING_ABIS/);
});

test("rename quotes a name with spaces as one shell argument", async () => {
  const { stick, calls } = makeStick();

  await stick.rename("TV Salotto");

  const shell = calls.map((args) => args.join(" ")).find((c) => c.includes("SET_SETTING"));
  assert.ok(shell, "the setting is sent");
  assert.ok(shell.includes("--es key server_name --es value 'TV Salotto'"), shell);
});

for (const name of ["Salotto'; reboot; '", "$(reboot)", "a`b", "", "x".repeat(41)]) {
  test(`rename refuses the unsafe name ${JSON.stringify(name.slice(0, 20))}`, async () => {
    const { stick, calls } = makeStick();

    await assert.rejects(stick.rename(name), /Nome non valido/);
    assert.equal(calls.length, 0);
  });
}

test("logs follows only the app's process", async () => {
  const { stick, calls } = makeStick({ pidof: { stdout: "4242\n" } });

  await stick.logs();

  const logcat = calls.map((args) => args.join(" ")).find((c) => c.includes("logcat"));
  assert.ok(logcat?.includes("--pid=4242"), logcat);
});

test("logs refuses when the app is not running", async () => {
  const { stick } = makeStick({ pidof: { code: 1 } });

  await assert.rejects(stick.logs(), /non è in esecuzione/);
});
