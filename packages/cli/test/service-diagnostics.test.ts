import { NodeFileSystem } from "@effect/platform-node"
import { expect, test } from "bun:test"
import { Effect } from "effect"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { databasePathInfo } from "../src/database-path"
import { ServiceRecovery } from "../src/services/service-recovery"
import {
  formatServiceStartError,
  inspectRegistration,
  lastServiceFailure,
  processAlive,
  readLogTail,
  serviceLogFile,
} from "../src/services/service-diagnostics"
import { OPENCODE_VERSION } from "../src/version"

const recovery = (file: string) =>
  Effect.runPromise(ServiceRecovery.recoverStaleRegistration(file).pipe(Effect.provide(NodeFileSystem.layer)))

test("HBTOOL_DB overrides OPENCODE_DB without changing the installed configuration", () => {
  const original = { HBTOOL_DB: process.env.HBTOOL_DB, OPENCODE_DB: process.env.OPENCODE_DB }
  const data = path.join(os.tmpdir(), "opencode-db-info")
  try {
    process.env.HBTOOL_DB = path.join(os.tmpdir(), "hbtool-dev.db")
    process.env.OPENCODE_DB = path.join(os.tmpdir(), "opencode.db")
    const dev = databasePathInfo(data)
    expect(dev.source).toBe("HBTOOL_DB")
    expect(dev.path).toBe(process.env.HBTOOL_DB)
    expect(process.env.OPENCODE_DB).toBe(path.join(os.tmpdir(), "opencode.db"))

    delete process.env.HBTOOL_DB
    const installed = databasePathInfo(data)
    expect(installed.source).toBe("OPENCODE_DB")
    expect(installed.path).toBe(process.env.OPENCODE_DB)

    delete process.env.OPENCODE_DB
    expect(databasePathInfo(data).source).toBe("channel-default")
    expect(path.basename(databasePathInfo(data).path)).toBe("opencode-local.db")
  } finally {
    restore("HBTOOL_DB", original.HBTOOL_DB)
    restore("OPENCODE_DB", original.OPENCODE_DB)
  }
})

function restore(name: "HBTOOL_DB" | "OPENCODE_DB", value: string | undefined) {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

test("a stale registration is detected and removed once", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-stale-registration-"))
  const file = path.join(root, "service-local.json")
  try {
    await fs.writeFile(
      file,
      JSON.stringify({
        id: "dead",
        version: OPENCODE_VERSION,
        url: "http://127.0.0.1:1",
        pid: 2_147_483_647,
      }),
    )
    expect(await inspectRegistration(file)).toMatchObject({ type: "stale" })
    expect((await recovery(file)).removed).toBe(true)
    expect(await Bun.file(file).exists()).toBe(false)
    // A second pass must not loop or delete anything else.
    expect((await recovery(file)).removed).toBe(false)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test("recovery keeps registrations whose recorded process is alive", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-live-registration-"))
  const file = path.join(root, "service-local.json")
  const info = {
    id: "live",
    version: OPENCODE_VERSION,
    url: "http://127.0.0.1:1",
    pid: process.pid,
  }
  try {
    await fs.writeFile(file, JSON.stringify(info))
    expect(await inspectRegistration(file)).toMatchObject({ type: "unresponsive" })
    expect((await recovery(file)).removed).toBe(false)
    expect(await Bun.file(file).json()).toEqual(info)
    expect(processAlive(process.pid)).toBe(true)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test("a failed boot is reported as failed and never cleaned up by recovery", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-failed-registration-"))
  const file = path.join(root, "service-local.json")
  const server = Bun.serve({
    port: 0,
    fetch: () =>
      Response.json(
        { version: OPENCODE_VERSION, pid: process.pid, error: "SQLiteError: unable to open database file" },
        { status: 500 },
      ),
  })
  try {
    const info = {
      id: "failed",
      version: OPENCODE_VERSION,
      url: `http://127.0.0.1:${server.port}`,
      pid: process.pid,
      password: "secret",
    }
    await fs.writeFile(file, JSON.stringify(info))
    const state = await inspectRegistration(file)
    expect(state).toMatchObject({ type: "failed", status: 500, error: "SQLiteError: unable to open database file" })
    expect((await recovery(file)).removed).toBe(false)
    expect(await Bun.file(file).json()).toEqual(info)
    const error = formatServiceStartError({
      cause: new Error("Background service failed to start"),
      state,
      logFile: serviceLogFile(root),
      failure: state.type === "failed" ? state.error : undefined,
    })
    expect(error.message).toContain("Boot error: SQLiteError: unable to open database file")
  } finally {
    server.stop(true)
    await fs.rm(root, { recursive: true, force: true })
  }
})

test("a matching healthy service is ready and a mismatched endpoint is detected", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-healthy-registration-"))
  const file = path.join(root, "service-local.json")
  let responsePID = process.pid
  const server = Bun.serve({
    port: 0,
    fetch: () => Response.json({ version: OPENCODE_VERSION, pid: responsePID }),
  })
  try {
    const info = {
      id: "ready",
      version: OPENCODE_VERSION,
      url: `http://127.0.0.1:${server.port}`,
      pid: process.pid,
    }
    await fs.writeFile(file, JSON.stringify(info))
    expect(await inspectRegistration(file)).toMatchObject({ type: "ready", status: 200 })
    responsePID = process.pid + 1
    expect(await inspectRegistration(file)).toMatchObject({ type: "mismatch" })
  } finally {
    server.stop(true)
    await fs.rm(root, { recursive: true, force: true })
  }
})

test("recovery does not touch another channel's registration", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-recovery-scope-"))
  const local = path.join(root, "service-local.json")
  const installed = path.join(root, "service.json")
  const installedInfo = { id: "installed", version: "2.4.2", url: "http://127.0.0.1:28894", pid: process.pid }
  try {
    await fs.writeFile(
      local,
      JSON.stringify({ id: "dead", version: OPENCODE_VERSION, url: "http://127.0.0.1:1", pid: 2_147_483_647 }),
    )
    await fs.writeFile(installed, JSON.stringify(installedInfo))
    expect((await recovery(local)).removed).toBe(true)
    expect(await Bun.file(installed).json()).toEqual(installedInfo)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})

test("startup errors include the underlying cause, log path, and safe next step", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-startup-error-"))
  const log = path.join(root, "opencode-local.log")
  try {
    await fs.writeFile(log, `timestamp=1 level=INFO message=starting\nbackground service boot failed cause="SQLiteError: unable to open database file"\n`)
    const tail = await readLogTail(log)
    expect(tail).toContain("background service boot failed")
    expect(lastServiceFailure(tail)).toContain("SQLiteError: unable to open database file")
    const error = formatServiceStartError({
      cause: new Error("Background service failed to start"),
      state: { type: "failed", info: { url: "http://127.0.0.1:28895", pid: 42 }, status: 500 },
      logFile: serviceLogFile(root),
      lastFailure: lastServiceFailure(tail),
      database: path.join(root, "hbtool-dev.db"),
    })
    expect(error.message).toContain("SQLiteError: unable to open database file")
    expect(error.message).toContain(serviceLogFile(root))
    expect(error.message).toContain("hbtool service restart")
    expect(error.message).toContain("hbtool doctor")
    expect(error.cause).toBeInstanceOf(Error)
  } finally {
    await fs.rm(root, { recursive: true, force: true })
  }
})
