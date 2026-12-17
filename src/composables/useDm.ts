// src/composables/useDm.ts
//
// The DM screen wiring: the production DmService singleton + the session
// context resolution + the poll loop + the recipient resolver (DPNS name
// or raw identity id). The status machine surfaces the web's honest
// failure reasons for the missing-key DIALOGS (never toasts):
//   - 'no-identity'                    → the connect prompt
//   - 'no-registered-encryption-key'  → OURS: "Your identity needs an
//     encryption key" + Add Encryption Key → /identity
//   - 'no-session-encryption-key'     → the WIF-only session needs the
//     ENCRYPTION WIF loaded (Settings → Keys)
//   - 'material-mismatch'              → the loaded key matches nothing
//     registered — the honest explanation

import { ref } from 'vue'
import { connectEvoSdk } from '@/services/platform'
import { useNetwork } from './useNetwork'
import { useIdentityStore } from '@/stores/identity'
import { dmService } from '@/services/dm/dm-service'
import { resolveDmContext } from '@/services/dm/dm-context'

export type DmStatus =
    | 'idle'
    | 'resolving'
    | 'ready'
    | 'no-identity'
    | 'no-registered-encryption-key'
    | 'no-session-encryption-key'
    | 'material-mismatch'

const status = ref<DmStatus>('idle')
const statusDetail = ref<string | null>(null)
let wiredFor = ''

/** Resolve the session context (call on mount + after connect/network
 * changes). Idempotent per (network, identityId). */
async function ensureDmContext(): Promise<void> {
    const identityStore = useIdentityStore()
    const { network } = useNetwork()
    const identityId = identityStore.identityId
    if (!identityId) {
        status.value = 'no-identity'
        return
    }
    const key = `${network.value}:${identityId}`
    if (wiredFor === key && status.value === 'ready') return
    wiredFor = key
    status.value = 'resolving'
    statusDetail.value = null
    const net = network.value === 'mainnet' ? 'mainnet' as const : 'testnet' as const
    const res = await resolveDmContext(net, identityId)
    if (!res.ok) {
        status.value = res.reason as DmStatus
        statusDetail.value = res.detail ?? null
        dmService.setMyContext(null)
        return
    }
    dmService.setNetwork(net)
    dmService.setMyContext(res.context)
    status.value = 'ready'
}

/** One poll pass (single-flight in the service). */
async function pollDm(): Promise<void> {
    if (status.value !== 'ready') return
    await dmService.poll()
}

/**
 * Resolve a New-Chat input to an identity id: a raw base58 identity id
 * (43-char) passes through; anything else is tried as a DPNS name (the
 * bare label, then the .dash form). Returns null when nothing resolves.
 */
async function resolveRecipientInput(input: string): Promise<string | null> {
    const trimmed = input.trim().replace(/^@/, '')
    if (!trimmed) return null
    /* A raw identity id: 43-char base58 (32 bytes). */
    if (/^[1-9A-HJ-NP-Za-km-z]{43}$/.test(trimmed)) return trimmed
    const { network } = useNetwork()
    const net = network.value === 'mainnet' ? 'mainnet' as const : 'testnet' as const
    try {
        const sdk = await connectEvoSdk(net)
        for (const candidate of [trimmed, `${trimmed}.dash`]) {
            try {
                const id = await sdk.dpns.resolveName(candidate)
                if (id) return id
            } catch { /* try the next form */ }
        }
    } catch { /* dpns unavailable — the raw-id path above already ran */ }
    return null
}

export function useDm() {
    return {
        dmService,
        dmStatus: status,
        dmStatusDetail: statusDetail,
        ensureDmContext,
        pollDm,
        resolveRecipientInput,
    }
}
