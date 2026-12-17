#!/usr/bin/env node
// Sign a static Workshop catalog for Furis.
//
// Usage:
//   node scripts/sign-workshop-catalog.mjs keygen
//   node scripts/sign-workshop-catalog.mjs sign <catalog.json> <private-key.pem>
//
// The signature is Ed25519 over the exact bytes of catalog.json and is
// written next to it as catalog.json.sig (128 lowercase hex characters).
// Build or run Furis with FURIS_WORKSHOP_PUBLIC_KEY set to the public key hex
// printed by `keygen`, and host both catalog.json and catalog.json.sig.

import { createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const [command, ...args] = process.argv.slice(2);

function keygen() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ type: "spki", format: "der" });
  const rawHex = Buffer.from(spki).subarray(-32).toString("hex");
  console.log("Private key (PKCS#8 PEM, keep secret):");
  console.log(privateKey.export({ type: "pkcs8", format: "pem" }));
  console.log("Public key (set as FURIS_WORKSHOP_PUBLIC_KEY):");
  console.log(rawHex);
}

function signCatalog(catalogPath, keyPath) {
  const data = readFileSync(catalogPath);
  const key = createPrivateKey(readFileSync(keyPath, "utf8"));
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error("private key must be Ed25519");
  }
  const signature = sign(null, data, key).toString("hex");
  const output = `${catalogPath}.sig`;
  writeFileSync(output, `${signature}\n`);
  console.log(`Wrote ${output}`);
}

if (command === "keygen") {
  keygen();
} else if (command === "sign" && args.length === 2) {
  signCatalog(args[0], args[1]);
} else {
  console.error(
    "Usage: node scripts/sign-workshop-catalog.mjs keygen | sign <catalog.json> <private-key.pem>",
  );
  process.exit(1);
}
