import {execFileSync} from "node:child_process";
import {X509Certificate} from "node:crypto";
import {existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {protectBridgeDirectory, runBridgePowerShell} from "../native/bridge-directory.js";
import {loadBridgeIdentity} from "../native/bridge-identity.js";
import {privateDirectory} from "../platform-paths.js";

export function loadIcueTls() {
  const directory = privateDirectory();
  // Reuse the previously shared RSA identity for installed iCUE clients.
  const pfx = join(directory, "chrome-server.pfx");
  const cert = join(directory, "chrome-server.pem");
  protectBridgeDirectory(directory, [pfx, cert, join(directory, "icue-token.txt")]);

  if (!existsSync(pfx) && !existsSync(cert)) {
    if (process.platform === "win32") {
      runBridgePowerShell(`$ErrorActionPreference='Stop'
        if(-not [IO.File]::Exists($env:SDMC_TLS_PFX) -and -not [IO.File]::Exists($env:SDMC_TLS_CERT)) {
          $rsa=[Security.Cryptography.RSA]::Create(2048)
          try {
            $request=[Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Stream Deck Media Controls',$rsa,[Security.Cryptography.HashAlgorithmName]::SHA256,[Security.Cryptography.RSASignaturePadding]::Pkcs1)
            $san=New-Object Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder
            $san.AddIpAddress([Net.IPAddress]::Parse('127.0.0.1'))
            $request.CertificateExtensions.Add($san.Build())
            $certificate=$request.CreateSelfSigned([DateTimeOffset]::UtcNow.AddMinutes(-5),[DateTimeOffset]::UtcNow.AddYears(10))
            try {
              [IO.File]::WriteAllBytes($env:SDMC_TLS_PFX,$certificate.Export([Security.Cryptography.X509Certificates.X509ContentType]::Pfx))
              $base64=[Convert]::ToBase64String($certificate.Export([Security.Cryptography.X509Certificates.X509ContentType]::Cert),[Base64FormattingOptions]::InsertLineBreaks)
              $newline=[Environment]::NewLine
              [IO.File]::WriteAllText($env:SDMC_TLS_CERT,"-----BEGIN CERTIFICATE-----"+$newline+$base64+$newline+"-----END CERTIFICATE-----"+$newline,[Text.Encoding]::ASCII)
            } finally {$certificate.Dispose()}
          } finally {$rsa.Dispose()}
        }`, {SDMC_TLS_PFX: pfx, SDMC_TLS_CERT: cert});
    } else if (process.platform === "darwin") {
      const staging = mkdtempSync(join(directory, "tls-"));
      try {
        const key = join(staging, "key.pem");
        const pem = join(staging, "cert.pem");
        const config = join(staging, "openssl.cnf");
        const bundle = join(staging, "identity.pfx");
        writeFileSync(config, "[req]\ndistinguished_name=dn\nx509_extensions=ext\nprompt=no\n[dn]\nCN=Stream Deck Media Controls\n[ext]\nsubjectAltName=IP:127.0.0.1\n", {mode: 0o600});
        execFileSync("/usr/bin/openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "3650", "-keyout", key, "-out", pem, "-config", config], {timeout: 10000, stdio: "pipe"});
        execFileSync("/usr/bin/openssl", ["pkcs12", "-export", "-keypbe", "AES-256-CBC", "-certpbe", "AES-256-CBC", "-macalg", "sha256", "-inkey", key, "-in", pem, "-out", bundle, "-passout", "pass:"], {timeout: 10000, stdio: "pipe"});
        writeFileSync(pfx, readFileSync(bundle), {flag: "wx", mode: 0o600});
        writeFileSync(cert, readFileSync(pem), {flag: "wx", mode: 0o600});
      } finally {
        rmSync(staging, {recursive: true, force: true});
      }
    }
  }
  const identity = new X509Certificate(readFileSync(cert));
  const now = Date.now();
  if (!identity.checkIP("127.0.0.1") || identity.validFromDate.getTime() > now || identity.validToDate.getTime() <= now) {
    throw new Error("Invalid or expired iCUE bridge certificate");
  }
  // OpenSSL selects the ML-DSA or RSA identity from the client's signature algorithms.
  const postQuantum = loadBridgeIdentity(join(directory, "icue-pqc"), "Stream Deck Media Controls iCUE Bridge");
  return {pfx: readFileSync(pfx), passphrase: "", ...postQuantum};
}
