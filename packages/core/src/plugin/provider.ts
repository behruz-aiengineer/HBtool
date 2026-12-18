import { OpencodePlugin } from "./provider/opencode.js"
import type { PluginInternal } from "./internal.js"

/**
 * OpenCode Zen is registered here. Custom providers are projected in the post phase so their
 * verified-free model snapshots win over config-injected definitions before the final policy gate.
 * Other remote AI providers (including their OAuth flows, model discovery, and API-key methods)
 * are deliberately absent rather than merely hidden.
 */
export const ProviderPlugins: PluginInternal.InternalPlugin[] = [OpencodePlugin]
