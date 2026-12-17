<!-- src/screens/Messages.vue -->
<template>
    <main>
        <Header title="Messages" />

        <section class="bg-surface-base font-sans text-content min-h-screen">
            <div class="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">

                <!-- No identity: the connect prompt -->
                <div v-if="dmStatus === 'no-identity'" class="max-w-lg mx-auto bg-surface-card rounded-inner border border-edge shadow-sm p-8 text-center">
                    <ChatBubbleLeftRightIcon class="size-10 mx-auto text-brand mb-4" />
                    <h3 class="text-lg font-semibold mb-2">Connect to read your messages</h3>
                    <p class="text-content-soft mb-6">Direct messages live on the Dash Platform — connect an identity to open your inbox.</p>
                    <button @click="router.push('/connect')" class="px-5 py-2.5 bg-brand-deep hover:bg-brand text-white rounded-control font-medium transition-colors">
                        Connect Identity
                    </button>
                </div>

                <!-- Resolving -->
                <div v-else-if="dmStatus === 'resolving'" class="max-w-lg mx-auto bg-surface-card rounded-inner border border-edge shadow-sm p-8 text-center">
                    <ArrowPathIcon class="size-8 mx-auto text-brand animate-spin mb-3" />
                    <p class="text-content-soft">Resolving your DM session…</p>
                </div>

                <!-- The honest missing-key states (dialogs, never toasts) -->
                <div v-else-if="dmStatus === 'no-registered-encryption-key' || dmStatus === 'no-session-encryption-key' || dmStatus === 'material-mismatch'" class="max-w-lg mx-auto bg-surface-card rounded-inner border border-edge shadow-sm p-8">
                    <div class="flex items-start gap-3 mb-4">
                        <KeyIcon class="size-8 text-amber-500 shrink-0" />
                        <div>
                            <h3 class="text-lg font-semibold mb-1">
                                {{ dmStatus === 'no-registered-encryption-key' ? 'Your identity needs an encryption key' : 'Activate Encryption Key' }}
                            </h3>
                            <p class="text-content-soft text-sm mb-2">
                                <template v-if="dmStatus === 'no-registered-encryption-key'">
                                    An identity without a registered ENCRYPTION key can neither send nor receive direct messages.
                                </template>
                                <template v-else-if="dmStatus === 'no-session-encryption-key'">
                                    This session holds no ENCRYPTION key for your identity. Add the key's WIF to read and send messages — reading history also works with a disabled key's material.
                                </template>
                                <template v-else>
                                    {{ dmStatusDetail || 'The loaded ENCRYPTION key does not match any ENCRYPTION key registered on this identity.' }}
                                </template>
                            </p>
                            <p class="text-content-soft text-xs">
                                DMs need exactly two keys in-session: the ENCRYPTION key (encrypt/decrypt) + an AUTH CRITICAL/HIGH key (signs the on-chain message document).
                            </p>
                        </div>
                    </div>
                    <div class="flex gap-3">
                        <button @click="router.push(dmStatus === 'no-registered-encryption-key' ? '/identity' : '/settings')" class="px-4 py-2 bg-brand-deep hover:bg-brand text-white rounded-control font-medium transition-colors">
                            {{ dmStatus === 'no-registered-encryption-key' ? 'Add Encryption Key' : 'Open Settings → Keys' }}
                        </button>
                        <button @click="retryContext" class="px-4 py-2 border border-edge rounded-control hover:bg-surface-raise transition-colors">Retry</button>
                    </div>
                </div>

                <!-- READY: the inbox -->
                <div v-else-if="dmStatus === 'ready'" class="flex flex-col lg:flex-row gap-6">
                    <!-- Left: conversations -->
                    <div class="lg:w-2/5 xl:w-1/3">
                        <div class="bg-surface-card rounded-inner border border-edge shadow-sm">
                            <div class="flex items-center justify-between p-4 border-b border-edge">
                                <h3 class="font-semibold flex items-center gap-2">
                                    <ChatBubbleLeftRightIcon class="size-5 text-brand" />
                                    Conversations
                                </h3>
                                <div class="flex gap-2">
                                    <button @click="showNewGroup = true" title="New Group" class="p-2 rounded-control hover:bg-surface-raise transition-colors" :class="!isTestnet && 'hidden'">
                                        <UserGroupIcon class="size-5 text-content-soft" />
                                    </button>
                                    <button @click="showNewChat = true" title="New Chat" class="p-2 rounded-control hover:bg-surface-raise transition-colors">
                                        <PlusIcon class="size-5 text-content-soft" />
                                    </button>
                                    <button @click="runPoll" title="Refresh" class="p-2 rounded-control hover:bg-surface-raise transition-colors">
                                        <ArrowPathIcon class="size-5 text-content-soft" :class="polling && 'animate-spin'" />
                                    </button>
                                </div>
                            </div>

                            <div class="p-2 text-xs text-center text-content-soft border-b border-edge" v-if="!isTestnet">
                                DMs are live on testnet only — the contract is not deployed on mainnet yet.
                            </div>

                            <div class="max-h-[32rem] overflow-y-auto">
                                <div v-if="conversations.length === 0" class="p-6 text-center text-content-soft text-sm">
                                    No conversations yet — start one with the + button.
                                </div>
                                <button
                                    v-for="conv in conversations"
                                    :key="conv.id"
                                    @click="openConversation(conv)"
                                    class="w-full text-left px-4 py-3 flex items-start gap-3 hover:bg-surface-raise transition-colors border-l-4"
                                    :class="activeId === conv.id ? 'border-brand bg-brand/5' : 'border-transparent'"
                                >
                                    <div class="size-10 rounded-full bg-surface-raise flex items-center justify-center shrink-0">
                                        <component :is="conv.isGroup ? UserGroupIcon : UserCircleIcon" class="size-6 text-content-soft" />
                                    </div>
                                    <div class="flex-1 min-w-0">
                                        <div class="flex items-center justify-between gap-2">
                                            <span class="font-medium truncate">
                                                {{ conv.isGroup ? (conv.groupName || 'Group') : shortId(conv.participantId) }}
                                            </span>
                                            <span class="text-xs text-content-soft shrink-0">{{ relTime(conv.updatedAt) }}</span>
                                        </div>
                                        <p class="text-sm text-content-soft truncate">
                                            {{ conv.lastMessage ? (conv.lastMessage.senderId === identityStore.identityId ? 'You: ' : '') + conv.lastMessage.content : 'No messages yet' }}
                                        </p>
                                    </div>
                                </button>
                            </div>
                        </div>

                        <!-- The honest-state diagnostics (never silent) -->
                        <div v-if="diagnostics.lockedStateDocCount > 0 || diagnostics.unmatchedInvitePeers.length > 0" class="mt-3 bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 rounded-inner p-4 text-sm">
                            <div class="flex items-start gap-2">
                                <ShieldExclamationIcon class="size-5 text-amber-600 shrink-0" />
                                <div class="text-amber-900 dark:text-amber-200">
                                    <p v-if="diagnostics.lockedStateDocCount > 0">
                                        {{ diagnostics.lockedStateDocCount }} on-chain state document{{ diagnostics.lockedStateDocCount > 1 ? 's are' : ' is' }} sealed under an ENCRYPTION key this session does not hold. Add that key's WIF under Settings → Keys to unlock the history it carries (a disabled key still decrypts what it created).
                                    </p>
                                    <p v-if="diagnostics.unmatchedInvitePeers.length > 0" class="mt-1">
                                        {{ diagnostics.unmatchedInvitePeers.length }} invite{{ diagnostics.unmatchedInvitePeers.length > 1 ? 's are' : ' is' }} addressed to an ENCRYPTION key you no longer hold — those threads stay unreadable until the key's WIF is added.
                                    </p>
                                </div>
                            </div>
                        </div>

                        <p class="mt-3 text-xs text-content-soft px-1">
                            Message history is stored locally on this device.
                        </p>
                    </div>

                    <!-- Right: the thread -->
                    <div class="flex-1">
                        <div v-if="!activeConversation" class="bg-surface-card rounded-inner border border-edge shadow-sm p-12 text-center text-content-soft h-full flex flex-col items-center justify-center gap-3">
                            <ChatBubbleLeftRightIcon class="size-12 text-content-soft/40" />
                            <p>Select a conversation to open the thread.</p>
                        </div>

                        <div v-else class="bg-surface-card rounded-inner border border-edge shadow-sm flex flex-col h-[36rem]">
                            <!-- Thread header -->
                            <div class="p-4 border-b border-edge flex items-center gap-3">
                                <component :is="activeConversation.isGroup ? UserGroupIcon : UserCircleIcon" class="size-6 text-brand" />
                                <div class="min-w-0">
                                    <h3 class="font-semibold truncate">
                                        {{ activeConversation.isGroup ? (activeConversation.groupName || 'Group') : shortId(activeConversation.participantId) }}
                                    </h3>
                                    <p class="text-xs text-content-soft truncate font-mono">
                                        {{ activeConversation.isGroup ? (activeConversation.memberIds?.length ?? 0) + 1 + ' members' : activeConversation.participantId }}
                                    </p>
                                </div>
                            </div>

                            <!-- §4: the PERMANENT disabled-key banner (slim amber strip, never dismissible) -->
                            <div v-if="keyBanner" class="flex items-center gap-2 px-4 py-1.5 bg-amber-100 dark:bg-amber-950/50 border-b border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-sm font-medium">
                                <KeyIcon class="size-4 shrink-0" />
                                <span>{{ keyBanner }}</span>
                            </div>

                            <!-- Messages: chronological, oldest top -->
                            <div ref="threadScroll" class="flex-1 overflow-y-auto p-4 flex flex-col gap-2.5">
                                <div
                                    v-for="msg in thread"
                                    :key="msg.id"
                                    class="max-w-[75%] px-4 py-2.5 rounded-2xl text-sm whitespace-pre-wrap break-words"
                                    :class="msg.senderId === identityStore.identityId
                                        ? 'self-end bg-brand-deep text-white rounded-br-md'
                                        : 'self-start bg-surface-raise text-content rounded-bl-md'"
                                >
                                    {{ msg.content }}
                                </div>
                                <p v-if="thread.length === 0" class="self-center text-content-soft text-sm">No messages yet — say hello.</p>
                            </div>

                            <!-- Composer -->
                            <form @submit.prevent="handleSend" class="p-3 border-t border-edge flex gap-2">
                                <input
                                    v-model="draft"
                                    type="text"
                                    :placeholder="activeConversation.isGroup ? 'Message the group…' : 'Write a message…'"
                                    :disabled="sending"
                                    class="flex-1 bg-surface-raise border border-edge rounded-control px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
                                />
                                <button
                                    type="submit"
                                    :disabled="!draft.trim() || sending"
                                    class="px-4 py-2.5 bg-brand-deep hover:bg-brand text-white rounded-control transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                >
                                    <PaperAirplaneIcon class="size-5" />
                                </button>
                            </form>
                        </div>
                    </div>
                </div>
            </div>
        </section>

        <!-- New Chat modal -->
        <div v-if="showNewChat" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" @keydown.esc="showNewChat = false">
            <div class="bg-surface-card rounded-inner border border-edge shadow-xl w-full max-w-md p-6" @click.stop>
                <h3 class="font-semibold text-lg mb-1">New Chat</h3>
                <p class="text-content-soft text-sm mb-4">A DPNS username or a raw identity id.</p>
                <input
                    v-model="newChatInput"
                    type="text"
                    placeholder="e.g. newmoneyhoney69 or an identity id"
                    class="w-full bg-surface-raise border border-edge rounded-control px-4 py-2.5 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-brand/40"
                    @keydown.enter.prevent="handleStartChat"
                />
                <p v-if="newChatError" class="text-sm text-red-500 mb-3">{{ newChatError }}</p>
                <div class="flex justify-end gap-2">
                    <button @click="showNewChat = false" class="px-4 py-2 border border-edge rounded-control hover:bg-surface-raise transition-colors">Cancel</button>
                    <button @click="handleStartChat" :disabled="!newChatInput.trim() || resolvingRecipient" class="px-4 py-2 bg-brand-deep hover:bg-brand text-white rounded-control font-medium transition-colors disabled:opacity-40">
                        {{ resolvingRecipient ? 'Resolving…' : 'Start Chat' }}
                    </button>
                </div>
            </div>
        </div>

        <!-- New Group modal -->
        <div v-if="showNewGroup" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" @keydown.esc="showNewGroup = false">
            <div class="bg-surface-card rounded-inner border border-edge shadow-xl w-full max-w-md p-6" @click.stop>
                <h3 class="font-semibold text-lg mb-1">New Group</h3>
                <p class="text-content-soft text-sm mb-4">Each member needs a registered ENCRYPTION key.</p>
                <input
                    v-model="newGroupName"
                    type="text"
                    placeholder="Group name"
                    class="w-full bg-surface-raise border border-edge rounded-control px-4 py-2.5 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-brand/40"
                />
                <textarea
                    v-model="newGroupMembers"
                    rows="3"
                    placeholder="Member identity ids, one per line"
                    class="w-full bg-surface-raise border border-edge rounded-control px-4 py-2.5 text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-brand/40"
                />
                <p v-if="newGroupError" class="text-sm text-red-500 mb-3">{{ newGroupError }}</p>
                <div class="flex justify-end gap-2">
                    <button @click="showNewGroup = false" class="px-4 py-2 border border-edge rounded-control hover:bg-surface-raise transition-colors">Cancel</button>
                    <button @click="handleCreateGroup" :disabled="!newGroupName.trim() || creatingGroup" class="px-4 py-2 bg-brand-deep hover:bg-brand text-white rounded-control font-medium transition-colors disabled:opacity-40">
                        {{ creatingGroup ? 'Creating…' : 'Create Group' }}
                    </button>
                </div>
            </div>
        </div>

        <!-- THEIR key is missing: the honest peer dialog (View Identity + Close) -->
        <div v-if="peerWithoutKey" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div class="bg-surface-card rounded-inner border border-edge shadow-xl w-full max-w-md p-6" @click.stop>
                <div class="flex items-start gap-3">
                    <ShieldExclamationIcon class="size-8 text-amber-500 shrink-0" />
                    <div>
                        <h3 class="font-semibold text-lg mb-2">No ENCRYPTION key on that identity</h3>
                        <p class="text-content-soft text-sm mb-1">
                            You CANNOT communicate with this identity until an ENCRYPTION key is added to it — only that identity's owner can add the key.
                        </p>
                        <p class="text-xs text-content-soft font-mono break-all mb-4">{{ peerWithoutKey }}</p>
                    </div>
                </div>
                <div class="flex justify-end gap-2">
                    <button @click="peerWithoutKey = null" class="px-4 py-2 border border-edge rounded-control hover:bg-surface-raise transition-colors">Close</button>
                    <button @click="viewPeerIdentity" class="px-4 py-2 bg-brand-deep hover:bg-brand text-white rounded-control font-medium transition-colors">View Identity</button>
                </div>
            </div>
        </div>

        <!-- F68h: the no-signing-key dialog (reads work; the reply's document
             write is signed by the AUTH CRITICAL/HIGH key — a different key) -->
        <div v-if="missingSigningKey" class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div class="bg-surface-card rounded-inner border border-edge shadow-xl w-full max-w-md p-6" @click.stop>
                <div class="flex items-start gap-3">
                    <KeyIcon class="size-8 text-amber-500 shrink-0" />
                    <div>
                        <h3 class="font-semibold text-lg mb-2">No signing key in this session</h3>
                        <p class="text-content-soft text-sm mb-4">
                            This thread reads with your ENCRYPTION key, but sending is signed on-chain by your document-signing key (AUTH CRITICAL/HIGH) — a key this session does not hold. Add that key's WIF under Settings → Keys; no reconnect needed.
                        </p>
                    </div>
                </div>
                <div class="flex justify-end gap-2">
                    <button @click="missingSigningKey = false" class="px-4 py-2 border border-edge rounded-control hover:bg-surface-raise transition-colors">Close</button>
                    <button @click="router.push('/settings'); missingSigningKey = false" class="px-4 py-2 bg-brand-deep hover:bg-brand text-white rounded-control font-medium transition-colors">Open Settings → Keys</button>
                </div>
            </div>
        </div>
    </main>
</template>

<script lang="ts" setup>
import { ref, computed, onMounted, onUnmounted, nextTick } from 'vue'
import { useRouter } from 'vue-router'
import {
    ArrowPathIcon,
    ChatBubbleLeftRightIcon,
    KeyIcon,
    PaperAirplaneIcon,
    PlusIcon,
    ShieldExclamationIcon,
    UserCircleIcon,
    UserGroupIcon,
} from '@heroicons/vue/24/solid'
import Header from '@/components/Header.vue'
import { useIdentityStore } from '@/stores/identity'
import { useNetwork } from '@/composables/useNetwork'
import { useDm } from '@/composables/useDm'
import type { DmConversation, DmMessage } from '@/services/dm/dm-service'

/* Initialize stores + the DM wiring. */
const router = useRouter()
const identityStore = useIdentityStore()
const { network } = useNetwork()
const { dmService, dmStatus, dmStatusDetail, ensureDmContext, pollDm, resolveRecipientInput } = useDm()

const isTestnet = computed(() => network.value !== 'mainnet')

/* Inbox state. */
const conversations = ref<DmConversation[]>([])
const activeId = ref<string | null>(null)
const thread = ref<DmMessage[]>([])
const draft = ref('')
const polling = ref(false)
const sending = ref(false)
const keyBanner = ref<string | null>(null)

/* Modals + dialogs. */
const showNewChat = ref(false)
const newChatInput = ref('')
const newChatError = ref<string | null>(null)
const resolvingRecipient = ref(false)
const showNewGroup = ref(false)
const newGroupName = ref('')
const newGroupMembers = ref('')
const newGroupError = ref<string | null>(null)
const creatingGroup = ref(false)
const peerWithoutKey = ref<string | null>(null)
const missingSigningKey = ref(false)

const threadScroll = ref<HTMLElement | null>(null)
const activeConversation = computed(() => conversations.value.find((c) => c.id === activeId.value) ?? null)
const diagnostics = computed(() => dmService.diagnostics)

const shortId = (id: string) => `${id.slice(0, 8)}…${id.slice(-4)}`

const relTime = (ms: number): string => {
    if (!ms) return ''
    const diff = Date.now() - ms
    if (diff < 60_000) return 'now'
    if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m`
    if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h`
    return new Date(ms).toLocaleDateString()
}

/* ---------------- the poll loop ---------------- */

async function runPoll(): Promise<void> {
    if (dmStatus.value !== 'ready') return
    polling.value = true
    try {
        await pollDm()
        conversations.value = await dmService.getConversations()
        if (activeId.value) {
            thread.value = await dmService.getMessages(activeId.value)
            await refreshBanner()
            await nextTick()
            if (threadScroll.value) threadScroll.value.scrollTop = threadScroll.value.scrollHeight
        }
    } catch { /* the poll logs internally */ } finally {
        polling.value = false
    }
}

/* §4: the banner text follows the ACTIVE thread (its pair may differ
 * from the peer's other thread post-supersede — conversation-scoped). */
async function refreshBanner(): Promise<void> {
    const conv = activeConversation.value
    if (!conv || conv.isGroup || dmStatus.value !== 'ready') {
        keyBanner.value = null
        return
    }
    const st = await dmService.threadKeyStatus(conv.participantId, conv.id)
    if (!st || (!st.myDisabled && !st.peerDisabled)) {
        keyBanner.value = null
        return
    }
    const label = `Identity ${conv.participantId.slice(0, 10)}…`
    keyBanner.value = st.myDisabled && st.peerDisabled
        ? 'Disabled keys — both'
        : st.peerDisabled
            ? `${label} has a DISABLED Key`
            : 'Disabled key — yours'
}

/* ---------------- actions ---------------- */

async function openConversation(conv: DmConversation): Promise<void> {
    activeId.value = conv.id
    thread.value = await dmService.getMessages(conv.id)
    keyBanner.value = null
    await refreshBanner()
    await dmService.markAsRead(conv.id)
    await nextTick()
    if (threadScroll.value) threadScroll.value.scrollTop = threadScroll.value.scrollHeight
    void runPoll()
}

async function handleSend(): Promise<void> {
    const conv = activeConversation.value
    if (!conv || !draft.value.trim()) return
    const content = draft.value.trim()
    draft.value = ''
    sending.value = true
    try {
        if (conv.isGroup) {
            await dmService.sendGroupMessage(conv.id, content)
        } else {
            /* §5.3: the ACTIVE-THREAD send rides the thread's OWN pair — a
             * reply in a superseded (banner-marked) thread stays on the
             * old pair; the new-chat path is the supersede-aware one. */
            await dmService.sendMessageInConversation(conv.id, content)
        }
        await runPoll()
    } catch (e: any) {
        const message = e?.message || String(e)
        if (/no ENCRYPTION key/i.test(message)) {
            /* The peer's key went missing (disabled/re-registered mid-flight). */
            peerWithoutKey.value = conv.participantId
        } else if (/No SIGNING key|No active ENCRYPTION key in this session/i.test(message)) {
            /* F68h: this session holds the ENCRYPTION key (the thread
             * reads) but not the AUTH CRITICAL/HIGH signing key — the
             * honest persistent dialog, never a bare toast. */
            missingSigningKey.value = true
        } else {
            newChatError.value = message
        }
    } finally {
        sending.value = false
    }
}

async function handleStartChat(): Promise<void> {
    if (!newChatInput.value.trim()) return
    resolvingRecipient.value = true
    newChatError.value = null
    try {
        const identityId = await resolveRecipientInput(newChatInput.value)
        if (!identityId) {
            newChatError.value = 'No identity found for that name or id.'
            return
        }
        try {
            const { conversationId } = await dmService.getOrCreateConversation(identityId)
            showNewChat.value = false
            newChatInput.value = ''
            await runPoll()
            const conv = conversations.value.find((c) => c.id === conversationId)
            if (conv) await openConversation(conv)
        } catch (e: any) {
            const message = e?.message || String(e)
            if (/no ACTIVE ENCRYPTION key|no ENCRYPTION key/i.test(message)) {
                peerWithoutKey.value = identityId
                showNewChat.value = false
            } else {
                newChatError.value = message
            }
        }
    } finally {
        resolvingRecipient.value = false
    }
}

async function handleCreateGroup(): Promise<void> {
    const name = newGroupName.value.trim()
    if (!name) return
    const members = newGroupMembers.value
        .split('\n')
        .map((line) => line.trim().replace(/^@/, ''))
        .filter((line) => line.length > 0)
    creatingGroup.value = true
    newGroupError.value = null
    try {
        const gid = await dmService.createGroup(name, members)
        showNewGroup.value = false
        newGroupName.value = ''
        newGroupMembers.value = ''
        await runPoll()
        const conv = conversations.value.find((c) => c.id === gid)
        if (conv) await openConversation(conv)
    } catch (e: any) {
        newGroupError.value = e?.message || String(e)
    } finally {
        creatingGroup.value = false
    }
}

function viewPeerIdentity(): void {
    const peer = peerWithoutKey.value
    peerWithoutKey.value = null
    if (peer) window.open(`https://testnet.platform-explorer.com/identity/${peer}`, '_blank')
}

async function retryContext(): Promise<void> {
    await ensureDmContext()
    await runPoll()
}

/* ---------------- lifecycle ---------------- */

let pollTimer: ReturnType<typeof setInterval> | null = null

onMounted(async () => {
    await ensureDmContext()
    if (dmStatus.value === 'ready') {
        await runPoll()
        pollTimer = setInterval(() => { void runPoll() }, 15_000)
    }
})

onUnmounted(() => {
    if (pollTimer) clearInterval(pollTimer)
})
</script>
