import * as fuzzysort from "fuzzysort"
import { createMemo, createSignal, onMount } from "solid-js"
import { useClient } from "../context/client"
import { useData } from "../context/data"
import { useLocal } from "../context/local"
import { useLocation } from "../context/location"
import { useTheme } from "../context/theme"
import { modelPreferenceKey } from "../model-preference"
import { DialogSelect } from "../ui/dialog-select"
import { errorMessage } from "../util/error"
import { FavoriteMarker, ModelDetail, isEligibleProvider, isFreeModel, prioritizeFavorites } from "./model-options"

/** Model picker for users without a connected provider, under the "new-designs" experiment. */
export function DialogFreeModels(props: {
  onSelect: (providerID: string, modelID: string) => void
  onConnect: () => void
}) {
  const local = useLocal()
  const data = useData()
  const location = useLocation()
  const client = useClient()
  const theme = useTheme().surface("dialog")
  const [query, setQuery] = createSignal("")
  const [errors, setErrors] = createSignal<readonly string[]>([])
  const [refreshing, setRefreshing] = createSignal(true)

  // Free lists change as providers add and remove models, so every opening re-reads each connected
  // provider. The picker renders the cached list immediately and updates it as each check returns.
  onMount(() => {
    let syncing = Promise.resolve()
    const sync = () => {
      const next = syncing.then(async () => {
        data.location.model.invalidate(location.ref)
        data.location.provider.invalidate(location.ref)
        await Promise.all([
          data.location.model.sync(location.ref),
          data.location.provider.sync(location.ref),
        ])
      })
      syncing = next.catch(() => undefined)
      return next
    }

    void (async () => {
      // Credentials are the stored truth, so a cold provider registry cannot hide a connected provider.
      const credentials = await client.api.credential.list().catch(() => [])
      const connected = [
        ...new Map(
          credentials
            .filter((credential) => credential.integrationID.startsWith("custom-"))
            .map((credential) => [credential.integrationID, credential.label] as const),
        ).entries(),
      ]
      await Promise.all(
        connected.map(async ([integrationID, label]) => {
          try {
            const result = await client.api.experimental.customProvider.refresh({ integrationID })
            await sync()
            if (result.error) setErrors((current) => [...current, `${label}: ${result.error}`])
          } catch (cause) {
            setErrors((current) => [...current, `${label}: ${errorMessage(cause)}`])
          }
        }),
      )
      setRefreshing(false)
    })().catch((cause) => {
      setErrors((current) => [...current, errorMessage(cause)])
      setRefreshing(false)
    })
  })

  const providerNames = createMemo(
    () => new Map((data.location.provider.list(location.ref) ?? []).map((provider) => [provider.id, provider.name])),
  )
  // Categorical hues give every provider a stable label color without borrowing a semantic token.
  const providerTone = (providerID: string) => {
    const palette = theme.categorical
    if (palette.length === 0) return theme.text.muted
    const hash = [...providerID].reduce((total, character) => total + character.charCodeAt(0), 0)
    return palette[hash % palette.length][400]
  }

  // Favoriting does not reorder the list until the dialog is reopened.
  const favoritePriority = new Set(local.model.favorite().map(modelPreferenceKey))
  const recentRank = new Map(local.model.recent().map((item, index) => [modelPreferenceKey(item), index]))
  const isFavorite = (value: { providerID: string; modelID: string } | undefined) =>
    value !== undefined &&
    local.model.favorite().some((item) => item.providerID === value.providerID && item.modelID === value.modelID)

  const options = createMemo(() => {
    const all = (data.location.model.list(location.ref) ?? [])
      .filter((model) => model.status !== "deprecated" && (model.type ?? "chat") === "chat")
      .filter((model) => isEligibleProvider(model.providerID) && isFreeModel(model))
      // A model's faster and slower speeds are chosen with the speed selector.
      .filter((model) => !local.model.isSpeed({ providerID: model.providerID, modelID: model.id }))
      .map((model) => {
        const value = { providerID: model.providerID, modelID: model.id }
        return {
          value,
          title: model.name,
          // The provider display name sits at the right edge, so free models stay distinguishable.
          footer: (
            <span>
              {isFavorite(value) && (
                <>
                  <FavoriteMarker />{" "}
                </>
              )}
              <span style={{ fg: providerTone(model.providerID) }}>
                {providerNames().get(model.providerID) ?? model.providerID}
              </span>
            </span>
          ),
          detail: () => <ModelDetail model={model} price={false} />,
          onSelect: () => props.onSelect(model.providerID, model.id),
        }
      })
    const needle = query().trim()
    if (needle)
      return prioritizeFavorites(
        fuzzysort.go(needle, all, { key: "title" }).map((item) => item.obj),
        favoritePriority,
      )
    // Favorites first, then most recently used, then the server's order.
    const rank = (option: (typeof all)[number]) => recentRank.get(modelPreferenceKey(option.value)) ?? Infinity
    return prioritizeFavorites(
      all.toSorted((a, b) => rank(a) - rank(b)),
      favoritePriority,
    )
  })

  return (
    <DialogSelect
      title="Free models"
      description={
        errors().length > 0
          ? errors().join(" · ")
          : refreshing()
            ? "Refreshing free models…"
            : "Free models from every provider you connected"
      }
      options={options()}
      actions={[
        {
          command: "model.dialog.provider",
          title: "connect provider",
          selection: "none",
          onTrigger: props.onConnect,
        },
        {
          command: "model.dialog.favorite",
          title: (option) => (isFavorite(option?.value) ? "unfavorite" : "favorite"),
          onTrigger: (option) => local.model.toggleFavorite(option.value),
        },
      ]}
      onFilter={setQuery}
      flat={true}
      skipFilter={true}
      current={local.model.standard()}
    />
  )
}
