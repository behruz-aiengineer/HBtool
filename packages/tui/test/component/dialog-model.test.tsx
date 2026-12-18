import { expect, test } from "bun:test"
import { DialogModel } from "../../src/component/dialog-model"
import { model, renderLocal } from "../fixture/local"
import { directory, json } from "../fixture/tui-client"

test("lists only verified-free Zen and custom models", async () => {
  await using setup = await renderLocal({
    config: { experimental: { "new-designs": true } },
    models: [
      {
        ...model("zen"),
        providerID: "opencode",
        name: "Zen Free",
        cost: [freeCost],
      },
      {
        ...model("custom-free"),
        providerID: "custom-demo",
        name: "Custom Free",
        cost: [freeCost],
      },
      {
        ...model("custom-paid"),
        providerID: "custom-demo",
        name: "Custom Paid",
        cost: [{ input: 1, output: 2, cache: { read: 0, write: 0 } }],
      },
      { ...model("local"), providerID: "ollama", name: "Local Model", cost: [freeCost] },
    ],
    fetch: (url) => {
      if (url.pathname === "/api/integration")
        return json({
          location: { directory },
          data: [
            {
              id: "ollama",
              name: "Ollama",
              methods: [{ type: "key" }],
              connections: [],
            },
          ],
        })
      if (url.pathname === "/api/provider")
        return json({
          location: { directory },
          data: [
            {
              id: "opencode",
              name: "OpenCode",
              activation: "auto",
              package: "opencode",
            },
            {
              id: "custom-demo",
              name: "Demo",
              activation: "enabled",
              package: "openai-compatible",
            },
            {
              id: "ollama",
              name: "Ollama",
              activation: "enabled",
              package: "openai-compatible",
            },
          ],
        })
    },
  })
  setup.dialog.replace(() => <DialogModel />)
  await setup.waitForFrame((frame) => frame.includes("Custom Free"))
  const frame = setup.captureCharFrame()
  expect(frame).toContain("Free models")
  expect(frame).toContain("Zen Free")
  expect(frame).toContain("Custom Free")
  expect(frame).not.toContain("Custom Paid")
  expect(frame).not.toContain("Local Model")
})

test("opens the free models list without a connection or a configured provider", async () => {
  await using setup = await renderLocal({
    config: { experimental: { "new-designs": true } },
    models: [
      {
        ...model("free"),
        providerID: "opencode",
        name: "Free Model",
        cost: [freeCost],
      },
    ],
    fetch: (url) => {
      if (url.pathname === "/api/provider")
        return json({
          location: { directory },
          data: [
            {
              id: "opencode",
              name: "OpenCode",
              activation: "auto",
              package: "opencode",
            },
          ],
        })
    },
  })
  setup.dialog.replace(() => <DialogModel />)
  await setup.renderOnce()
  expect(setup.captureCharFrame()).toContain("Free models")
})

test("does not list free models from non-Zen providers after connecting OpenCode", async () => {
  await using setup = await renderLocal({
    config: { experimental: { "new-designs": true } },
    models: [
      { ...model("zen"), providerID: "opencode", name: "Zen Model", cost: [freeCost] },
      { ...model("go"), providerID: "opencode-go", name: "Go Model", cost: [freeCost] },
      { ...model("local"), providerID: "ollama", name: "Local Model" },
    ],
    fetch: (url) => {
      if (url.pathname === "/api/integration")
        return json({
          location: { directory },
          data: [
            {
              id: "opencode",
              name: "OpenCode",
              methods: [{ type: "oauth", label: "OpenCode account" }],
              connections: [{ type: "credential", id: "cred_1", label: "Personal", active: true }],
            },
          ],
        })
      if (url.pathname === "/api/provider")
        return json({
          location: { directory },
          data: [
            {
              id: "opencode",
              name: "Personal / OpenCode",
              integrationID: "opencode",
              activation: "enabled",
              package: "opencode",
            },
            {
              id: "opencode-go",
              name: "OpenCode Go",
              integrationID: "opencode",
              activation: "enabled",
              package: "opencode",
            },
            { id: "ollama", name: "Ollama", activation: "enabled", package: "openai-compatible" },
          ],
        })
    },
  })
  setup.dialog.replace(() => <DialogModel integrationID="opencode" />)
  await setup.renderOnce()
  const frame = setup.captureCharFrame()
  expect(frame).toContain("Zen Model")
  expect(frame).not.toContain("Go Model")
  expect(frame).not.toContain("Local Model")
})

test("labels free models with their provider and refreshes custom providers on open", async () => {
  let refreshes = 0
  await using setup = await renderLocal({
    config: { experimental: { "new-designs": true } },
    models: [
      { ...model("zen"), providerID: "opencode", name: "Zen Free", cost: [freeCost] },
      { ...model("flint"), providerID: "custom-openrouter", name: "Flint 40B Free", cost: [freeCost] },
    ],
    fetch: async (url, request) => {
      if (url.pathname === "/api/credential")
        return json({
          data: [
            {
              id: "cred_1",
              integrationID: "custom-openrouter",
              label: "openrouter",
              active: true,
              value: { type: "key", key: "test" },
            },
          ],
        })
      if (url.pathname === "/api/provider")
        return json({
          location: { directory },
          data: [
            { id: "opencode", name: "OpenCode", activation: "auto", package: "opencode" },
            { id: "custom-openrouter", name: "openrouter", activation: "enabled", package: "openai-compatible" },
          ],
        })
      if (request.method === "POST" && url.pathname === "/api/experimental/custom-provider/refresh") {
        refreshes++
        return json({ integrationID: "custom-openrouter", modelCount: 1 })
      }
    },
  })
  setup.dialog.replace(() => <DialogModel />)
  const frame = await setup.waitForFrame((value) => value.includes("Flint 40B Free"))
  await setup.waitFor(() => refreshes === 1)
  const lines = frame.split("\n")
  expect(lines.find((line) => line.includes("Flint 40B Free"))).toContain("openrouter")
  expect(lines.find((line) => line.includes("Zen Free"))).toContain("OpenCode")
  expect(refreshes).toBe(1)
})

const freeCost = {
  input: 0,
  output: 0,
  cache: { read: 0, write: 0 },
}
