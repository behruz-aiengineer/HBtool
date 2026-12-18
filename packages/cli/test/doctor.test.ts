import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { isolatedEnv } from "./fixture/environment"
import { OPENCODE_VERSION } from "../src/version"

describe("doctor command", () => {
  test("is discoverable and checks an isolated database without starting a service", async () => {
    const root = await tempRoot()
    try {
      const env = isolatedEnv(root, {
        HBTOOL_DB: path.join(root, "db", "hbtool-dev.db"),
        OPENCODE_DB: path.join(root, "db", "opencode.db"),
      })
      await fs.mkdir(path.join(root, "db"), { recursive: true })
      const [help, result] = await Promise.all([cli(["--help"], env), cli([], env)])
      expect(help.exitCode).toBe(0)
      expect(help.stdout).toContain("doctor")
      expect(help.stdout).toContain("Diagnose database and background service health")

      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("HBtool doctor")
      expect(result.stdout).toContain(path.join(root, "db", "hbtool-dev.db"))
      expect(result.stdout).toContain("HBTOOL_DB environment variable")
      expect(result.stdout).toContain("development and installed databases are separate")
      expect(result.stdout).toContain("not created yet")
      expect(result.stdout).toContain("no registration")
      expect(await Bun.file(path.join(root, "state", "opencode", "service-local.json")).exists()).toBe(false)
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  }, 30_000)

  test("verifies SQLite integrity of an existing development database", async () => {
    const root = await tempRoot()
    const database = path.join(root, "db", "hbtool-dev.db")
    try {
      await fs.mkdir(path.dirname(database), { recursive: true })
      const { Database } = await import("bun:sqlite")
      const db = new Database(database)
      db.run("create table t (x integer)")
      db.close()
      const env = isolatedEnv(root, { HBTOOL_DB: database, OPENCODE_DB: path.join(root, "db", "opencode.db") })
      const result = await cli([], env)
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain("quick_check ok")
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  }, 30_000)

  test("reports a failed service and exits non-zero without restarting it", async () => {
    const root = await tempRoot()
    const server = Bun.serve({
      port: 0,
      fetch: () => Response.json({ version: OPENCODE_VERSION, pid: process.pid }, { status: 500 }),
    })
    try {
      await fs.mkdir(path.join(root, "db"), { recursive: true })
      const registration = path.join(root, "state", "opencode", "service-local.json")
      await fs.mkdir(path.dirname(registration), { recursive: true })
      await fs.writeFile(
        registration,
        JSON.stringify({
          id: "failed",
          version: OPENCODE_VERSION,
          url: `http://127.0.0.1:${server.port}`,
          pid: process.pid,
          password: "secret",
        }),
      )
      const env = isolatedEnv(root, { HBTOOL_DB: path.join(root, "db", "hbtool-dev.db") })
      const result = await cli([], env)
      expect(result.stdout).toContain("failed boot")
      expect(result.stdout).toContain("PID")
      expect(result.exitCode).toBe(1)
      expect(await Bun.file(registration).exists()).toBe(true)
    } finally {
      server.stop(true)
      await fs.rm(root, { recursive: true, force: true })
    }
  }, 30_000)

  test("reports a stale registration as a warning", async () => {
    const root = await tempRoot()
    try {
      await fs.mkdir(path.join(root, "db"), { recursive: true })
      const registration = path.join(root, "state", "opencode", "service-local.json")
      await fs.mkdir(path.dirname(registration), { recursive: true })
      await fs.writeFile(
        registration,
        JSON.stringify({
          id: "dead",
          version: OPENCODE_VERSION,
          url: "http://127.0.0.1:1",
          pid: 2_147_483_647,
        }),
      )
      const env = isolatedEnv(root, { HBTOOL_DB: path.join(root, "db", "hbtool-dev.db") })
      const result = await cli([], env)
      expect(result.stdout).toContain("stale registration")
      expect(result.stdout).toContain("the next start removes it")
      expect(result.exitCode).toBe(0)
      expect(await Bun.file(registration).exists()).toBe(true)
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  }, 30_000)
})

function tempRoot() {
  return fs.mkdtemp(path.join(os.tmpdir(), "opencode-doctor-"))
}

async function cli(args: string[], env: Record<string, string | undefined>) {
  const child = Bun.spawn([process.execPath, "run", path.join(import.meta.dir, "../src/index.ts"), "doctor", ...args], {
    cwd: path.join(import.meta.dir, ".."),
    env: { ...process.env, ...env },
    stdout: "pipe",
    stderr: "pipe",
  })
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { stdout, stderr, exitCode }
}
