const fs = require("fs");
const crypto = require("crypto");
const { Transform, Writable } = require("stream");
const { pipeline } = require("stream/promises");
const { assertId } = require("./store");
const MAGIC = Buffer.from("VEASNA01");
const mac = (key, value) =>
  crypto.createHmac("sha256", key).update(value).digest("hex");
function equal(a, b) {
  return (
    typeof a === "string" &&
    typeof b === "string" &&
    a.length === b.length &&
    crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
  );
}
function keys(c, keyId = c.keyId) {
  const raw = c.keys?.[keyId];
  if (!/^[a-f0-9]{64}$/.test(raw || ""))
    throw new Error(
      "Missing recovery key. Import the independent private recovery bundle offline.",
    );
  const material = Buffer.from(raw, "hex");
  return {
    encryption: Buffer.from(
      crypto.hkdfSync(
        "sha256",
        material,
        Buffer.alloc(0),
        "veasna/artifact/v1",
        32,
      ),
    ),
    signing: Buffer.from(
      crypto.hkdfSync(
        "sha256",
        material,
        Buffer.alloc(0),
        "veasna/manifest/v1",
        32,
      ),
    ),
  };
}
function limit(max) {
  let size = 0;
  return new Transform({
    transform(chunk, _encoding, callback) {
      size += chunk.length;
      callback(
        size > max
          ? new Error(
              "Recovery storage cap reached during transfer/snapshot; no complete backup published.",
            )
          : null,
        chunk,
      );
    },
  });
}
async function hashes(file) {
  const sha = crypto.createHash("sha256"),
    md5 = crypto.createHash("md5");
  let size = 0;
  for await (const chunk of fs.createReadStream(file)) {
    sha.update(chunk);
    md5.update(chunk);
    size += chunk.length;
  }
  return { sha256: sha.digest("hex"), md5: md5.digest("base64"), size };
}
function seal(m, c) {
  const { signature, ...body } = m;
  return {
    ...body,
    signature: mac(keys(c, m.keyId).signing, JSON.stringify(body)),
  };
}
function verifyManifest(m, c) {
  const { signature, ...body } = m;
  assertId(m.id);
  assertId(m.source);
  assertId(m.generation);
  if (
    m.format !== 1 ||
    !Number.isSafeInteger(m.sequence) ||
    m.sequence < 1 ||
    !Number.isSafeInteger(m.size) ||
    m.size < 32 ||
    !Number.isFinite(Date.parse(m.snapshotAt))
  )
    throw new Error("Unsupported or invalid backup manifest.");
  if (!equal(signature, mac(keys(c, m.keyId).signing, JSON.stringify(body))))
    throw new Error("Backup manifest authentication failed.");
  return m;
}
async function encrypt(input, file, metadata, c, max) {
  const header = Buffer.from(
    JSON.stringify({
      ...metadata,
      keyId: c.keyId,
      iv: crypto.randomBytes(12).toString("hex"),
    }),
  );
  const length = Buffer.alloc(4);
  length.writeUInt32BE(header.length);
  const h = JSON.parse(header);
  const cipher = crypto.createCipheriv(
    "aes-256-gcm",
    keys(c).encryption,
    Buffer.from(h.iv, "hex"),
  );
  cipher.setAAD(header);
  const handle = await fs.promises.open(file, "wx", 0o600);
  try {
    await handle.writeFile(Buffer.concat([MAGIC, length, header]));
  } finally {
    await handle.close();
  }
  await pipeline(
    input,
    cipher,
    limit(max - header.length - 28),
    fs.createWriteStream(file, { flags: "a", mode: 0o600 }),
  );
  await fs.promises.appendFile(file, cipher.getAuthTag());
  return hashes(file);
}
// Authenticates to EOF before the caller can use the private plaintext file.
async function decrypt(file, output, m, c) {
  verifyManifest(m, c);
  const digest = await hashes(file);
  if (digest.size !== m.size || !equal(digest.sha256, m.sha256))
    throw new Error("Backup size/hash verification failed.");
  const handle = await fs.promises.open(file, "r");
  let decipher, start;
  try {
    const prefix = Buffer.alloc(12);
    await handle.read(prefix, 0, 12, 0);
    const length = prefix.readUInt32BE(8);
    if (
      !prefix.subarray(0, 8).equals(MAGIC) ||
      length > 1024 * 1024 ||
      length < 2 ||
      digest.size < length + 28
    )
      throw new Error("Invalid encrypted artifact header.");
    const header = Buffer.alloc(length);
    await handle.read(header, 0, length, 12);
    const h = JSON.parse(header);
    for (const k of Object.keys(m.metadata))
      if (JSON.stringify(h[k]) !== JSON.stringify(m.metadata[k]))
        throw new Error("Artifact and manifest metadata differ.");
    if (h.keyId !== m.keyId) throw new Error("Artifact key identity differs.");
    const tag = Buffer.alloc(16);
    await handle.read(tag, 0, 16, digest.size - 16);
    decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      keys(c, h.keyId).encryption,
      Buffer.from(h.iv, "hex"),
    );
    decipher.setAAD(header);
    decipher.setAuthTag(tag);
    start = 12 + length;
  } finally {
    await handle.close();
  }
  try {
    await pipeline(
      fs.createReadStream(file, { start, end: digest.size - 17 }),
      decipher,
      output
        ? fs.createWriteStream(output, { flags: "wx", mode: 0o600 })
        : new Writable({
            write(_chunk, _enc, done) {
              done();
            },
          }),
    );
  } catch {
    if (output) await fs.promises.rm(output, { force: true });
    throw new Error(
      "Artifact authentication/decryption failed; no restore attempted.",
    );
  }
  return m.metadata;
}
module.exports = {
  mac,
  equal,
  keys,
  limit,
  hashes,
  seal,
  verifyManifest,
  encrypt,
  decrypt,
};
