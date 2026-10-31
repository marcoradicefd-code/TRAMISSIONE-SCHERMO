export type AdbResult = { code: number; stdout: string; stderr: string };

// `follow` streams the output to the terminal instead of buffering it.
export type Adb = (args: string[], options?: { follow?: boolean }) => Promise<AdbResult>;

export type StickConfig = {
  address: string;
  packageName: string;
  fileExists: (path: string) => boolean;
};

export type StickStatus = {
  address: string;
  model: string;
  installed: boolean;
  running: boolean;
};

export class StickError extends Error {}

// The Kotlin package stays the upstream one: only the applicationId changes.
const MAIN_ACTIVITY = "io.github.jqssun.airplay.MainActivity";
const SETTINGS_RECEIVER = "io.github.jqssun.airplay.SettingsReceiver";
const SET_SETTING = "io.github.jqssun.airplay.SET_SETTING";

// Names travel through a remote shell, so only harmless characters are allowed.
const SAFE_NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,39}$/u;

export function createStick(adb: Adb, config: StickConfig) {
  const { address, packageName, fileExists } = config;

  const onStick = (args: string[], options?: { follow?: boolean }) =>
    adb(["-s", address, ...args], options);
  const shell = (...args: string[]) => onStick(["shell", ...args]);

  async function connect() {
    const { stdout, stderr } = await adb(["connect", address]);
    if (!/(^|\s)(already )?connected to/.test(stdout)) {
      throw new StickError(
        `Stick non raggiungibile su ${address}: controlla che sia accesa, sulla stessa rete ` +
          `e con il debug ADB attivo. Se ha cambiato indirizzo, usa STICK_ADDRESS. ${stdout}${stderr}`.trim(),
      );
    }
    const state = await onStick(["get-state"]);
    if (/unauthorized/.test(state.stderr + state.stdout)) {
      throw new StickError(`Conferma "Consenti debug" sulla TV con il telecomando, poi riprova.`);
    }
    if (state.code !== 0) {
      throw new StickError(`Stick non pronta: ${state.stderr.trim() || state.stdout.trim()}`);
    }
  }

  async function pid() {
    const { code, stdout } = await shell("pidof", packageName);
    return code === 0 ? stdout.trim() : "";
  }

  async function launch() {
    const { code, stdout, stderr } = await shell("am", "start", "-n", `${packageName}/${MAIN_ACTIVITY}`);
    // am exits 0 even when the activity cannot be started.
    if (code !== 0 || /^Error/m.test(stdout)) {
      throw new StickError(`Avvio non riuscito: ${stderr.trim() || stdout.trim()}`);
    }
  }

  return {
    async status(): Promise<StickStatus> {
      await connect();
      const model = await shell("getprop", "ro.product.model");
      const path = await shell("pm", "path", packageName);
      return {
        address,
        model: model.stdout.trim(),
        installed: path.code === 0 && path.stdout.includes("package:"),
        running: (await pid()) !== "",
      };
    },

    async install(apkPath: string) {
      if (!fileExists(apkPath)) throw new StickError(`APK non trovato: ${apkPath}`);
      await connect();
      const { code, stdout, stderr } = await onStick(["install", "-r", apkPath]);
      if (code !== 0) throw new StickError(`Installazione non riuscita: ${stderr.trim() || stdout.trim()}`);
      await launch();
    },

    async start() {
      await connect();
      await launch();
    },

    async rename(name: string) {
      if (!SAFE_NAME.test(name)) {
        throw new StickError("Nome non valido: usa lettere, numeri, spazi, punti o trattini (max 40).");
      }
      await connect();
      const { code, stdout, stderr } = await shell(
        "am", "broadcast",
        "-n", `${packageName}/${SETTINGS_RECEIVER}`,
        "-a", SET_SETTING,
        "--es", "key", "server_name",
        "--es", "value", `'${name}'`,
      );
      if (code !== 0 || /result=0\b/.test(stdout)) {
        throw new StickError(`Nome non aggiornato: ${stderr.trim() || stdout.trim()}`);
      }
      // server_name is only read when the server starts.
      await shell("am", "force-stop", packageName);
      await launch();
    },

    async logs() {
      await connect();
      const running = await pid();
      if (!running) throw new StickError("L'app non è in esecuzione: avviala con `stick start`.");
      await onStick(["logcat", `--pid=${running}`], { follow: true });
    },
  };
}
