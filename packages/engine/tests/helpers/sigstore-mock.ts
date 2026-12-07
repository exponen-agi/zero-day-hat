import { createHash, generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { initializeCA, initializeCTLog, initializeTLog } from "@sigstore/mock";

/*
 * A self-consistent fake Sigstore, built with @sigstore/mock: its own certificate authority,
 * certificate transparency log and Rekor log. It produces bundles in the shape `cosign
 * sign-blob --bundle` writes, and the matching trusted root.
 *
 * What this proves: the verifier's logic (signature, certificate chain, transparency log
 * entry, identity and issuer policy) works with the @sigstore/verify library. What it does NOT
 * prove: that a release signed by the real feed workflow verifies against the real Sigstore
 * trust root. Only a run of that workflow can show that.
 */

/** The part of Rekor's log entry response that goes into a bundle. */
interface LogEntryBody {
  logIndex: number;
  logID: string;
  integratedTime: number;
  body: string;
  verification?: { signedEntryTimestamp?: string };
}

const keyPair = () => generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const spki = (key: ReturnType<typeof keyPair>["publicKey"]) => key.export({ format: "der", type: "spki" });
const b64 = (data: ArrayBufferView) => Buffer.from(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength).toString("base64");

export interface MockSigstore {
  /** Protobuf-JSON trusted root naming this fake CA, CT log and Rekor log, the shape of Sigstore's `trusted_root.json`. */
  trustedRoot: unknown;
  /** A Sigstore bundle, as a JSON string, for a keyless signature over `artifact`. */
  signBlob(artifact: Uint8Array, signer: { identity: string; issuer: string }): Promise<string>;
}

export async function mockSigstore(): Promise<MockSigstore> {
  const caKeys = keyPair();
  const ctKeys = keyPair();
  const logKeys = keyPair();
  const ctLog = await initializeCTLog(ctKeys);
  const ca = await initializeCA(caKeys, ctLog);
  const tlog = await initializeTLog("https://rekor.mock.test", logKeys);
  const start = "2020-01-01T00:00:00Z";
  const instance = (baseUrl: string, publicKey: Buffer) => ({
    baseUrl,
    hashAlgorithm: "SHA2_256",
    publicKey: { rawBytes: publicKey.toString("base64"), keyDetails: "PKIX_ECDSA_P256_SHA_256", validFor: { start } },
    logId: { keyId: createHash("sha256").update(publicKey).digest("base64") },
  });
  const trustedRoot = {
    mediaType: "application/vnd.dev.sigstore.trustedroot+json;version=0.1",
    tlogs: [instance("https://rekor.mock.test", tlog.publicKey)],
    ctlogs: [instance("https://ctfe.mock.test", ctLog.publicKey)],
    certificateAuthorities: [
      {
        subject: { organization: "sigstore.mock", commonName: "sigstore" },
        uri: "https://fulcio.mock.test",
        certChain: { certificates: [{ rawBytes: b64(ca.rootCertificate) }] },
        validFor: { start },
      },
    ],
    timestampAuthorities: [],
  };

  async function signBlob(artifact: Uint8Array, signer: { identity: string; issuer: string }) {
    const leaf = keyPair();
    const certificate = await ca.issueCertificate({
      publicKey: spki(leaf.publicKey),
      subjectAltName: signer.identity,
      // Fulcio's v2 issuer extension (1.3.6.1.4.1.57264.1.8), a UTF8String.
      extensions: [{ oid: "1.3.6.1.4.1.57264.1.8", value: signer.issuer }],
    });
    const digest = createHash("sha256").update(artifact).digest();
    const signature = cryptoSign("sha256", artifact, leaf.privateKey);
    const logged = await tlog.log({
      apiVersion: "0.0.1",
      kind: "hashedrekord",
      spec: {
        data: { hash: { algorithm: "sha256", value: digest.toString("hex") } },
        signature: { content: signature.toString("base64"), publicKey: { content: b64(certificate) } },
      },
    });
    const [entry] = Object.values(logged) as [LogEntryBody];
    return JSON.stringify({
      mediaType: "application/vnd.dev.sigstore.bundle+json;version=0.1",
      verificationMaterial: {
        x509CertificateChain: { certificates: [{ rawBytes: b64(certificate) }] },
        tlogEntries: [
          {
            logIndex: String(entry.logIndex),
            logId: { keyId: Buffer.from(entry.logID, "hex").toString("base64") },
            kindVersion: { kind: "hashedrekord", version: "0.0.1" },
            integratedTime: String(entry.integratedTime),
            inclusionPromise: { signedEntryTimestamp: entry.verification!.signedEntryTimestamp },
            canonicalizedBody: entry.body,
          },
        ],
      },
      messageSignature: { messageDigest: { algorithm: "SHA2_256", digest: digest.toString("base64") }, signature: signature.toString("base64") },
    });
  }
  return { trustedRoot, signBlob };
}
