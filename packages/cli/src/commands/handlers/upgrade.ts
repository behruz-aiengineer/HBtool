import { Commands } from "../commands"
import { Runtime } from "../../framework/runtime"
import { Effect } from "effect"

export default Runtime.handler(
  Commands.commands.upgrade,
  Effect.fn("cli.upgrade")(function* () {
    return yield* Effect.fail(new Error("Updates are disabled in HBtool. Build a new HBtool release instead."))
  }),
)
