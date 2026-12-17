// src/services/dm/dm-io.ts
//
// The DM v5 IO adapter seam — the desktop equivalent of the web's three
// module seams (lib/services/wasm-sdk-service get_documents +
// lib/dash-wasm/compat + lib/dm/v15-sdk) and the mobile's setCallSdk
// bridge. The SERVICE (dm-service.ts) holds the protocol logic; this
// module holds every platform touch:
//
//   - reads:   sdk.documents.query (the @dashevo/evo-sdk 5.1.1 facade —
//              live-proven on testnet v15 by scratch/v15-probe.mjs: the
//              DM contract reads, the $ownerId == query and the tag-in +
//              orderBy-tag-asc stream scan all pass)
//   - writes:  sdk.documents.create / .replace (live-proven by
//              scratch/v15-write-probe.mjs: create -> read -> delete
//              verified end-to-end on the DM contract; evo-sdk 5.0.3
//              DIED at the v15 id-derivation change — 'Invalid document
//              transition id … expected …' — the 5.1.1 bump is REQUIRED)
//   - signing: the F68h STRICT material-match rule (the honest
//              no-signing-key dialog; the keys[0] mis-sign fallback is
//              REMOVED) — a held WIF must materially BE an enabled AUTH
//              CRITICAL|HIGH key (hash160 for ECDSA_HASH160 keys, the
//              compressed pub for type-0), or the write refuses up front.
//
// The adapter is injectable: the service tests construct DmService with
// a stub DmIo; production uses the default singleton below.

import {
    Document,
    IdentitySigner,
    PlatformVersion,
    PrivateKey,
} from '@dashevo/evo-sdk'
import { randomBytes } from '@noble/hashes/utils.js'
import { connectEvoSdk } from '@/services/platform'
import { useKeyManagement } from '@/composables/useKeyManagement'
import { DM_CONTRACT_ID_MAINNET, DM_CONTRACT_ID_TESTNET } from '@/constants'

/** The DM contract id for a network ('' on mainnet — NOT deployed). */
export function dmContractId(network: 'mainnet' | 'testnet'): string {
    return network === 'testnet' ? DM_CONTRACT_ID_TESTNET : DM_CONTRACT_ID_MAINNET
}

/** The write result contract (the web's V15WriteResult shape). */
export interface DmWriteResult {
    success: boolean
    document?: any
    error?: string
}

/** The platform seam the service consumes. */
export interface DmIo {
    /** A chain identity (publicKeys raw shape — enum strings tolerated). */
    getIdentity(identityId: string): Promise<any | null>
    /** Query DM docs; where/orderBy take the clause arrays, values base64. */
    queryDocs(
        documentType: string,
        where: any,
        orderBy: Array<[string, string]> | null,
        limit: number,
        startAfter?: string | null,
    ): Promise<any[]>
    /** Create a DM document ($createdAt set to now-ms, mobile parity). */
    createDoc(
        documentType: string,
        ownerId: string,
        properties: Record<string, unknown>,
    ): Promise<DmWriteResult>
    /** Replace a DM document (currentRevision = the stored revision). */
    replaceDoc(
        documentType: string,
        ownerId: string,
        documentId: string,
        properties: Record<string, unknown>,
        currentRevision: number,
    ): Promise<DmWriteResult>
}

/* ---------------- the disabled-flag + key-shape readers ---------------- */

/**
 * §1 (the mobile's alignment note): the disabledAt shape varies by
 * transport (bridge getters vs raw JSON vs proxy camelCase) —
 * triple-normalize: disabledAt | disabled_at | getDisabledAt().
 */
export function isDisabled(k: any): boolean {
    const raw = k.disabledAt ?? k.disabled_at ?? (typeof k.getDisabledAt === 'function' ? k.getDisabledAt() : undefined)
    if (raw === undefined || raw === null) return false
    if (typeof raw === 'bigint') return raw > 0n
    if (typeof raw === 'number') return raw > 0
    if (typeof raw === 'string') {
        const n = Number(raw)
        return raw !== '' && Number.isFinite(n) ? n > 0 : Boolean(raw)
    }
    return Boolean(raw)
}

/* ---------------- the F68h strict signing-material resolution ---------------- */

/** The honest no-signing-key error (F68h verbatim class). */
export const NO_SIGNING_KEY_ERROR =
    'No SIGNING key in this session. Messages are signed on-chain by your document-signing key (AUTH CRITICAL/HIGH). Add that key\u2019s WIF under Settings \u2192 Keys \u2014 reading works without it, sending does not.'

/**
 * Resolve the signing key + signer for the identity: every keystore WIF
 * (the Rust load_keystore entries — the desktop's keystore purpose labels
 * are NOT trusted; material truth wins) matched STRICTLY against the
 * identity's enabled AUTH CRITICAL|HIGH registered keys (hash160 for
 * ECDSA_HASH160, the compressed pub for type-0). NO fallback — an
 * ENCRYPTION-only session must NOT mis-declare an identityKey it cannot
 * sign (the F68h rule; the old keys[0] tolerance produced an opaque
 * consensus failure).
 */
async function resolveSigningMaterial(
    network: 'mainnet' | 'testnet',
    identityId: string,
): Promise<{ identityKey: any; signer: IdentitySigner }> {
    const keys = useKeyManagement()
    const held = await keys.getPrivateKeys(identityId)
    if (!held || held.length === 0) throw new Error(NO_SIGNING_KEY_ERROR)

    const sdk = await connectEvoSdk(network)
    const identity: any = await sdk.identities.fetch(identityId)
    if (!identity) throw new Error(`Identity not found: ${identityId}`)
    const rawKeys = (identity as any).publicKeys
    const registered: any[] = Array.isArray(rawKeys) ? rawKeys : Object.values(rawKeys ?? {}).flat()

    for (const entry of held) {
        if (!entry?.privateKey) continue
        const wif: string = entry.privateKey
        let privKey: any
        try {
            privKey = PrivateKey.fromWIF(wif)
        } catch {
            continue
        }
        let hashHex: string | undefined
        let compressedHex: string | undefined
        try { hashHex = String(privKey.getPublicKeyHash()).toLowerCase() } catch { /* hash160 form unavailable */ }
        try { compressedHex = Buffer.from(privKey.getPublicKey().bytes()).toString('hex') } catch { /* type-0 form unavailable */ }
        const isHash160 = (k: any) => k.keyType === 'ECDSA_HASH160' || k.keyTypeNumber === 2 || k.type === 2
        const isSecp = (k: any) => k.keyType === 'ECDSA_SECP256K1' || k.keyTypeNumber === 0 || k.type === 0
        const isAuthCritOrHigh = (k: any) =>
            (String(k.purpose).toUpperCase() === 'AUTHENTICATION' || k.purpose === 0)
                ? (String(k.securityLevel).toUpperCase() === 'CRITICAL' || k.securityLevel === 1
                    || String(k.securityLevel).toUpperCase() === 'HIGH' || k.securityLevel === 2)
                : false
        const matched = registered.find((k: any) => !isDisabled(k) && isAuthCritOrHigh(k) && (
            (isHash160(k) && hashHex !== undefined
                && (String(k.data).toLowerCase() === hashHex
                    || k.data === Buffer.from(hashHex, 'hex').toString('base64')))
            || (isSecp(k) && compressedHex !== undefined
                && (String(k.data).toLowerCase() === compressedHex
                    || k.data === Buffer.from(compressedHex, 'hex').toString('base64')))
        ))
        if (matched) {
            const signer = new IdentitySigner()
            signer.addKeyFromWif(wif)
            return { identityKey: matched, signer }
        }
    }
    throw new Error(NO_SIGNING_KEY_ERROR)
}

/* ---------------- the production adapter ---------------- */

/** Document row (the toJSON shape the service consumes: $id/$ownerId/$createdAt/$revision + base64 fields). */
function docToRow(doc: any): any {
    if (!doc) return null
    if (typeof doc.toJSON === 'function') {
        try {
            return doc.toJSON(PlatformVersion.current())
        } catch {
            try { return doc.toJSON() } catch { return doc }
        }
    }
    return doc
}

class DesktopDmIo implements DmIo {
    private network: 'mainnet' | 'testnet' = 'testnet'
    /** Signer cache per identity — the F68h resolution is stable per session. */
    private signing = new Map<string, { identityKey: any; signer: IdentitySigner }>()

    setNetwork(network: 'mainnet' | 'testnet') {
        this.network = network
        this.signing.clear()
    }

    async getIdentity(identityId: string): Promise<any | null> {
        const contract = dmContractId(this.network)
        if (!contract) return null
        try {
            const sdk = await connectEvoSdk(this.network)
            return await sdk.identities.fetch(identityId)
        } catch {
            return null
        }
    }

    async queryDocs(
        documentType: string,
        where: any,
        orderBy: Array<[string, string]> | null,
        limit: number,
        startAfter?: string | null,
    ): Promise<any[]> {
        const contract = dmContractId(this.network)
        if (!contract) return []
        const sdk = await connectEvoSdk(this.network)
        const res = await sdk.documents.query({
            dataContractId: contract,
            documentTypeName: documentType,
            ...(where ? { where } : {}),
            ...(orderBy ? { orderBy } : {}),
            limit,
            ...(startAfter ? { startAfter } : {}),
        } as any)
        const values = res instanceof Map
            ? [...res.values()]
            : Array.isArray(res) ? res : []
        return values.filter(Boolean).map(docToRow)
    }

    async createDoc(
        documentType: string,
        ownerId: string,
        properties: Record<string, unknown>,
    ): Promise<DmWriteResult> {
        const contract = dmContractId(this.network)
        if (!contract) return { success: false, error: 'DM contract not deployed on this network' }
        try {
            const sdk = await connectEvoSdk(this.network)
            const { identityKey, signer } = await this.signingFor(ownerId)
            const entropy = new Uint8Array(randomBytes(32))
            const doc = new Document({
                properties,
                documentTypeName: documentType,
                dataContractId: contract,
                ownerId,
                entropy,
            })
            /* $createdAt is CLIENT-SET (ms — the mobile parity; the raw wasm
             * does NOT auto-set it and the whole DM timeline rides ms). */
            doc.createdAt = BigInt(Date.now())
            await sdk.documents.create({ document: doc, identityKey, signer } as any)
            return { success: true, document: docToRow(doc) }
        } catch (error: any) {
            return { success: false, error: error?.message || String(error) }
        }
    }

    async replaceDoc(
        documentType: string,
        ownerId: string,
        documentId: string,
        properties: Record<string, unknown>,
        currentRevision: number,
    ): Promise<DmWriteResult> {
        const contract = dmContractId(this.network)
        if (!contract) return { success: false, error: 'DM contract not deployed on this network' }
        try {
            const sdk = await connectEvoSdk(this.network)
            const { identityKey, signer } = await this.signingFor(ownerId)
            /* The revision must be the stored + 1 (the SDK sends it as
             * given — the 5.1.1 DocumentReplaceOptions contract). */
            const doc = new Document({
                properties,
                documentTypeName: documentType,
                dataContractId: contract,
                ownerId,
                id: documentId,
                revision: BigInt(currentRevision) + 1n,
            })
            await sdk.documents.replace({ document: doc, identityKey, signer } as any)
            return { success: true, document: docToRow(doc) }
        } catch (error: any) {
            return { success: false, error: error?.message || String(error) }
        }
    }

    private async signingFor(identityId: string): Promise<{ identityKey: any; signer: IdentitySigner }> {
        const cached = this.signing.get(identityId)
        if (cached) return cached
        const resolved = await resolveSigningMaterial(this.network, identityId)
        this.signing.set(identityId, resolved)
        return resolved
    }
}

/** The production IO singleton (the service default). */
export const desktopDmIo = new DesktopDmIo()
