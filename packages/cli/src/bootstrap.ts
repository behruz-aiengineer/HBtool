#!/usr/bin/env bun

// Minimal bootstrap: validate the caller directory before the application loads.
// The launcher keeps Bun's `--cwd` so modules resolve from the package, while
// HBTOOL_LAUNCH_CWD carries the user's original directory as the project root.
import { resolveLaunchDirectory } from "./launch-directory.js"

const launch = resolveLaunchDirectory(process.env.HBTOOL_LAUNCH_CWD)
if (launch.applied) {
  process.env.HBTOOL_LAUNCH_CWD = launch.directory
} else {
  if (launch.reason !== "missing") process.stderr.write(`HBtool: ignoring HBTOOL_LAUNCH_CWD (${launch.reason}): ${launch.directory}\n`)
  delete process.env.HBTOOL_LAUNCH_CWD
}

await import("./index")
