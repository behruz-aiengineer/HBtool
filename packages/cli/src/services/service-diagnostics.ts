import { Service, type Info } from "@opencode/client/effect/service"
import { Global } from "@opencode/util/global"
import { Effect, Option, Schema } from "effect"
import fs from "node:fs/promises"
import path from "node:path"
import { databasePath } from "../database-path"
import { errorMessage } from "../util/error"
import { OPENCODE_CHANNEL, OPENCODE_LOCAL } from "../version"

const decodeInfo = Schema.decodeUnknownOption(Schema.fromJsonString(Service.Info))
const probeTimeout = 2_000

export type RegistrationState =
  | { readonly type: "missing" }
  | { readonly type: "invalid"; readonly error: string }
  | { readonly type: "stale"; readonly info: Info; readonly raw: string }
  | { readonly type: "ready"; readonly info: Info; readonly status: number }
  | { readonly type: "starting"; readonly info: Info; readonly status: number }
  | { readonly type: "failed"; readonly info: Info; readonly status: number; readonly error?: string }
  | { readonly type: "unresponsive"; readonly info: Info }
  | { readonly type: "mismatch"; readonly info: Info; readonly status: number }

type Probe =
  | { readonly type: "unreachable" }
  | { readonly type: "ready"; readonly status: number }
  | { readonly type: "starting"; readonly status: number }
  | { readonly type: "failed"; readonly status: number; readonly error?: string }
  | { readonly type: "mismatch"; readonly status: number }

/** The log file the service process writes, matching the observability logger naming. */
export function serviceLogFile(logDirectory: string) {
  if (!OPENCODE_LOCAL) return path.join(logDirectory, "opencode.log")
  return path.join(logDirectory, `opencode-${OPENCODE_CHANNEL.replace(/[^a-zA-Z0-9._-]/g, "-")}.log`)
}

/** Whether a recorded service PID still exists. EPERM means the process exists but is not inspectable. */
export function processAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (cause) {
    return typeof cause === "object" && cause !== null && "code" in cause && cause.code === "EPERM"
  }
}

/** Read the registration and verify the recorded process and its /api/info endpoint. */
export async function inspectRegistration(file: string): Promise<RegistrationState> {
  const raw = await fs.readFile(file, "utf8").catch((cause: NodeJS.ErrnoException) => cause)
  if (raw instanceof Error) {
    if (raw.code === "ENOENT") return { type: "missing" }
    return { type: "invalid", error: errorMessage(raw) }
  }
  const decoded = decodeInfo(raw)
  if (Option.isNone(decoded)) return { type: "invalid", error: "registration is not valid service JSON" }
  const info = decoded.value
  const probe = await probeRegistration(info)
  if (!processAlive(info.pid)) return { type: "stale", info, raw }
  if (probe.type === "unreachable") return { type: "unresponsive", info }
  return { ...probe, info }
}

async function probeRegistration(info: Info): Promise<Probe> {
  const endpoint = {
    url: info.url,
    auth:
      info.password === undefined
        ? undefined
        : { type: "basic" as const, username: "opencode", password: info.password },
  }
  const response = await fetch(new URL("/api/info", info.url), {
    headers: Service.headers(endpoint),
    signal: AbortSignal.timeout(probeTimeout),
  }).catch(() => undefined)
  if (response === undefined) return { type: "unreachable" }
  const body = await response.json().catch(() => undefined)
  if (!matches(info, body)) return { type: "mismatch", status: response.status }
  if (response.status === 200) return { type: "ready", status: 200 }
  if (response.status === 500) {
    const error =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : undefined
    return { type: "failed", status: 500, error }
  }
  if (response.status === 503) return { type: "starting", status: 503 }
  return { type: "mismatch", status: response.status }
}

function matches(info: Info, body: unknown) {
  if (typeof body !== "object" || body === null) return false
  const pid = "pid" in body ? body.pid : undefined
  const version = "version" in body ? body.version : undefined
  if (pid !== info.pid) return false
  if (info.version !== undefined && version !== info.version) return false
  return true
}

/** Read the tail of a log without loading a large file. */
export async function readLogTail(file: string, maxBytes = 64 * 1024) {
  const stat = await fs.stat(file).catch(() => undefined)
  if (stat === undefined || !stat.isFile()) return undefined
  const length = Math.min(stat.size, maxBytes)
  const buffer = Buffer.alloc(length)
  const handle = await fs.open(file, "r")
  try {
    await handle.read(buffer, 0, length, stat.size - length)
    return buffer.toString("utf8")
  } finally {
    await handle.close()
  }
}

/** The most useful recent error from a service log tail. */
export function lastServiceFailure(log: string | undefined) {
  if (log === undefined) return undefined
  const lines = log.split(/\r?\n/).filter((line) => line.trim().length > 0)
  const line =
    lines.findLast((value) => value.includes("background service boot failed")) ??
    lines.findLast((value) => value.includes("level=ERROR"))
  return line === undefined ? undefined : truncate(line, 1_200)
}

function truncate(value: string, max: number) {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`
}

export function formatServiceStartError(input: {
  readonly cause: unknown
  readonly state: RegistrationState
  readonly logFile: string
  readonly lastFailure?: string
  readonly failure?: string
  readonly database?: string
}) {
  const causeMessage = errorMessage(input.cause)
  const lines = [
    causeMessage === "Background service failed to start"
      ? `${causeMessage}.`
      : `Background service failed to start: ${causeMessage}`,
    describeState(input.state),
  ]
  if (input.database !== undefined) lines.push(`Database: ${input.database}`)
  if (input.failure !== undefined) lines.push(`Boot error: ${truncate(input.failure, 1_200)}`)
  if (input.lastFailure !== undefined) lines.push(`Last service error: ${input.lastFailure}`)
  lines.push(`Service log: ${input.logFile}`)
  lines.push(
    "Next: run `hbtool service restart`. If it fails again, run `hbtool doctor` and check the database path, its directory permissions, and the service log.",
  )
  return new Error(lines.join("\n"), { cause: input.cause })
}

function describeState(state: RegistrationState) {
  switch (state.type) {
    case "failed":
      return "The registered service process is running but reported a failed boot (HTTP 500)."
    case "stale":
      return `The registered service process ${state.info.pid} is no longer running; its stale registration was removed.`
    case "unresponsive":
      return `The registered service process ${state.info.pid} is running but did not answer /api/info.`
    case "mismatch":
      return `The registered endpoint did not match the recorded service process ${state.info.pid}.`
    case "starting":
      return "The registered service is still starting."
    case "invalid":
      return "The service registration file is not valid."
    case "missing":
      return "No service registration was written."
    case "ready":
      return "The service answered /api/info but the client could not use it."
  }
}

/** Build an actionable error from the live registration and the service log. */
export const describeFailure = Effect.fn("cli.service.diagnostics.describeFailure")(function* (
  file: string,
  cause: unknown,
) {
  const global = yield* Global.Service
  const logFile = serviceLogFile(global.log)
  const [state, log] = yield* Effect.promise(async () => {
    const inspected = await inspectRegistration(file)
    let tail = await readLogTail(logFile)
    // The service publishes its failed state before its log line is flushed. Give
    // the log one bounded moment so the reported cause is the boot error itself.
    for (let attempt = 0; attempt < 3 && lastServiceFailure(tail) === undefined; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 100))
      tail = await readLogTail(logFile)
    }
    return [inspected, tail] as const
  })
  const lastFailure = lastServiceFailure(log)
  const failure = state.type === "failed" ? state.error : undefined
  const error = formatServiceStartError({
    cause,
    state,
    logFile,
    lastFailure,
    failure,
    database: databasePath(global.data),
  })
  yield* Effect.logError("background service failed to start", {
    cause,
    registration: file,
    serviceLog: logFile,
    lastFailure,
    failure,
    state: state.type,
  })
  return error
})

export * as ServiceDiagnostics from "./service-diagnostics"
