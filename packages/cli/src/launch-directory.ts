import fs from "node:fs"
import path from "node:path"

export type LaunchDirectory =
  | { readonly applied: false; readonly reason: "missing" }
  | { readonly applied: false; readonly reason: "not-absolute"; readonly directory: string }
  | { readonly applied: false; readonly reason: "not-directory"; readonly directory: string }
  | { readonly applied: true; readonly directory: string }

/**
 * Validate the caller directory captured by hbtool.cmd.
 *
 * Bun needs its own `--cwd` for package and JSX runtime resolution, so changing
 * this process's cwd would break module loading. The validated directory is
 * instead published as the logical project directory through the environment.
 */
export function resolveLaunchDirectory(value: string | undefined): LaunchDirectory {
  if (value === undefined || value.length === 0) return { applied: false, reason: "missing" }
  if (!path.isAbsolute(value)) return { applied: false, reason: "not-absolute", directory: value }
  let stat: fs.Stats
  try {
    stat = fs.statSync(value)
  } catch {
    return { applied: false, reason: "not-directory", directory: value }
  }
  if (!stat.isDirectory()) return { applied: false, reason: "not-directory", directory: value }
  return { applied: true, directory: value }
}

/** The effective application directory: caller directory when launched through hbtool.cmd. */
export function launchDirectory() {
  const resolved = resolveLaunchDirectory(process.env.HBTOOL_LAUNCH_CWD)
  return resolved.applied ? resolved.directory : process.cwd()
}
