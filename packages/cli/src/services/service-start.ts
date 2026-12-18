import { Service, type EnsureOptions } from "@opencode/client/effect/service"
import { Global } from "@opencode/util/global"
import { Effect } from "effect"
import path from "node:path"
import { OPENCODE_LOCAL } from "../version"
import { ServiceConfig } from "./service-config"
import { ServiceDiagnostics } from "./service-diagnostics"
import { ServiceRecovery } from "./service-recovery"

/**
 * Ensure the managed service with one bounded stale-registration recovery.
 * A live service is never replaced here: a genuine boot, permission, or
 * migration failure is reported with its cause and log location instead.
 */
export const ensure = Effect.fnUntraced(function* (options: EnsureOptions) {
  const global = yield* Global.Service
  const file = options.file ?? path.join(global.state, ServiceConfig.filename())
  if (OPENCODE_LOCAL && path.basename(file) === ServiceConfig.filename())
    yield* ServiceRecovery.recoverStaleRegistration(file)
  return yield* Service.ensure(options).pipe(
    Effect.catch((cause) =>
      Effect.gen(function* () {
        return yield* Effect.fail(yield* ServiceDiagnostics.describeFailure(file, cause))
      }),
    ),
  )
})

export * as ServiceStart from "./service-start"
