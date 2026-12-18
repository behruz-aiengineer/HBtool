import { useLocal } from "../context/local"
import { useDialog } from "../ui/dialog"
import { DialogIntegration } from "./dialog-integration"
import { DialogVariant } from "./dialog-variant"
import { DialogFreeModels } from "./dialog-model-free"
import { DialogProbeModels } from "./dialog-model-probe"

/** HBtool offers only verified-free Zen and custom-provider models, whatever the connection state. */
export function DialogModel(props: { integrationID?: string; probe?: boolean }) {
  const local = useLocal()
  const dialog = useDialog()

  function select(providerID: string, modelID: string) {
    local.model.set({ providerID, modelID }, { recent: true })
    const list = local.model.variant.list()
    const cur = local.model.variant.current()
    if (cur && list.includes(cur)) {
      dialog.clear()
      return
    }
    if (list.length > 0) {
      dialog.replace(() => <DialogVariant />)
      return
    }
    dialog.clear()
  }

  function connect() {
    dialog.replace(() => (
      <DialogIntegration
        onConnected={(integrationID) => dialog.replace(() => <DialogModel integrationID={integrationID} />)}
      />
    ))
  }

  if (props.probe) return <DialogProbeModels onSelect={select} />
  return <DialogFreeModels onSelect={select} onConnect={connect} />
}
