import {randomBytes} from "node:crypto";
import {linkSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import type {ServerOptions} from "node:https";
import {join} from "node:path";
import {protectBridgeDirectory} from "../native/bridge-directory.js";
import {loadBridgeIdentity} from "../native/bridge-identity.js";
import {privateDirectory} from "../platform-paths.js";

// Keep the client profile in scripts/chrome-native-host.mjs in sync.
export const chromeTlsPolicy = {
  minVersion: "TLSv1.3",
  ecdhCurve: "X25519MLKEM768",
  sigalgs: "mldsa65",
} satisfies ServerOptions;

export function loadChromeCredentials(): {token: string; tls: ServerOptions} {
  const directory = privateDirectory();
  const tokenFile = join(directory, "chrome-token.txt");
  protectBridgeDirectory(directory, [tokenFile]);

  const tls = loadBridgeIdentity(join(directory, "chrome-pqc"), "Stream Deck Media Controls Chrome Bridge");

  const readToken = () => {
    const token = readFileSync(tokenFile, "utf8").trim();
    if (!/^[0-9a-f]{64}$/.test(token)) throw new Error("Invalid Chrome bridge token");
    return token;
  };
  let token: string;
  try {
    token = readToken();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    token = randomBytes(32).toString("hex");
    const staging = mkdtempSync(join(directory, "chrome-token-"));
    try {
      const stagedToken = join(staging, "token.txt");
      writeFileSync(stagedToken, token + "\n", {mode: 0o600});
      try {
        linkSync(stagedToken, tokenFile);
      } catch (publishError) {
        if ((publishError as NodeJS.ErrnoException).code !== "EEXIST") throw publishError;
        token = readToken();
      }
    } finally {
      rmSync(staging, {recursive: true, force: true});
    }
  }
  return {token, tls};
}
