import { TextareaRenderable } from "@opentui/core"
import { createSignal, For, Show } from "solid-js"
import { createStore } from "solid-js/store"
import { useCursorStyle } from "../config"
import { useClient } from "../context/client"
import { useData } from "../context/data"
import { Keymap } from "../context/keymap"
import { useLocation } from "../context/location"
import { useTheme } from "../context/theme"
import { DialogButtons, DialogHeader, DialogLayout, useDialog } from "../ui/dialog"
import { useToast } from "../ui/toast"
import { errorMessage } from "../util/error"
import { Spinner } from "./spinner"

type OnConnected = (integrationID?: string) => void
type FormField = "name" | "baseURL" | "apiKey"

const FIELDS = [
  { key: "name", title: "Display name", placeholder: "My provider" },
  { key: "baseURL", title: "Base URL", placeholder: "https://api.example.com/v1" },
  { key: "apiKey", title: "API key", placeholder: "sk-..." },
] as const satisfies readonly { key: FormField; title: string; placeholder: string }[]

const field = (key: FormField) => FIELDS.find((item) => item.key === key) ?? FIELDS[0]

const validBaseURL = (value: string) => {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return url.protocol === "http:" || url.protocol === "https:"
}

function useReload() {
  const data = useData()
  const location = useLocation()
  const ref = () => location.ref ?? data.location.default()
  return async () => {
    const current = ref()
    data.location.integration.invalidate(current)
    data.location.model.invalidate(current)
    data.location.provider.invalidate(current)
    await Promise.all([
      data.location.integration.sync(current),
      data.location.model.sync(current),
      data.location.provider.sync(current),
    ])
  }
}

/**
 * Adds an OpenAI-compatible provider in one window. Only the name, base URL and key are asked:
 * free models are discovered from the endpoint, so the user never types model IDs here.
 */
export function DialogCustomProvider(props: { onConnected?: OnConnected }) {
  const client = useClient()
  const dialog = useDialog()
  const toast = useToast()
  const theme = useTheme().surface("dialog")
  const cursorStyle = useCursorStyle()
  const reload = useReload()

  const [values, setValues] = createStore<Record<FormField, string>>({ name: "", baseURL: "", apiKey: "" })
  const [active, setActive] = createSignal<FormField>("name")
  const [target, setTarget] = createSignal<TextareaRenderable>()
  const [error, setError] = createSignal<string>()
  const [busy, setBusy] = createSignal(false)
  const inputs: Partial<Record<FormField, TextareaRenderable>> = {}

  const focus = (key: FormField) => {
    setActive(key)
    setError(undefined)
    queueMicrotask(() => {
      const input = inputs[key]
      if (!input || input.isDestroyed) return
      input.focus()
      input.gotoLineEnd()
    })
  }

  const read = (key: FormField) => {
    const input = inputs[key]
    if (!input || input.isDestroyed) return values[key]
    return input.plainText.trim()
  }

  const finish = (integrationID: string) => {
    if (props.onConnected) {
      props.onConnected(integrationID)
      return
    }
    dialog.clear()
  }

  const submit = () => {
    if (busy()) return
    const name = values.name
    const baseURL = values.baseURL
    const apiKey = values.apiKey
    setBusy(true)
    void client.api.experimental.customProvider
      .create({ name, baseURL, apiKey })
      .then(async (result) => {
        await reload()
        if (result.error) {
          toast.show({
            variant: "warning",
            message: `${name} was added, but its free models could not be checked: ${result.error}`,
          })
        } else if (result.modelCount === 0) {
          toast.show({ variant: "info", message: `${name} was added. No free models were found.` })
        } else {
          toast.show({ variant: "success", message: `Added ${name} with ${result.modelCount} free models` })
        }
        finish(result.integrationID)
      })
      .catch((cause) => {
        setBusy(false)
        setError(errorMessage(cause))
      })
  }

  const next = () => {
    if (busy()) return
    const key = active()
    const value = read(key)
    if (!value) {
      setError(`${field(key).title} is required`)
      return
    }
    if (key === "baseURL" && !validBaseURL(value)) {
      setError("Enter a valid http or https base URL")
      return
    }
    setValues(key, value)
    setError(undefined)
    const index = FIELDS.findIndex((item) => item.key === key)
    if (index < FIELDS.length - 1) {
      focus(FIELDS[index + 1].key)
      return
    }
    submit()
  }

  Keymap.createLayer(() => ({
    mode: "modal",
    target,
    enabled: target() !== undefined && !busy(),
    // The form must consume Enter before the list and prompt layers.
    priority: 1,
    commands: [{ id: "dialog.prompt.submit", title: "Next field", group: "Dialog", run: next }],
  }))

  const summary = (key: FormField) => {
    const value = values[key]
    if (!value) return field(key).placeholder
    if (key === "apiKey") return "•".repeat(Math.min(value.length, 24))
    return value
  }

  return (
    <DialogLayout
      header={
        <DialogHeader
          title="Add custom provider"
          onClose={() => {
            if (!busy()) dialog.clear()
          }}
        />
      }
      buttons={
        <DialogButtons
          buttons={[{ label: busy() ? "Checking models…" : active() === "apiKey" ? "Add provider" : "Next", run: next }]}
          active={0}
          hints={[{ title: "next", key: "enter" }]}
        />
      }
    >
      <box gap={1}>
        <text fg={theme.text.muted} wrapMode="word">
          Enter a display name, its OpenAI-compatible base URL and an API key. HBtool finds the provider's free models
          automatically.
        </text>
        <For each={FIELDS}>
          {(item) => (
            <box onMouseUp={() => !busy() && focus(item.key)}>
              <text fg={active() === item.key ? theme.text.formfield.focused : theme.text.formfield.base}>
                {item.title}
              </text>
              <Show
                when={active() === item.key}
                fallback={
                  <text fg={theme.text.muted} wrapMode="none">
                    {summary(item.key)}
                  </text>
                }
              >
                <textarea
                  height={1}
                  wrapMode="none"
                  initialValue={values[item.key]}
                  placeholder={item.placeholder}
                  placeholderColor={theme.text.muted}
                  textColor={theme.text.formfield.focused}
                  focusedTextColor={theme.text.formfield.focused}
                  cursorColor={theme.text.formfield.focused}
                  cursorStyle={cursorStyle()}
                  ref={(value: TextareaRenderable) => {
                    inputs[item.key] = value
                    setTarget(value)
                    queueMicrotask(() => {
                      if (value.isDestroyed) return
                      value.focus()
                      value.gotoLineEnd()
                    })
                  }}
                />
              </Show>
            </box>
          )}
        </For>
        <Show when={error()}>{(message) => <text fg={theme.text.feedback.error.base}>{message()}</text>}</Show>
        <Show when={busy()}>
          <Spinner color={theme.text.muted}>Checking free models…</Spinner>
        </Show>
      </box>
    </DialogLayout>
  )
}
