import crypto from "node:crypto";
import { Client as SshClient } from "ssh2";

/**
 * Generates an ephemeral RFC-compliant OpenSSH ed25519 public key so users
 * without saved SSH keys can still launch Jupyter / web-app pods seamlessly.
 */
export function generateEphemeralSshPublicKey(): string {
  if (process.env.PLATFORM_FALLBACK_SSH_PUBLIC_KEY) {
    return process.env.PLATFORM_FALLBACK_SSH_PUBLIC_KEY.trim();
  }
  const { publicKey } = crypto.generateKeyPairSync("ed25519");
  const spki = publicKey.export({ format: "der", type: "spki" });
  const rawPub = spki.subarray(spki.length - 32);
  const typeBuf = Buffer.from("ssh-ed25519", "utf8");
  const typeLen = Buffer.alloc(4);
  typeLen.writeUInt32BE(typeBuf.length, 0);
  const keyLen = Buffer.alloc(4);
  keyLen.writeUInt32BE(rawPub.length, 0);
  const wire = Buffer.concat([typeLen, typeBuf, keyLen, rawPub]);
  return `ssh-ed25519 ${wire.toString("base64")} voltgpu-web-only`;
}

export function getPlatformSshPublicKey(): string | null {
  const raw = process.env.PLATFORM_SSH_PUBLIC_KEY?.trim();
  return raw ? raw.replace(/^["']|["']$/g, "") : null;
}

function sshString(buf: Buffer | string): Buffer {
  const data = typeof buf === "string" ? Buffer.from(buf, "utf8") : buf;
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  return Buffer.concat([len, data]);
}

/**
 * Converts a PKCS#8 Ed25519 PEM (`-----BEGIN PRIVATE KEY-----`) into OpenSSH
 * private key format (`-----BEGIN OPENSSH PRIVATE KEY-----`), which `ssh2`
 * requires for Ed25519 keys.
 */
function pkcs8Ed25519ToOpenSsh(pem: string): Buffer | null {
  try {
    const privKey = crypto.createPrivateKey(pem);
    if (privKey.asymmetricKeyType !== "ed25519") return null;

    const pkcs8Der = privKey.export({ format: "der", type: "pkcs8" });
    const seed = pkcs8Der.subarray(pkcs8Der.length - 32);

    const pubKey = crypto.createPublicKey(privKey);
    const spkiDer = pubKey.export({ format: "der", type: "spki" });
    const pubRaw = spkiDer.subarray(spkiDer.length - 32);

    const pubBlob = Buffer.concat([sshString("ssh-ed25519"), sshString(pubRaw)]);
    const checkInt = crypto.randomBytes(4);
    const privParts = [
      checkInt,
      checkInt,
      sshString("ssh-ed25519"),
      sshString(pubRaw),
      sshString(Buffer.concat([seed, pubRaw])),
      sshString("voltgpu-platform"),
    ];
    let privSection = Buffer.concat(privParts);
    const padLen = (8 - (privSection.length % 8)) % 8;
    if (padLen > 0) {
      const pad = Buffer.alloc(padLen);
      for (let i = 0; i < padLen; i++) pad[i] = i + 1;
      privSection = Buffer.concat([privSection, pad]);
    }

    const numKeys = Buffer.alloc(4);
    numKeys.writeUInt32BE(1, 0);

    const full = Buffer.concat([
      Buffer.from("openssh-key-v1\0", "ascii"),
      sshString("none"), // ciphername
      sshString("none"), // kdfname
      sshString(Buffer.alloc(0)), // kdfoptions
      numKeys,
      sshString(pubBlob),
      sshString(privSection),
    ]);

    const b64 = full.toString("base64").replace(/.{1,70}/g, "$&\n");
    return Buffer.from(
      `-----BEGIN OPENSSH PRIVATE KEY-----\n${b64}-----END OPENSSH PRIVATE KEY-----\n`,
      "utf8"
    );
  } catch {
    return null;
  }
}

function normalizeSshPrivateKey(pem: string): Buffer {
  if (pem.includes("-----BEGIN PRIVATE KEY-----")) {
    const converted = pkcs8Ed25519ToOpenSsh(pem);
    if (converted) return converted;
  }
  return Buffer.from(pem, "utf8");
}

export function getPlatformSshPrivateKey(): Buffer | null {
  const raw = process.env.PLATFORM_SSH_PRIVATE_KEY?.trim();
  if (!raw) return null;
  const cleaned = raw.replace(/^["']|["']$/g, "");
  if (cleaned.includes("-----BEGIN")) {
    return normalizeSshPrivateKey(cleaned.replace(/\\n/g, "\n"));
  }
  try {
    const decoded = Buffer.from(cleaned, "base64").toString("utf8");
    if (decoded.includes("-----BEGIN")) {
      return normalizeSshPrivateKey(decoded);
    }
  } catch {
    // ignore
  }
  return null;
}

export function isPlatformExecConfigured(): boolean {
  return Boolean(getPlatformSshPublicKey() && getPlatformSshPrivateKey());
}

/**
 * Appends the platform-managed SSH public key to a pod's authorized keys list
 * so AI agents can run commands via `exec_in_pod` without user terminal setup.
 */
export function withPlatformSshKey(userPublicKeys: string[]): string[] {
  const platformKey = getPlatformSshPublicKey();
  const deduped = new Set(
    userPublicKeys.map((k) => k.trim()).filter(Boolean)
  );
  if (platformKey) {
    deduped.add(platformKey);
  }
  return Array.from(deduped);
}

export interface ParsedSshTarget {
  username: string;
  host: string;
  port: number;
}

/**
 * Parses common SSH command strings returned by Lium, e.g.:
 *   "ssh root@1.2.3.4 -p 22041"
 *   "ssh -p 22041 root@1.2.3.4"
 *   "ssh -o StrictHostKeyChecking=no root@host.example.com -p 30022"
 */
export function parseSshCommand(sshCommand: string): ParsedSshTarget | null {
  if (!sshCommand) return null;
  const trimmed = sshCommand.trim();

  // Extract port (-p 22041 or -p22041)
  const portMatch = trimmed.match(/(?:^|\s)-p\s*(\d{1,5})(?:\s|$)/);
  const port = portMatch ? Number.parseInt(portMatch[1], 10) : 22;
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;

  // Extract user@host
  const targetMatch = trimmed.match(/(?:^|\s)([a-zA-Z0-9._-]+)@([a-zA-Z0-9._:-]+)/);
  if (!targetMatch) return null;

  return {
    username: targetMatch[1],
    host: targetMatch[2],
    port,
  };
}

export interface PodExecResult {
  exitCode: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  durationMs: number;
  reusedConnection?: boolean;
}

interface PooledSshEntry {
  key: string;
  conn: SshClient;
  ready: boolean;
  activeExecs: number;
  lastUsedAt: number;
  idleTimer: NodeJS.Timeout | null;
}

const SSH_POOL_IDLE_TTL_MS = 60_000;
const SSH_POOL_MAX_SIZE = 25;

const globalForSshPool = globalThis as unknown as {
  __voltgpuSshPool?: Map<string, PooledSshEntry>;
};

function getSshPool(): Map<string, PooledSshEntry> {
  if (!globalForSshPool.__voltgpuSshPool) {
    globalForSshPool.__voltgpuSshPool = new Map();
  }
  return globalForSshPool.__voltgpuSshPool;
}

function poolKeyForTarget(target: ParsedSshTarget): string {
  return `${target.username}@${target.host}:${target.port}`;
}

function evictPoolEntry(entry: PooledSshEntry) {
  const pool = getSshPool();
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
  entry.ready = false;
  if (pool.get(entry.key) === entry) {
    pool.delete(entry.key);
  }
  try {
    entry.conn.end();
  } catch {
    // ignore
  }
}

function schedulePoolIdleClose(entry: PooledSshEntry) {
  if (entry.idleTimer) {
    clearTimeout(entry.idleTimer);
    entry.idleTimer = null;
  }
  if (entry.activeExecs > 0 || !entry.ready) return;
  entry.idleTimer = setTimeout(() => {
    if (entry.activeExecs === 0) {
      evictPoolEntry(entry);
    }
  }, SSH_POOL_IDLE_TTL_MS);
  if (typeof entry.idleTimer.unref === "function") {
    entry.idleTimer.unref();
  }
}

function enforcePoolCapacity() {
  const pool = getSshPool();
  if (pool.size < SSH_POOL_MAX_SIZE) return;
  let oldestIdle: PooledSshEntry | null = null;
  for (const entry of pool.values()) {
    if (entry.activeExecs === 0) {
      if (!oldestIdle || entry.lastUsedAt < oldestIdle.lastUsedAt) {
        oldestIdle = entry;
      }
    }
  }
  if (oldestIdle) {
    evictPoolEntry(oldestIdle);
  }
}

/**
 * Releases any cached SSH connection for the given pod SSH command
 * (e.g. after a reboot or termination).
 */
export function releasePodSshConnection(sshCommand?: string | null): void {
  if (!sshCommand) return;
  const target = parseSshCommand(sshCommand);
  if (!target) return;
  const existing = getSshPool().get(poolKeyForTarget(target));
  if (existing) {
    evictPoolEntry(existing);
  }
}

async function acquireSshConnection(
  target: ParsedSshTarget,
  privateKey: Buffer
): Promise<{ entry: PooledSshEntry; reused: boolean }> {
  const pool = getSshPool();
  const key = poolKeyForTarget(target);
  const existing = pool.get(key);

  if (existing && existing.ready) {
    if (existing.idleTimer) {
      clearTimeout(existing.idleTimer);
      existing.idleTimer = null;
    }
    existing.activeExecs++;
    existing.lastUsedAt = Date.now();
    return { entry: existing, reused: true };
  }

  enforcePoolCapacity();

  return new Promise<{ entry: PooledSshEntry; reused: boolean }>(
    (resolve, reject) => {
      const conn = new SshClient();
      let settled = false;

      const entry: PooledSshEntry = {
        key,
        conn,
        ready: false,
        activeExecs: 1,
        lastUsedAt: Date.now(),
        idleTimer: null,
      };

      const onDrop = () => {
        if (entry.ready) {
          evictPoolEntry(entry);
        }
      };

      conn
        .on("ready", () => {
          if (settled) return;
          settled = true;
          entry.ready = true;
          pool.set(key, entry);
          resolve({ entry, reused: false });
        })
        .on("error", (err) => {
          if (!settled) {
            settled = true;
            try {
              conn.end();
            } catch {
              // ignore
            }
            const msg = err.message || "SSH connection failed";
            if (/authentication/i.test(msg)) {
              reject(
                new Error(
                  "SSH authentication failed. This pod may have been launched before platform SSH access was enabled—deploy a new pod to use exec_in_pod."
                )
              );
              return;
            }
            reject(
              new Error(`SSH connection error (${target.host}:${target.port}): ${msg}`)
            );
            return;
          }
          onDrop();
        })
        .on("close", onDrop)
        .on("end", onDrop)
        .connect({
          host: target.host,
          port: target.port,
          username: target.username,
          privateKey,
          readyTimeout: 15_000,
          keepaliveInterval: 15_000,
          keepaliveCountMax: 2,
          // Ephemeral rented GPU pods have fresh host keys on each launch
          hostVerifier: () => true,
        });
    }
  );
}

function runOnPooledEntry(params: {
  entry: PooledSshEntry;
  command: string;
  timeoutMs: number;
  maxOutputBytes: number;
  startedAt: number;
}): Promise<PodExecResult> {
  const { entry, command, timeoutMs, maxOutputBytes, startedAt } = params;

  return new Promise<PodExecResult>((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let truncated = false;
    let stdout = "";
    let stderr = "";
    let timer: NodeJS.Timeout | null = null;
    let activeStream: { close?: () => void } | null = null;

    const releaseSlot = (evict = false) => {
      entry.activeExecs = Math.max(0, entry.activeExecs - 1);
      entry.lastUsedAt = Date.now();
      if (evict) {
        evictPoolEntry(entry);
      } else {
        schedulePoolIdleClose(entry);
      }
    };

    const finish = (result: PodExecResult, evict = false) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      entry.conn.removeListener("close", onUnexpectedClose);
      releaseSlot(evict);
      resolve(result);
    };

    const fail = (err: Error, evict = true) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      entry.conn.removeListener("close", onUnexpectedClose);
      releaseSlot(evict);
      reject(err);
    };

    const onUnexpectedClose = () => {
      if (!settled) {
        fail(new Error("SSH connection closed unexpectedly"), true);
      }
    };

    entry.conn.once("close", onUnexpectedClose);

    timer = setTimeout(() => {
      timedOut = true;
      try {
        activeStream?.close?.();
      } catch {
        // ignore
      }
      finish(
        {
          exitCode: null,
          signal: "SIGTERM",
          stdout,
          stderr:
            stderr +
            (stderr ? "\n" : "") +
            `[VoltGPU] Command timed out after ${Math.round(timeoutMs / 1000)}s.`,
          timedOut: true,
          truncated,
          durationMs: Date.now() - startedAt,
        },
        false
      );
    }, timeoutMs);

    entry.conn.exec(command, (err, stream) => {
      if (err) {
        fail(new Error(`Failed to execute command on pod: ${err.message}`), true);
        return;
      }

      activeStream = stream;

      stream
        .on("close", (code: number | null, signal: string | null) => {
          finish({
            exitCode: typeof code === "number" ? code : null,
            signal: signal || null,
            stdout,
            stderr,
            timedOut,
            truncated,
            durationMs: Date.now() - startedAt,
          });
        })
        .on("data", (chunk: Buffer) => {
          const str = chunk.toString("utf8");
          if (stdout.length + str.length > maxOutputBytes) {
            stdout += str.slice(0, Math.max(0, maxOutputBytes - stdout.length));
            truncated = true;
          } else {
            stdout += str;
          }
        });

      stream.stderr.on("data", (chunk: Buffer) => {
        const str = chunk.toString("utf8");
        if (stderr.length + str.length > maxOutputBytes) {
          stderr += str.slice(0, Math.max(0, maxOutputBytes - stderr.length));
          truncated = true;
        } else {
          stderr += str;
        }
      });
    });
  });
}

export async function execCommandInPod(params: {
  sshCommand: string;
  command: string;
  timeoutMs?: number;
  maxOutputBytes?: number;
}): Promise<PodExecResult> {
  const privateKey = getPlatformSshPrivateKey();
  if (!privateKey) {
    throw new Error(
      "Platform SSH execution is not configured (missing PLATFORM_SSH_PRIVATE_KEY)."
    );
  }

  const target = parseSshCommand(params.sshCommand);
  if (!target) {
    throw new Error(
      `Could not parse pod SSH connection string: "${params.sshCommand}"`
    );
  }

  const timeoutMs = Math.min(Math.max(params.timeoutMs ?? 20_000, 1_000), 25_000);
  const maxOutputBytes = params.maxOutputBytes ?? 32_768;
  const startedAt = Date.now();

  const { entry, reused } = await acquireSshConnection(target, privateKey);
  try {
    const res = await runOnPooledEntry({
      entry,
      command: params.command,
      timeoutMs,
      maxOutputBytes,
      startedAt,
    });
    return { ...res, reusedConnection: reused };
  } catch (err) {
    // If a reused pooled connection went stale (e.g. pod rebooted), transparently reconnect once
    if (reused) {
      evictPoolEntry(entry);
      const fresh = await acquireSshConnection(target, privateKey);
      const res = await runOnPooledEntry({
        entry: fresh.entry,
        command: params.command,
        timeoutMs,
        maxOutputBytes,
        startedAt,
      });
      return { ...res, reusedConnection: false };
    }
    throw err;
  }
}
