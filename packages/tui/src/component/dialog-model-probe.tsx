import type { ModelProbeProbe } from "@opencode/client"
import * as fuzzysort from "fuzzysort"
import { createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { useClient } from "../context/client"
import { useData } from "../context/data"
import { useLocal } from "../context/local"
import { useLocation } from "../context/location"
import { useTheme } from "../context/theme"
import { errorMessage } from "../util/error"
import { modelPreferenceKey } from "../model-preference"
import { DialogSelect } from "../ui/dialog-select"
import { FavoriteMarker, ModelDetail, prioritizeFavorites } from "./model-options"

/** Lists only the free models the server verifies live, appending each one as it answers. */
export function DialogProbeModels(props: { onSelect: (providerID: string, modelID: string) => void }) {
  const client = useClient()
  const data = useData()
  const local = useLocal()
  const location = useLocation()
  const theme = useTheme().surface("dialog")
  const [query, setQuery] = createSignal("")
  const [working, setWorking] = createSignal<ModelProbeProbe[]>([])
  const [error, setError] = createSignal<string>()
  const [progress, setProgress] = createSignal({ total: 0, checked: 0, passed: 0, done: false })

  const models = createMemo(
    () => new Map((data.location.model.list(location.ref) ?? []).map((model) => [`${model.providerID}/${model.id}`, model])),
  )
  // Favoriting does not reorder the list until the dialog is reopened.
  const favoritePriority = new Set(local.model.favorite().map(modelPreferenceKey))
  const isFavorite = (value: { providerID: string; modelID: string }) =>
    local.model.favorite().some((item) => item.providerID === value.providerID && item.modelID === value.modelID)
  // Categorical hues give every provider a stable label color without borrowing a semantic token.
  const providerTone = (providerID: string) => {
    const palette = theme.categorical
    if (palette.length === 0) return theme.text.muted
    const hash = [...providerID].reduce((total, character) => total + character.charCodeAt(0), 0)
    return palette[hash % palette.length][400]
  }

  const listed = createMemo(() =>
    working().map((event) => {
      const value = { providerID: event.providerID, modelID: event.modelID }
      const info = models().get(`${event.providerID}/${event.modelID}`)
      return {
        value,
        title: event.name,
        footer: (
          <span>
            {isFavorite(value) && (
              <>
                <FavoriteMarker />{" "}
              </>
            )}
            <span style={{ fg: providerTone(event.providerID) }}>{event.providerName}</span>
          </span>
        ),
        detail: info ? () => <ModelDetail model={info} price={false} /> : undefined,
        onSelect: () => props.onSelect(event.providerID, event.modelID),
      }
    }),
  )

  const options = createMemo(() => {
    const needle = query().trim()
    if (!needle) return prioritizeFavorites(listed(), favoritePriority)
    return prioritizeFavorites(
      fuzzysort.go(needle, listed(), { key: "title" }).map((item) => item.obj),
      favoritePriority,
    )
  })

  const description = createMemo(() => {
    if (error()) return error()
    const value = progress()
    if (value.total === 0) return "Checking every free model…"
    if (value.done) return `${value.passed} of ${value.total} free models answered`
    return `${value.checked} of ${value.total} checked · ${value.passed} working`
  })

  const controller = new AbortController()
  onCleanup(() => controller.abort())
  onMount(() => {
    void (async () => {
      try {
        for await (const event of client.api.experimental.customProvider.probe(
          { location: location.ref },
          { signal: controller.signal },
        )) {
          if (event.type === "started") {
            setProgress({ total: event.total, checked: 0, passed: 0, done: false })
            continue
          }
          if (event.type === "probe") {
            setProgress((current) => ({
              ...current,
              checked: current.checked + 1,
              passed: current.passed + (event.ok ? 1 : 0),
            }))
            if (!event.ok) continue
            setWorking((current) =>
              current.some((item) => item.providerID === event.providerID && item.modelID === event.modelID)
                ? current
                : [...current, event],
            )
            continue
          }
          setProgress((current) => ({ ...current, passed: event.passed, done: true }))
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(errorMessage(cause))
      }
    })()
  })

  return (
    <DialogSelect
      title="Working free models"
      description={description()}
      placeholder="Search verified models"
      options={options()}
      actions={[
        {
          command: "model.dialog.favorite",
          title: (option) => (option && isFavorite(option.value) ? "unfavorite" : "favorite"),
          onTrigger: (option) => local.model.toggleFavorite(option.value),
        },
      ]}
      onFilter={setQuery}
      emptyView={
        <box paddingLeft={4} paddingRight={4}>
          <text fg={error() ? theme.text.feedback.error.base : theme.text.muted}>
            {error() ?? (progress().done ? "No free models answered" : "Models that answer will appear here")}
          </text>
        </box>
      }
      current={local.model.standard()}
      flat={true}
      skipFilter={true}
    />
  )
}
