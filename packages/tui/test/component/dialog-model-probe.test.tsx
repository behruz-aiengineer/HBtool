import { expect, test } from "bun:test"
import { DialogModel } from "../../src/component/dialog-model"
import { model, renderLocal } from "../fixture/local"

test("appends only free models that answer and selects one", async () => {
  const encoder = new TextEncoder()
  let send: ((event: unknown) => void) | undefined
  let close: (() => void) | undefined
  await using setup = await renderLocal({
    config: { experimental: { "new-designs": true } },
    models: [
      { ...model("slow"), providerID: "opencode", name: "Slow Free", cost: [freeCost] },
      { ...model("broken"), providerID: "opencode", name: "Broken Free", cost: [freeCost] },
    ],
    fetch: (url) => {
      if (url.pathname !== "/api/experimental/custom-provider/probe") return
      return new Response(
        new ReadableStream({
          start(controller) {
            send = (event) => controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
            close = () => controller.close()
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      )
    },
  })
  setup.dialog.replace(() => <DialogModel probe />)
  await setup.waitFor(() => send !== undefined)
  send!({ type: "started", total: 2, workers: 7 })
  send!({
    type: "probe",
    providerID: "opencode",
    providerName: "OpenCode",
    modelID: "slow",
    name: "Slow Free",
    ok: true,
  })
  const live = await setup.waitForFrame((frame) => frame.includes("Slow Free"))
  expect(live).toContain("1 of 2 checked · 1 working")
  expect(live).not.toContain("Broken Free")

  send!({
    type: "probe",
    providerID: "opencode",
    providerName: "OpenCode",
    modelID: "broken",
    name: "Broken Free",
    ok: false,
    reason: "timeout",
  })
  send!({ type: "finished", total: 2, passed: 1 })
  close!()
  const finished = await setup.waitForFrame((frame) => frame.includes("1 of 2 free models answered"))
  expect(finished).not.toContain("Broken Free")

  setup.mockInput.pressEnter()
  await setup.waitFor(() => setup.dialog.stack.length === 0)
  expect(setup.local.model.current()?.providerID).toBe("opencode")
  expect(setup.local.model.current()?.modelID).toBe("slow")
})

const freeCost = {
  input: 0,
  output: 0,
  cache: { read: 0, write: 0 },
}
