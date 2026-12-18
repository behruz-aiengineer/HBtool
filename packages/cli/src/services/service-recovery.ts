import { Effect, FileSystem, Option } from "effect"
import { inspectRegistration, type RegistrationState } from "./service-diagnostics"

export type Recovery = {
  readonly state: RegistrationState
  readonly removed: boolean
}

/**
 * Remove a development-service registration only when its recorded process is
 * gone. A live process, including one that reported a failed boot, is left
 * untouched so the caller can surface the real failure instead of retrying it.
 */
export const recoverStaleRegistration = Effect.fn("cli.service.recoverStaleRegistration")(function* (file: string) {
  const state = yield* Effect.promise(() => inspectRegistration(file))
  if (state.type !== "stale") return { state, removed: false } satisfies Recovery
  const fs = yield* FileSystem.FileSystem
  const latest = yield* fs.readFileString(file).pipe(Effect.option)
  if (Option.isNone(latest) || latest.value !== state.raw) return { state, removed: false } satisfies Recovery
  yield* fs.remove(file)
  yield* Effect.logWarning("removed stale development service registration", {
    registration: file,
    servicePID: state.info.pid,
    serviceURL: state.info.url,
  })
  return { state, removed: true } satisfies Recovery
})

export * as ServiceRecovery from "./service-recovery"
