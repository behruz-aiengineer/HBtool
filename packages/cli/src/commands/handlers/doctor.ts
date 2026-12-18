import { randomUUID } from "node:crypto"
import fs from "node:fs/promises"
import { EOL } from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { Global } from "@opencode/util/global"
import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { databasePathInfo } from "../../database-path"
import { ServiceConfig } from "../../services/service-config"
import {
  inspectRegistration,
  lastServiceFailure,
  processAlive,
  readLogTail,
  serviceLogFile,
  type RegistrationState,
} from "../../services/service-diagnostics"
import { errorMessage } from "../../util/error"

type Status = "ok" | "warn" | "error" | "info"
type Check = { readonly status: Status; readonly label: string; readonly detail: string }

export type DirectoryState =
  | { readonly type: "missing" }
  | { readonly type: "not-directory" }
  | { readonly type: "writable" }
  | { readonly type: "not-writable"; readonly error: string }

export type DatabaseState =
  | { readonly type: "memory" }
  | { readonly type: "missing" }
  | { readonly type: "directory" }
  | { readonly type: "ok"; readonly size: number; readonly check: string }
  | { readonly type: "corrupt"; readonly size: number; readonly check: string }
  | { readonly type: "error"; readonly size?: number; readonly error: string }
  | { readonly type: "unavailable"; readonly size?: number; readonly error: string }

/** Check that a directory exists and accepts a small probe file. The probe is removed immediately. */
export async function inspectDirectory(directory: string): Promise<DirectoryState> {
  const stat = await fs.stat(directory).catch(() => undefined)
  if (stat === undefined) return { type: "missing" }
  if (!stat.isDirectory()) return { type: "not-directory" }
  const probe = path.join(directory, `.hbtool-doctor-${process.pid}-${randomUUID()}.tmp`)
  try {
    await fs.writeFile(probe, "", { flag: "wx" })
  } catch (cause) {
    return { type: "not-writable", error: errorMessage(cause) }
  }
  await fs.rm(probe, { force: true }).catch(() => undefined)
  return { type: "writable" }
}

/** Open the database read-only and run SQLite's quick integrity check. */
export async function inspectDatabase(file: string): Promise<DatabaseState> {
  if (file === ":memory:") return { type: "memory" }
  const stat = await fs.stat(file).catch(() => undefined)
  if (stat === undefined) return { type: "missing" }
  if (stat.isDirectory()) return { type: "directory" }
  let sqlite: typeof import("bun:sqlite")
  try {
    sqlite = await import("bun:sqlite")
  } catch (cause) {
    return { type: "unavailable", size: stat.size, error: errorMessage(cause) }
  }
  try {
    const db = new sqlite.Database(file, { readonly: true })
    try {
      const rows = db.query("PRAGMA quick_check").all() as Array<Record<string, unknown>>
      const values = rows.flatMap((row) => Object.values(row).map((value) => String(value)))
      const check = values.join(", ") || "no result"
      return values.every((value) => value === "ok")
        ? { type: "ok", size: stat.size, check }
        : { type: "corrupt", size: stat.size, check }
    } finally {
      db.close()
    }
  } catch (cause) {
    return { type: "error", size: stat.size, error: errorMessage(cause) }
  }
}

export default Runtime.handler(
  Commands.commands.doctor,
  Effect.fn("cli.doctor")(function* () {
    const global = yield* Global.Service
    const database = databasePathInfo(global.data)
    const registrationFile = path.join(global.state, ServiceConfig.filename())
    const logFile = serviceLogFile(global.log)
    const [directory, file, registration, log] = yield* Effect.promise(() =>
      Promise.all([
        database.path === ":memory:" ? Promise.resolve(undefined) : inspectDirectory(path.dirname(database.path)),
        inspectDatabase(database.path),
        inspectRegistration(registrationFile),
        readLogTail(logFile),
      ]),
    )

    const output: string[] = ["HBtool doctor"]
    const sections: Array<{ readonly title: string; readonly checks: Check[] }> = []
    const section = (title: string) => {
      const checks: Check[] = []
      sections.push({ title, checks })
      return (status: Status, label: string, detail: string) => checks.push({ status, label, detail })
    }

    const databaseChecks = section("Database")
    databaseChecks("info", "path", database.path)
    databaseChecks("info", "source", sourceName(database.source))

    if (directory !== undefined) {
      switch (directory.type) {
        case "writable":
          databaseChecks("ok", "directory", `${path.dirname(database.path)} (writable)`)
          break
        case "missing":
          databaseChecks("error", "directory", `${path.dirname(database.path)} does not exist`)
          break
        case "not-directory":
          databaseChecks("error", "directory", `${path.dirname(database.path)} is not a directory`)
          break
        case "not-writable":
          databaseChecks(
            "error",
            "directory",
            `${path.dirname(database.path)} is not writable: ${directory.error}`,
          )
          break
      }
    }

    switch (file.type) {
      case "memory":
        databaseChecks("ok", "database", "in-memory database")
        break
      case "missing":
        databaseChecks("ok", "database", "not created yet; it will be created on first start")
        break
      case "directory":
        databaseChecks("error", "database", `${database.path} is a directory, not a SQLite file`)
        break
      case "ok":
        databaseChecks("ok", "integrity", `quick_check ${file.check} (${formatBytes(file.size)})`)
        break
      case "corrupt":
        databaseChecks("error", "integrity", `quick_check reported ${file.check} (${formatBytes(file.size)})`)
        break
      case "error":
        databaseChecks("error", "integrity", `could not open the database: ${file.error}`)
        break
      case "unavailable":
        databaseChecks("warn", "integrity", `quick_check skipped: ${file.error}`)
        break
    }

    const serviceChecks = section("Service")
    serviceChecks("info", "registration", registrationFile)
    addRegistration(serviceChecks, registration)
    if ("info" in registration && registration.info.version !== undefined)
      serviceChecks("info", "version", registration.info.version)

    const logChecks = section("Logs")
    logChecks("info", "path", logFile)
    const lastFailure = lastServiceFailure(log)
    logChecks(lastFailure === undefined ? "ok" : "warn", "last error", lastFailure ?? "none found in the log tail")

    const isolationChecks = section("Isolation")
    if (database.source === "OPENCODE_DB")
      isolationChecks(
        "warn",
        "database",
        "HBTOOL_DB is not set; this development build inherits OPENCODE_DB and may share the installed database",
      )
    else if (database.source === "HBTOOL_DB" && process.env.OPENCODE_DB !== undefined) {
      const installed = path.resolve(global.data, process.env.OPENCODE_DB)
      isolationChecks(
        installed === database.path ? "warn" : "ok",
        "database",
        installed === database.path
          ? "HBTOOL_DB and OPENCODE_DB point to the same file"
          : "development and installed databases are separate",
      )
    } else {
      isolationChecks("ok", "database", "using the development database configuration")
    }

    for (const current of sections) {
      output.push("", current.title)
      for (const check of current.checks)
        output.push(`  ${check.status.padEnd(5)} ${check.label.padEnd(14)} ${check.detail}`)
    }

    const failures = sections.flatMap((current) => current.checks).filter((check) => check.status === "error")
    output.push("", "Next steps")
    if (failures.length > 0) {
      output.push("  Fix the errors above, then run `hbtool service restart`.")
    } else {
      output.push("  Run `hbtool service status` to verify the background service.")
    }
    if (database.source === "OPENCODE_DB")
      output.push("  Launch through `hbtool.cmd` or set `HBTOOL_DB` to isolate the development database.")
    output.push("  Run `hbtool doctor` again after changing the database or service configuration.")

    process.stdout.write(output.join(EOL) + EOL)
    if (failures.length > 0) process.exitCode = 1
  }),
)

function addRegistration(add: (status: Status, label: string, detail: string) => void, state: RegistrationState) {
  switch (state.type) {
    case "missing":
      add("ok", "health", "no registration (service is stopped)")
      break
    case "invalid":
      add("error", "health", state.error)
      break
    case "ready":
      add("ok", "health", `${state.info.url} (ready, HTTP ${state.status})`)
      add("ok", "process", `PID ${state.info.pid} (alive)`)
      break
    case "starting":
      add("warn", "health", `${state.info.url} (starting, HTTP ${state.status})`)
      add("ok", "process", `PID ${state.info.pid} (alive)`)
      break
    case "failed":
      add("error", "health", `${state.info.url} (failed boot, HTTP ${state.status})`)
      add("ok", "process", `PID ${state.info.pid} (alive)`)
      break
    case "stale":
      add("warn", "health", `stale registration for PID ${state.info.pid}; the next start removes it`)
      add("warn", "process", `PID ${state.info.pid} is not running`)
      break
    case "unresponsive":
      add("warn", "health", `PID ${state.info.pid} did not answer /api/info`)
      add("ok", "process", `PID ${state.info.pid} (alive)`)
      break
    case "mismatch":
      add("warn", "health", `endpoint did not match PID ${state.info.pid} (HTTP ${state.status})`)
      add(processAlive(state.info.pid) ? "ok" : "warn", "process", `PID ${state.info.pid}`)
      break
  }
}

function sourceName(source: "HBTOOL_DB" | "OPENCODE_DB" | "channel-default") {
  if (source === "HBTOOL_DB") return "HBTOOL_DB environment variable"
  if (source === "OPENCODE_DB") return "OPENCODE_DB environment variable"
  return "channel default"
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  const units = ["KB", "MB", "GB", "TB"]
  let value = bytes / 1024
  let unit = units[0]
  for (const next of units.slice(1)) {
    if (value < 1024) break
    value /= 1024
    unit = next
  }
  return `${value.toFixed(1)} ${unit}`
}
