# VoltGPU — End-to-End Real Hardware Test Plan

A step-by-step verification runbook for testing **VoltGPU** end-to-end against live **Lium.io GPU hardware**, **SSH/JupyterLab**, **Kelviq payments/webhooks**, **Appwrite DB & Functions**, and **Remote MCP (OAuth 2.1 + API Key)**.

The phases are ordered to **minimize GPU spend** by reusing a single low-cost Secure-tier GPU pod across Phases 2–4 before testing multi-pod storage/backup persistence, billing cutoffs, and MCP automation.

---

## 0. Prerequisites & Environment Verification

Before renting any real GPU, confirm the following are in place:

- [ ] **App URL reachable publicly** (required for Kelviq webhooks & Appwrite Functions): `NEXT_PUBLIC_APP_URL` points to your deployed URL or active HTTPS tunnel (e.g. Cloudflare Tunnel / ngrok).
- [ ] **Lium master account funded:** `LIUM_API_KEY` (scoped: `read`, `rent`, `manage`) is set and the master Lium account has sufficient balance (recommend ≥ \$20 for a full test pass).
- [ ] **Appwrite initialized:** `npm run setup:appwrite` has been run; all collections exist (`user_profiles`, `ssh_keys`, `pods`, `credit_ledger`, `pricing_rules`, `curated_templates`, `volumes`, `backups`, `reconciliation_runs`, `notifications`, `api_keys`).
- [ ] **Cron functions deployed or callable locally:** `INTERNAL_CRON_SECRET` is set and both `/api/internal/meter` and `/api/internal/reconcile` are reachable.
- [ ] **Platform SSH keypair configured:** Both `PLATFORM_SSH_PUBLIC_KEY` and `PLATFORM_SSH_PRIVATE_KEY` (base64-encoded PKCS8 PEM Ed25519) are set in `.env.local` / production env.
- [ ] **Kelviq configured:** `KELVIQ_ENV` (`sandbox` for testing), `KELVIQ_SERVER_API_KEY`, `KELVIQ_WEBHOOK_SECRET`, and `KELVIQ_PLAN_CREDITS` (`prepaid-credits`) are set; webhook endpoint `<APP_URL>/api/webhooks/kelviq` is registered in Kelviq dashboard for `checkout.completed`, `refund.created`, and `refund.updated`.
- [ ] **Test accounts ready:**
  - **User A (standard user):** Fresh account with `\$0.00` balance.
  - **Admin user:** Email listed in `ADMIN_EMAILS`, verified able to open `/admin`.
- [ ] **Local SSH key ready:** Have a real local Ed25519 keypair (`~/.ssh/id_ed25519` + `.pub`) to test direct terminal SSH.

---

## Phase 1 — Auth, Compliance, SSH Keys & Kelviq Payments

### 1.1 Auth & Profile Bootstrap
- [ ] Sign up / sign in as **User A** (email/password or OAuth).
- [ ] Confirm `user_profiles` document is auto-created with `balance_micro_usd: 0`, `role: "user"`, `max_concurrent_pods: 2`.
- [ ] Add your local SSH public key on `/ssh-keys` and verify SHA256 fingerprint renders.

### 1.2 Kelviq Checkout & Webhook Settlement
- [ ] Go to `/billing` and purchase a prepaid credit top-up (e.g., \$10) in Kelviq sandbox mode *(manual browser checkout)*.
- [x] **Verify webhook delivery:**
  - `POST /api/webhooks/kelviq` returns `200 { received: true, duplicate: false }`.
  - `webhook-signature` (`v1,<hex>`) HMAC-SHA256 verification succeeds (and invalid signature returns `401`).
  - `data.object.metadata` contains `user_id` and `amount_usd` as strings.
- [x] **Verify idempotency:** Replay the exact same webhook delivery → returned `200 { received: true, duplicate: true }` with **no** second balance increase.
- [ ] **Verify UI redirect:** Confirm landing back on `/billing?status=success&pack=pack_10` displays updated balance and a `topup` row in Credit Ledger *(manual browser check)*.

### 1.3 Pre-Launch Guardrails (Negative Tests)
- [x] **Insufficient buffer (402):** Tested at `\$0.00` balance → `quote_rent` returned `canAfford: false, readyToDeploy: false` and `deploy_pod` rejected before hitting Lium (`Requires at least $0.07 (30-min buffer)`).
- [x] **AUP workload block (403):** Attempted custom Docker launch with `xmrig --donate-level 1` → rejected before hitting Lium (`Cryptocurrency mining workloads are prohibited under our Acceptable Use Policy.`).

---

## Phase 2 — Curated Pod Launch, Status Sync, SSH & `exec_in_pod`

Pick the **cheapest available Secure-tier 1x GPU** on `/marketplace` (e.g. RTX 4090 / A40 / L40S).

### 2.1 Curated PyTorch Launch (`Pod A`)
- [x] Launch `PyTorch 2.12 + CUDA 13.0 (DinD)` with JupyterLab enabled (`e2e-pod-a`, 1x RTX 5060 at `\$0.14/hr`; fixed `rentPod()` `pod_id` normalization in `src/lib/lium/client.ts`).
- [x] **Observe status transitions:**
  - Confirmed clean `starting` (`PENDING`) → `running` (`RUNNING`) transition (~15s), never flipping prematurely to `stopped`.
- [x] Confirmed `ssh_command` and `jupyter_url` populate once running.

### 2.2 Direct SSH & JupyterLab
- [x] Verified `2` keys in `~/.ssh/authorized_keys` (saved user key + `PLATFORM_SSH_PUBLIC_KEY`) and `nvidia-smi` (`NVIDIA GeForce RTX 5060, 8151 MiB`).
- [x] Verified `jupyter_url` responds HTTP `200`.

### 2.3 Zero-Terminal `exec_in_pod` (`POST /api/pods/[id]/exec`)
Run these calls against `Pod A` (fixed PKCS#8 Ed25519 → OpenSSH conversion in `src/lib/pod-exec.ts`):
- [x] **Basic GPU check:** `nvidia-smi --query-gpu=name,memory.total --format=csv` → `exitCode: 0`, clean `stdout`.
- [x] **Non-zero exit code:** `ls /nonexistent_path` → `exitCode: 2`, populated `stderr`.
- [x] **Output truncation (>32 KB):** `python3 -c "print('A' * 50000)"` → `truncated: true`, `stdout.length <= 32768`.
- [x] **Timeout handling:** `sleep 10` with `timeoutSec: 3` → `timedOut: true`, returned cleanly in `3005 ms`.
- [x] **Background daemon return:** `nohup python3 -m http.server 8899 > /tmp/http.log 2>&1 < /dev/null &` → `exitCode: 0`, returned immediately without hanging.
- [x] Confirmed `exec_in_pod` works cleanly on booted pod.

---

## Phase 3 — Hardware Recovery & Live Telemetry (Reuse `Pod A`)

### 3.1 GPU Utilization Telemetry
- [x] Triggered CUDA load via `exec_in_pod`.
- [x] Called `get_pod_utilization` during load → recorded live `cpu`, `memory`, `storage`, `volume` (`/lium-cipher`), and `gpu` (`utilization: 100%`).

### 3.2 Pod Reboot
- [x] Wrote marker file `/root/reboot-marker.txt` (`reboot-test`).
- [x] Triggered `reboot_pod` (fixed empty JSON body `{}` in `rebootLiumPod()`).
- [x] Verified post-reboot:
  - `ssh_command` stayed identical (`ssh root@69.207.139.44 -p 20110`).
  - `exec_in_pod` (`cat /root/reboot-marker.txt`) returned `reboot-test`.
  - `jupyter_url` rotated its token, synced cleanly via `get_pod`, and returned HTTP `200`.

### 3.3 GPU Reset
- [x] Triggered `reset_pod_gpu`.
- [x] Polled reset status → transitioned `running` → `done` (`ok: true`, `container_restarted: true`, `gpus[0].result: "reset"`) in ~35s.
- [x] Ran `nvidia-smi` via `exec_in_pod` → GPU healthy (`2 MiB`, `26°C`).

---

## Phase 4 — 1-Minute Metering & Final Settlement (Reuse `Pod A`)

### 4.1 Minute-by-Minute Metering
- [x] Ran `/api/internal/meter` across multiple minutes → `checkedPods: 1, billedPods: 1`, `totalBilledUsd` matched exact elapsed time.
- [x] **Idempotency check:** Called `/api/internal/meter` twice within the same UTC minute (`02:05:11` & `02:05:19`) → second call returned `billedPods: 0`.

### 4.2 Clean Termination & Final Settlement
- [x] Terminated `Pod A` via `stop_pod`.
- [x] Verified:
  - Pod disappeared from Lium (`0` active pods).
  - Appwrite pod doc has `status: "stopped"`, `stop_reason: "user_terminated"`, `stopped_at` set.
  - Final settlement `\$0.0011` (`totalBilledUsd: \$0.0187`).
  - Next `/api/internal/meter` returned `checkedPods: 0, billedPods: 0`.

---

## Phase 5 — Persistent Volumes & Pod Backups / Restore

### 5.1 Persistent Volume Lifecycle
- [x] Created volume `e2e-vol-1` (`6b0f3d6d0023ecc26094`).
- [x] Launched **`Pod B`** (`e2e-pod-b`, 1x RTX 3060 Ti) with `volume_id: e2e-vol-1`.
- [x] Inspected mount points → persistent volume mounts at **`/mnt`** (`s3fs`), encrypted local disk at `/root` (`gocryptfs`).
- [x] Wrote 10 MB `/mnt/persist.bin` (SHA256 `38c4a80ec36b5ca6b81281e92b3a89a93c80f1308b22c9ccdc3c6bfab7e85557`).
- [x] Verified `list_volumes` shows `attachedPodName: "e2e-pod-b"` while running and `null` after termination.

### 5.2 Manual & Scheduled Backups on `Pod B`
- [x] Created `/root/checkpoints/model.txt` (`checkpoint-v1`).
- [x] Triggered manual backup `e2e-snap-1` (`6b0f3df000198f1cb0de`).
- [x] Verified `list_backups` reaches `status: "completed"` with **1** row (zero duplicates; fixed `triggerPodBackup()` ID resolution, `pending-*` reconciliation, and `total_bytes`/`processed_bytes` parsing).

### 5.3 Live Restore into Running Pod (`Pod B`)
- [x] Deleted `/root/checkpoints/model.txt` inside `Pod B`.
- [x] Triggered live restore to `/root/restored` (fixed default restore path from `/root` → `/root/restored` across API, MCP, and UI).
- [x] Verified restore completed (`ONLINE`, `COMPLETED`, 22s) and `/root/restored/checkpoints/model.txt` returned `checkpoint-v1`.

### 5.4 Cross-Pod Volume Persistence + Restore-on-Launch (`Pod C`)
- [x] Terminated `Pod B` (`\$0.0069`) and confirmed `e2e-vol-1` detached (`attachedPodName: null`).
- [x] Launched **`Pod C`** (`e2e-pod-c`, 1x RTX 5060 on a different physical host) attaching **both** `volume_id: e2e-vol-1` and `backup_id: e2e-snap-1`.
- [x] Verified via `exec_in_pod`:
  - `sha256sum /mnt/persist.bin` matched bit-for-bit (`38c4a80ec36b5ca6b81281e92b3a89a93c80f1308b22c9ccdc3c6bfab7e85557`).
  - `/root/restored/checkpoints/model.txt` existed with `"checkpoint-v1"`.
- [x] Terminated `Pod C` (`\$0.003`).
- [x] Deleted `e2e-vol-1` and `e2e-snap-1` on Lium & marked `deleted` in Appwrite (`0` pods, `0` volumes left).

---

## Phase 6 — 1-Click AI Apps & Custom Docker Templates

Test at least one `custom:*` curated template to validate temporary template creation and exposed web ports:

- [x] Launched **`Pod D`** (`e2e-pod-d`, 1x RTX 3060 Ti) using **Ollama** (`ollama`, port `11434`).
- [x] Verified:
  - `createTemporaryTemplate()` succeeded on Lium (`internal_ports: [22, 11434]`).
  - Container started without crash-looping (`ps aux`: PID 1 `/bin/ollama serve`).
  - `ports` mapped `{"22": 41009, "11434": 41000}` and HTTP `GET /` (`200 Ollama is running`) + `GET /api/tags` (`200 {"models":[]}`) succeeded publicly.
- [x] Terminated `Pod D` (`\$0.0041`).

---

## Phase 7 — Low-Balance Warning, `$0.00` Auto-Stop & Fault Detection

### 7.1 Low-Balance Warning & Auto-Termination
- [x] Launched **`Pod E`** (`e2e-pod-e`, 1x RTX 3060 Ti at `\$0.07/hr`).
- [x] Set balance to ~10 min runway (`11667` micro-USD) and ran `/api/internal/meter`:
  - Confirmed `lowBalanceWarnings: 1` and yellow `Low Balance Warning` notification created.
  - Re-ran `/api/internal/meter` → confirmed `lowBalanceWarnings: 0` (30-min throttle).
- [x] Set balance to `\$0.00` and ran `/api/internal/meter`:
  - Confirmed `terminatedForCredits: 1`.
  - Confirmed `Pod E` deleted on Lium (`0` active pods).
  - Confirmed Appwrite pod doc has `status: "stopped"`, `stop_reason: "out_of_credits"`.
  - Confirmed red `Pods Stopped — Out of Credits` (`critical`) notification created; balance restored afterward.

### 7.2 External Termination / Provider Fault Detection
- [x] Launched **`Pod F`** (`e2e-pod-f`), then deleted it **directly via Lium API** (bypassing VoltGPU).
- [x] Ran `/api/internal/meter` → confirmed VoltGPU detected missing pod, updated Appwrite to `status: "stopped"`, `stop_reason: "unknown"`, and stopped billing (`billedPods: 0`).

---

## Phase 8 — Hourly Reconciliation & Volume Cost Billing

- [x] Triggered `POST /api/internal/reconcile` (`runId: 6b0f3c6a003179762278`).
- [x] Verified response and Appwrite `reconciliation_runs` doc:
  - `masterBalanceUsd` (`9.981810`) matched Lium `GET /users/me` identically.
  - `liumUsdBilled` (`0.018190`) non-zero and `details_json` attributed rentals to `X-Customer-Ref` bucket `6b049a07001cf23ee19c`.
  - `platformUsdBilled` (`0.018392`) matched today's `pod_usage` rows; `grossMarginUsd` positive (`+0.0002`).
  - `reconciliation_runs` document created in Appwrite.
- [ ] *(Next day, if a volume held data yesterday)* Re-run `/api/internal/reconcile` and confirm `volumesBilledCount >= 1` and a `vol_<id>_<YYYY-MM-DD>` debit appears once in `credit_ledger`.

---

## Phase 9 — Remote MCP Server & OAuth 2.1 End-to-End

### 9.1 Authentication Modes
- [x] **Personal API Key:** Created `vgpu_live_...` key, called `/api/mcp` `get_balance` (`200`), revoked key, confirmed next call returned `401`, and cleaned up temp key.
- [x] **OAuth 2.1 + PKCE:** Verified `401 + WWW-Authenticate` → `/.well-known/oauth-protected-resource` → `/.well-known/oauth-authorization-server` (`S256`) → `/api/oauth/register` (DCR issued `mcpc_...`) + live authenticated MCP tool calls.

### 9.2 Full Zero-Terminal Agent Loop on Real Hardware
- [x] `get_balance`
- [x] `list_gpus`
- [x] `get_gpu_prices` / `quote_rent` (`readyToDeploy: true`)
- [x] `list_templates`
- [x] `deploy_pod` (`template_slug: "pytorch-cuda13"`)
- [x] Poll `get_pod` until `status === "running"`
- [x] `exec_in_pod` (`nvidia-smi`)
- [x] `get_pod_utilization`
- [x] `prepare_stop` (dry-run settlement estimate)
- [x] `stop_pod` (terminated + final settlement)

---

## Phase 10 — Standalone End-User UI & White-Label UX Verification

Because VoltGPU is a standalone SaaS built on top of Lium, verify the complete **end-user experience** assuming the user has zero knowledge of Lium:

### 10.1 White-Label & Error Sanitization
- [x] Audited all user-facing pages (`/marketplace`, `/console`, `/pods`, `/usage`, `/volumes`, `/backups`, `/billing`, `/ssh-keys`) and user components — **0** upstream "Lium" leaks (fixed `tpl_pytorch_cu130` description in Appwrite `curated_templates`).
- [x] Triggered upstream `402` error → confirmed clean sanitized message (`GPU provisioning is temporarily unavailable. Please try again shortly or contact support.`) with zero upstream branding or master-balance leaks.

### 10.2 Post-Launch & Connection Usability
- [ ] **Boot experience on `/pods`:** After launching a pod, verify the provisioning banner appears and `/pods` auto-polls every 6s until `status` transitions `starting` → `running` without skeleton flicker.
- [ ] **Web-only deploy (0 SSH keys):** On an account with 0 saved SSH keys, verify the Deploy Drawer shows the web-only info callout and allows launching JupyterLab / 1-Click AI Apps without blocking.
- [ ] **All connection endpoints visible:** Confirm the user can easily copy/open:
  - SSH command (once ready)
  - JupyterLab URL (when enabled)
  - Mapped HTTP service ports (`Exposed Ports` pills parsed from `ports_json`) for 1-Click AI Apps (`ComfyUI:8188`, `vLLM:8000`, `Ollama:11434`) and custom Docker ports.
- [ ] **Volume & Backup clarity:** Confirm the user knows where attached persistent volumes are mounted inside the container, and `/backups` auto-polls every 8s while any backup is `in_progress`/`pending`.
- [ ] **Post-checkout clarity:** After returning to `/billing?status=success&pack=...`, confirm the toast appears and the balance auto-updates within a few seconds without manual refresh.
- [ ] **Notifications & Runway:** Confirm the Notification Bar displays low-balance warnings and out-of-credits alerts cleanly, links to `/billing`, and dismisses properly.

---

## UX / UI Flow Issue Triage & Reference

Use this checklist whenever a UI or user-flow problem appears during hardware testing so it gets logged and fixed cleanly alongside backend/API issues:

| Symptom / UX Issue | Where to Inspect | What to Capture for a Fix |
|---|---|---|
| Pod stuck in `starting` or flips to `stopped` early | `src/app/api/pods/route.ts` (`mapLiumStatus`), `src/app/pods/page.tsx` | Raw `live.status` string from Lium `GET /pods` response |
| Exposed app port (ComfyUI/vLLM/Ollama) missing or unclickable | `src/app/pods/page.tsx` (`parseMappedPorts`), `src/components/deploy-drawer.tsx` | Raw `ports_json` value saved in Appwrite `pods` collection |
| `exec_in_pod` fails with SSH auth or connection refused | `src/lib/pod-exec.ts`, `src/app/api/pods/[id]/exec/route.ts` | Exact `ssh_connect_cmd` vs `starting_ssh_connect_cmd` string |
| Confusing or upstream-leaking error toast | `src/lib/api-error.ts` (`sanitizeUpstreamMessage`) | Screenshot of toast + server console `[upstream:error]` log |
| Balance / ledger doesn't update after Kelviq checkout | `src/app/billing/page.tsx`, `src/app/api/billing/verify/route.ts`, `src/app/api/webhooks/kelviq/route.ts` | Webhook HTTP status, `webhook-signature` result, and `GET /checkout/sessions/{id}/` status |
| Backup stuck in `in_progress` or duplicated | `src/app/api/pods/[id]/backup/route.ts`, `src/app/api/backups/route.ts` | Raw JSON response from `POST /pods/{id}/backup` and `GET /backup-logs/` |
| Volume mount path unclear or size stays `0.00 GB` | `src/app/volumes/page.tsx`, `src/app/api/volumes/route.ts` | Output of `df -h` inside pod + raw `GET /volumes` response |
| Slow/janky loading, layout overflow, or stale KPI cards | `src/app/console/page.tsx`, `src/app/marketplace/page.tsx`, `src/components/deploy-drawer.tsx` | Viewport width, page URL, and exact reproduction step |

---

## Known Code-Level Watchpoints Summary

Track these specific items during your hardware pass:

| Area | File | Status / What to Verify on Real Hardware |
|---|---|---|
| White-label leaks | `src/app/usage/page.tsx`, `src/app/api/templates/route.ts` | **Fixed** — verify no other pages/toasts mention Lium |
| Raw upstream errors | `src/lib/api-error.ts` | **Fixed** — verify `402`/`409`/generic upstream errors look clean in UI |
| Status mapping | `src/app/api/pods/route.ts`, `src/lib/mcp/server.ts` | **Fixed** (unknown statuses default to `"starting"`) — log exact Lium statuses |
| Web UI `custom:*` ports | `src/components/deploy-drawer.tsx`, `src/app/api/pods/route.ts` | **Fixed** — verify ComfyUI/vLLM/Ollama expose `8188`/`8000`/`11434` |
| Ports display in UI | `src/app/pods/page.tsx` (`parseMappedPorts`) | **Fixed** — verify exact `ports_mapping` shape from Lium renders as clickable links |
| Auto-polling UX | `src/app/pods/page.tsx`, `src/app/backups/page.tsx`, `src/app/billing/page.tsx` | **Fixed** — verify smooth background updates without flicker |
| Stale SSH endpoint | `src/app/api/pods/[id]/exec/route.ts`, `src/lib/mcp/server.ts` | **Fixed** — refreshes live SSH command while pod is `starting` |
| Backup ID matching | `src/app/api/pods/[id]/backup/route.ts#L91` | **Verify on hardware** — confirm `POST /pods/{id}/backup` returns real `id` |
| Boot-time billing | `src/lib/workers/meter.ts#L106-L125` | **Verify on hardware** — compare first-minute debit against Lium `/partners/me/rentals` |
| Ledger concurrency | `src/lib/ledger.ts#L43-L79` | **Verify on hardware** — test concurrent meter + terminate / top-up |

---

## Final Cleanup Checklist (Stop All Billing!)

- [x] Verified **0 active pods** in VoltGPU `/pods` **and** in Lium (`GET /pods` → `0`).
- [x] Verified **0 leftover test volumes** in VoltGPU `/volumes` **and** in Lium (`GET /volumes` → `0`).
- [x] Verified **0 leftover test backups / backup schedules** in VoltGPU `/backups` **and** in Lium.
- [x] Revoked and deleted temporary test API key created during Phase 9.1.
