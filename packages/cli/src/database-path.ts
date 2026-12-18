import path from "node:path"
import { OPENCODE_CHANNEL } from "./version"

export type DatabaseSource = "HBTOOL_DB" | "OPENCODE_DB" | "channel-default"

export type DatabasePathInfo = {
  readonly path: string
  readonly source: DatabaseSource
  /** The configured value before it was resolved against the data directory. */
  readonly configured?: string
}

// HBTOOL_DB is the HBtool-specific override. It takes precedence over the
// process-wide OPENCODE_DB so a development launcher can isolate its database
// without changing the installed OpenCode configuration.
export function databasePathInfo(data: string): DatabasePathInfo {
  const hbtool = configured("HBTOOL_DB")
  if (hbtool !== undefined) return resolve(data, hbtool, "HBTOOL_DB")
  const opencode = configured("OPENCODE_DB")
  if (opencode !== undefined) return resolve(data, opencode, "OPENCODE_DB")
  return {
    path: path.resolve(data, defaultFilename()),
    source: "channel-default",
  }
}

export function databasePath(data: string) {
  return databasePathInfo(data).path
}

function configured(name: "HBTOOL_DB" | "OPENCODE_DB") {
  const value = process.env[name]
  return value === undefined || value.length === 0 ? undefined : value
}

function resolve(data: string, value: string, source: DatabaseSource): DatabasePathInfo {
  return {
    path: value === ":memory:" ? value : path.resolve(data, value),
    source,
    configured: value,
  }
}

function defaultFilename() {
  if (
    ["latest", "dev", "beta", "next", "prod"].includes(OPENCODE_CHANNEL) ||
    process.env.OPENCODE_DISABLE_CHANNEL_DB === "1" ||
    process.env.OPENCODE_DISABLE_CHANNEL_DB === "true"
  )
    return "opencode.db"
  return `opencode-${OPENCODE_CHANNEL.replace(/[^a-zA-Z0-9._-]/g, "-")}.db`
}
