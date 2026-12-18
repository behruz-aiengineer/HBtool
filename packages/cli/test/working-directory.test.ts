import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { launchDirectory, resolveLaunchDirectory } from "../src/launch-directory"
import { isolatedEnv } from "./fixture/environment"

const launcher = path.join(import.meta.dir, "../../../hbtool.cmd")
const bootstrap = path.join(import.meta.dir, "../src/bootstrap.ts")
const projectRoot = path.join(import.meta.dir, "..")

describe("launcher directory", () => {
  test("missing environment falls back to the process directory", () => {
    const previous = process.env.HBTOOL_LAUNCH_CWD
    try {
      delete process.env.HBTOOL_LAUNCH_CWD
      expect(resolveLaunchDirectory(undefined)).toEqual({ applied: false, reason: "missing" })
      expect(launchDirectory()).toBe(process.cwd())
    } finally {
      if (previous === undefined) delete process.env.HBTOOL_LAUNCH_CWD
      else process.env.HBTOOL_LAUNCH_CWD = previous
    }
  })

  test("relative and non-directory values are rejected", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-launch-dir-"))
    try {
      expect(resolveLaunchDirectory("relative/dir")).toEqual({
        applied: false,
        reason: "not-absolute",
        directory: "relative/dir",
      })
      expect(resolveLaunchDirectory(path.join(root, "missing"))).toEqual({
        applied: false,
        reason: "not-directory",
        directory: path.join(root, "missing"),
      })
      const file = path.join(root, "file.txt")
      await fs.writeFile(file, "")
      expect(resolveLaunchDirectory(file)).toEqual({ applied: false, reason: "not-directory", directory: file })
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })

  test("directories with spaces and non-ASCII characters are preserved", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-launch-dir-"))
    const directory = path.join(root, "Projects", "Oila — test")
    try {
      await fs.mkdir(directory, { recursive: true })
      expect(resolveLaunchDirectory(directory)).toEqual({ applied: true, directory })
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  })

  test.each([projectRoot, path.join(os.homedir(), "Desktop")])("launcher resolves modules from %s", async (dir) => {
    const result = await launcherVersion(dir)
    expect(result.exitCode, result.stderr).toBe(0)
    expect(result.stdout).toContain("hbtool")
  }, 60_000)

  test("launcher survives a directory with spaces and non-ASCII characters", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-launch-dir-"))
    const dir = path.join(root, "Oila — test")
    try {
      await fs.mkdir(dir, { recursive: true })
      const result = await launcherVersion(dir)
      expect(result.exitCode, result.stderr).toBe(0)
      expect(result.stdout).toContain("hbtool")
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  }, 60_000)

  test.each(["111", "Oila", "website"])("standalone project location follows caller directory (%s)", async (name) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "opencode-cwd-test-"))
    const dir = path.join(root, name)
    await fs.mkdir(dir, { recursive: true })
    try {
      const result = await standaloneLocation(root, dir)
      expect(result.exitCode, result.stderr + result.stdout).toBe(0)
      const body = JSON.parse(result.stdout)
      expect(body.directory).toBe(dir)
      expect(body.project.directory).toBe(dir)
    } finally {
      await fs.rm(root, { recursive: true, force: true })
    }
  }, 60_000)
})

function launcherVersion(dir: string) {
  const command = `Set-Location -LiteralPath '${dir}'; & '${launcher}' --version; exit $LASTEXITCODE`
  const child = Bun.spawn(["powershell.exe", "-NoProfile", "-Command", command], {
    cwd: projectRoot,
    stdout: "pipe",
    stderr: "pipe",
  })
  return collect(child)
}

async function standaloneLocation(root: string, caller: string) {
  const env = isolatedEnv(root, {
    HBTOOL_DB: path.join(root, "db", "hbtool-dev.db"),
    HBTOOL_LAUNCH_CWD: caller,
    OPENCODE_DB: path.join(root, "db", "opencode.db"),
  })
  await fs.mkdir(path.join(root, "db"), { recursive: true })
  const args = ["run", bootstrap, "--standalone", "api", "get", "/api/location"]
  const child = Bun.spawn([process.execPath, ...args], {
    cwd: projectRoot,
    env,
    stdout: "pipe",
    stderr: "pipe",
  })
  return collect(child)
}

async function collect(child: Bun.Subprocess) {
  const [stdout, stderr, exitCode] = await Promise.all([streamText(child.stdout), streamText(child.stderr), child.exited])
  return { stdout, stderr, exitCode }
}

async function streamText(stream: number | ReadableStream<Uint8Array<ArrayBuffer>> | undefined) {
  if (stream === undefined || typeof stream === "number") return ""
  return new Response(stream).text()
}
