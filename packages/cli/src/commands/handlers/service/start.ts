import { EOL } from "os"
import { Effect } from "effect"
import { Commands } from "../../commands"
import { Runtime } from "../../../framework/runtime"
import { ServiceConfig } from "../../../services/service-config"
import { ServiceStart } from "../../../services/service-start"

export default Runtime.handler(
  Commands.commands.service.commands.start,
  Effect.fn("cli.service.start")(function* () {
    const transport = yield* ServiceStart.ensure(yield* ServiceConfig.options())
    process.stdout.write(transport.url + EOL)
  }),
)
