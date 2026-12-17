// src/services/dm/dm-context.ts
//
// The desktop session → DM context resolution (the web's resolveDmContext
// equivalent, adapted to the desktop's session model).
//
// The ENCRYPTION private key is THE DM key: message crypto + the
// self-state seal. It must be the key MATERIAL of one of the identity's
// registered ENCRYPTION public keys — that is the key peers address
// (ECDH only matches when your private key corresponds to the public key
// they used), so a material check is mandatory, not optional.
//
// F68e MULTI-KEY: enumerate EVERY registered ENCRYPTION key (active AND
// disabled — a disabled key still decrypts the threads it created), then
// collect the private material the session holds for EACH.
//
// Desktop sources (the web's keystore/phrase/connect slots map to):
//   - The Rust keystore (load_keystore, via useKeyManagement.getPrivateKeys):
//     EVERY held WIF for the identity — connect-derived keys, write-only
//     connects, every added key. The desktop keystore's `purpose` LABELS
//     are NOT trusted (useKeyManagement.getEncryptionKey reads purpose 2
//     while the chain enum calls 1 ENCRYPTION — labels drifted); MATERIAL
//     TRUTH WINS: every keystore WIF is matched by its compressed public
//     key against the chain's registered ENCRYPTION keys, regardless of
//     the stored label.
//   - The recovery phrase is NOT held in the desktop's TS session (the
//     connect flow materializes derived keys into the keystore instead —
//     the storage store carries no mnemonic), so no phrase-slot
//     derivation here: the keystore already holds what connect derived.

import { connectEvoSdk } from '@/services/platform'
import { useKeyManagement } from '@/composables/useKeyManagement'
import { wifToPrivateKey, wifToPublicKey } from '@/lib/dm/bytes'
import { isDisabled, type DmIo } from './dm-io'
import type { DmContext, DmContextResolution, EncKeyMat } from './dm-service'

export async function resolveDmContext(
    network: 'mainnet' | 'testnet',
    identityId: string,
    io?: DmIo,
): Promise<DmContextResolution> {
    /* Enumerate EVERY registered ENCRYPTION key (active AND disabled) with
     * its RAW 33-byte hex — the tolerant enum-shape match (F26d/F68c/F68b
     * patterns: numeric OR enum-string forms both live on this chain). */
    let targets: Array<{ keyId: number; dataHex: string; active: boolean }> = []
    try {
        const identity: any = io
            ? await io.getIdentity(identityId)
            : await (async () => {
                const sdk = await connectEvoSdk(network)
                return await sdk.identities.fetch(identityId)
            })()
        if (!identity) return { ok: false, reason: 'no-identity' }
        const rawKeys = (identity as any).publicKeys
        const keys: any[] = Array.isArray(rawKeys) ? rawKeys : Object.values(rawKeys ?? {}).flat()
        for (const k of keys) {
            const purposeRaw: any = k.purpose ?? (typeof k.getPurpose === 'function' ? k.getPurpose() : undefined)
            const keyTypeRaw: any = k.keyType ?? (typeof k.getKeyType === 'function' ? k.getKeyType() : undefined)
            const isEnc = purposeRaw === 1 || String(purposeRaw).toUpperCase() === 'ENCRYPTION'
            const isSecp = keyTypeRaw === 0 || String(keyTypeRaw).toUpperCase() === 'ECDSA_SECP256K1'
            if (!isEnc || !isSecp) continue
            let dataHex: unknown = k.data
            if (typeof dataHex !== 'string' && typeof k.getData === 'function') dataHex = k.getData()
            if (typeof dataHex !== 'string') continue
            let hex = dataHex.toLowerCase()
            if (hex.length !== 66) {
                /* base64 form of the raw 33 bytes (some transports). */
                try {
                    const viaB64 = Buffer.from(String(dataHex), 'base64').toString('hex')
                    if (viaB64.length === 66) hex = viaB64.toLowerCase()
                } catch { /* not base64 */ }
            }
            if (hex.length !== 66) continue
            targets.push({ keyId: Number(k.keyId ?? k.id), dataHex: hex, active: !isDisabled(k) })
        }
    } catch (e: any) {
        return { ok: false, reason: 'no-identity', detail: e?.message || String(e) }
    }
    if (targets.length === 0) {
        return { ok: false, reason: 'no-registered-encryption-key' }
    }

    /* Every keystore WIF material-matched against the registered enc keys
     * (labels NOT trusted — material truth wins). */
    const keysMgmt = useKeyManagement()
    const held: EncKeyMat[] = []
    const heldIds = new Set<number>()
    let sawCandidateWif = false
    try {
        const entries = await keysMgmt.getPrivateKeys(identityId)
        for (const entry of entries ?? []) {
            const wif: string | undefined = entry?.privateKey
            if (!wif) continue
            sawCandidateWif = true
            let pubHex: string
            try {
                pubHex = Buffer.from(wifToPublicKey(wif)).toString('hex').toLowerCase()
            } catch {
                continue
            }
            const t = targets.find((x) => x.dataHex === pubHex)
            if (t && !heldIds.has(t.keyId)) {
                heldIds.add(t.keyId)
                held.push({ keyId: t.keyId, wif, priv: wifToPrivateKey(wif), active: t.active })
            }
        }
    } catch { /* keystore read failed — fall through to the honest failure */ }

    /* Assemble the multi-key context (registered keyId order). */
    if (held.length > 0) {
        held.sort((a, b) => a.keyId - b.keyId)
        const firstActive = held.find((m) => m.active)
        const context: DmContext = {
            identityId,
            encWif: firstActive?.wif ?? '',
            encKeys: held,
        }
        return { ok: true, context }
    }

    /* Honest failures: a WIF was PRESENT but matched nothing →
     * material-mismatch; nothing at all → the WIF-only session needs the
     * ENCRYPTION WIF loaded. */
    if (sawCandidateWif) {
        return {
            ok: false, reason: 'material-mismatch',
            detail: 'The loaded ENCRYPTION key does not match any ENCRYPTION key registered on this identity.',
        }
    }
    return { ok: false, reason: 'no-session-encryption-key' }
}
