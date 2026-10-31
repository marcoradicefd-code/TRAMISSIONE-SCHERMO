import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createStick, StickError, type Adb } from "./stick.ts";

const DEFAULT_APK = resolve(import.meta.dirname, "../../app/build/outputs/apk/debug/app-debug.apk");

const USAGE = `Uso: stick <comando>

  status          stato della stick e dell'app
  install [apk]   installa o aggiorna l'app e la avvia
  start           avvia l'app
  rename <nome>   cambia il nome che appare in "Duplica schermo"
  logs            mostra i log dell'app

Indirizzo: variabile STICK_ADDRESS (predefinito 192.168.0.2:5555)`;

const adb: Adb = (args, options) =>
  new Promise((done, fail) => {
    if (options?.follow) {
      spawn("adb", args, { stdio: "inherit" })
        .on("error", fail)
        .on("close", (code) => done({ code: code ?? 1, stdout: "", stderr: "" }));
      return;
    }
    execFile("adb", args, (error, stdout, stderr) => {
      if (error && typeof error.code !== "number") return fail(error);
      done({ code: typeof error?.code === "number" ? error.code : 0, stdout, stderr });
    });
  });

const stick = createStick(adb, {
  address: process.env.STICK_ADDRESS ?? "192.168.0.2:5555",
  packageName: "com.schermotv.app",
  fileExists: existsSync,
});

const [command, argument] = process.argv.slice(2);

try {
  switch (command) {
    case "status": {
      const { address, model, installed, running } = await stick.status();
      console.log(`Stick:      ${model} (${address})`);
      console.log(`Installata: ${installed ? "sì" : "no"}`);
      console.log(`In uso:     ${running ? "sì" : "no"}`);
      break;
    }
    case "install":
      await stick.install(argument ?? DEFAULT_APK);
      console.log("Installata e avviata.");
      break;
    case "start":
      await stick.start();
      console.log("Avviata.");
      break;
    case "rename":
      await stick.rename(argument ?? "");
      console.log(`Ora si chiama "${argument}".`);
      break;
    case "logs":
      await stick.logs();
      break;
    default:
      console.log(USAGE);
      process.exitCode = command ? 1 : 0;
  }
} catch (error) {
  if (!(error instanceof StickError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
