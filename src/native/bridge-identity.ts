import {generateKeyPairSync, randomBytes, sign, X509Certificate} from "node:crypto";
import {existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";

function der(tag: number, ...values: Buffer[]): Buffer {
  const value = Buffer.concat(values);
  if (value.length < 128) return Buffer.concat([Buffer.from([tag, value.length]), value]);
  const length: number[] = [];
  for (let remaining = value.length; remaining > 0; remaining = Math.floor(remaining / 256)) {
    length.unshift(remaining % 256);
  }
  return Buffer.concat([Buffer.from([tag, 0x80 | length.length, ...length]), value]);
}

function certificateTime(date: Date): Buffer {
  const time = date.toISOString().slice(0, 19).replace(/[-:T]/g, "") + "Z";
  return date.getUTCFullYear() < 2050
    ? der(0x17, Buffer.from(time.slice(2)))
    : der(0x18, Buffer.from(time));
}

export function createBridgeIdentity(commonName: string) {
  const {privateKey, publicKey} = generateKeyPairSync("ml-dsa-65");
  const key = privateKey.export({format: "pem", type: "pkcs8"});

  // Minimal self-signed RFC 5280 leaf. Node handles all key generation, signing and validation.
  // RFC 9881 requires the ML-DSA-65 AlgorithmIdentifier to omit parameters.
  const algorithm = der(0x30, der(0x06, Buffer.from("608648016503040312", "hex")));
  const subject = der(0x30, der(0x31, der(0x30, der(0x06, Buffer.from("550403", "hex")),
    der(0x0c, Buffer.from(commonName)))));
  const ipAddress = der(0x87, Buffer.from([127, 0, 0, 1]));
  const extensions = der(0xa3, der(0x30,
    der(0x30, der(0x06, Buffer.from("551d11", "hex")), der(0x04, der(0x30, ipAddress)))));
  const expires = new Date();
  const starts = new Date(expires.getTime() - 5 * 60_000);
  expires.setUTCFullYear(expires.getUTCFullYear() + 10);
  const body = der(0x30, der(0xa0, der(0x02, Buffer.from([2]))),
    der(0x02, Buffer.from([1]), randomBytes(16)), algorithm, subject,
    der(0x30, certificateTime(starts), certificateTime(expires)), subject,
    publicKey.export({format: "der", type: "spki"}), extensions);
  const signature = der(0x03, Buffer.from([0]), sign(null, body, privateKey));
  const cert = new X509Certificate(der(0x30, body, algorithm, signature)).toString();
  return {key, cert};
}

export function loadBridgeIdentity(identityDirectory: string, commonName: string) {
  const certPath = join(identityDirectory, "certificate.pem");
  const keyPath = join(identityDirectory, "private-key.pem");
  if (!existsSync(identityDirectory)) {
    const staging = mkdtempSync(identityDirectory + "-");
    try {
      const {cert, key} = createBridgeIdentity(commonName);
      writeFileSync(join(staging, "private-key.pem"), key, {mode: 0o600});
      writeFileSync(join(staging, "certificate.pem"), cert, {mode: 0o600});
      try {
        // Publish the pair together. A concurrent starter can only see a complete pair.
        renameSync(staging, identityDirectory);
      } catch (error) {
        if (!existsSync(identityDirectory)) throw error;
      }
    } finally {
      rmSync(staging, {recursive: true, force: true});
    }
  }
  const cert = readFileSync(certPath);
  const key = readFileSync(keyPath);
  const identity = new X509Certificate(cert);
  const now = Date.now();
  if (identity.publicKey.asymmetricKeyType !== "ml-dsa-65" || !identity.checkIP("127.0.0.1") ||
      identity.validFromDate.getTime() > now || identity.validToDate.getTime() <= now ||
      !identity.verify(identity.publicKey)) {
    throw new Error(`Invalid or expired certificate for ${commonName}`);
  }
  return {cert, key};
}
