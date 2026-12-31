/**
 * The chats as the chat sees them: the list and everything that changes it. The browser always has a
 * copy. With the account connected they're also there, and another device shows the same list.
 * The account decides what exists and merges what it gets turn by turn: no device overwrites another.
 * Dependencies come from outside, so the rules are tested without a browser or server.
 */
import { ref, type Ref } from 'vue'
import type { ChatHead, ChatRecord, ChatStore } from './chat-db'
import { UNDO_WINDOW_MS, forgetAccountChats, sweepImages } from './chat-db'
import { imageIds, isImageData, type ChatPicture } from './images'
import {
  MAX_CHATS,
  blankChat,
  byActivity,
  cleanTitle,
  isExpired,
  mergeChats,
  newChatId,
  readChat,
  summaryOf,
  toStored,
  type AssistantChat,
  type ChatSummary,
} from './chats'

export interface RemoteSummary extends ChatSummary {
  rev: number
}

/** The account side. `owner` travels along so a request never lands in another account. */
export interface ChatApi {
  list(owner: string): Promise<RemoteSummary[]>
  get(owner: string, id: string): Promise<{ chat: unknown, rev: number } | null>
  /** `goneAt`: it was deleted then from another device, or is older than everything the account keeps. */
  put(
    owner: string,
    chat: AssistantChat
  ): Promise<{ goneAt: number } | { rev: number, chat?: unknown }>
  remove(owner: string, id: string): Promise<unknown>
  /** False if the confirmation expired while waiting for the session token. */
  clear(owner: string, canSend: () => boolean): Promise<boolean>
  image(owner: string, id: string): Promise<string | null>
  putImage(owner: string, id: string, data: string): Promise<unknown>
}

export interface AssistantChatsOptions {
  store: ChatStore
  api: ChatApi
  now?: () => number
  /** Another tab has to look again. */
  announce?: () => void
}

export interface RemovedChat {
  undo: () => Promise<void>
  commit: () => Promise<void>
}

export type ChatHome = 'account' | 'browser' | 'nowhere'

export function createAssistantChats({
  store,
  api,
  now = Date.now,
  announce = () => {},
}: AssistantChatsOptions) {
  const chats: Ref<ChatSummary[]> = ref([])
  /** Where a chat goes when saved: the line below the list says it. */
  const homeOf = (uid: string): ChatHome =>
    uid ? 'account' : store.persistent ? 'browser' : 'nowhere'
  const home: Ref<ChatHome> = ref(homeOf(''))
  let owner = ''
  /** Leaving and returning to the same account cancels its earlier confirmations too. */
  let session = 0
  /** False until the session is known: until then nobody's account is shown. */
  let settled = false
  /** What the account last listed: chats from another device, before opening them here. */
  let remote = new Map<string, RemoteSummary>()
  const pictures = new Map<string, string>()
  const onDisk = new Set<string>()
  /** This browser had no room for an image and there's no account to keep it. */
  const noRoom = ref(false)

  const withChat = (
    record: ChatRecord,
    chat: AssistantChat,
    rest: Partial<ChatRecord>,
  ): ChatRecord => ({
    ...record,
    ...rest,
    chat,
    summary: summaryOf(chat),
    images: imageIds(chat),
  })

  const listed = (head: ChatHead) => head.owner === owner && !head.deletedAt

  async function refresh() {
    const started = session
    const heads = await store.heads().catch(() => [] as ChatHead[])
    if (session !== started) return
    const rows = new Map<string, ChatSummary>()
    const hidden = new Set(heads.filter(head => head.deletedAt).map(head => head.id))
    for (const [id, row] of remote) if (!hidden.has(id)) rows.set(id, summaryOf(row))
    for (const head of heads) {
      if (!listed(head)) continue
      const theirs = remote.get(head.id)
      if (!theirs || head.dirty || head.rev === theirs.rev) rows.set(head.id, head.summary)
    }
    chats.value = [...rows.values()].sort(byActivity)
  }
  async function changed() {
    await refresh()
    announce()
  }

  /** Old chats go away on their own, and so do those over the limit. */
  async function prune() {
    const heads = await store.heads()
    const live = heads.filter(listed).sort((a, b) => byActivity(a.summary, b.summary))
    const extra = new Set(live.slice(MAX_CHATS).map(head => head.id))
    for (const head of heads)
      if (
        isExpired({ updatedAt: head.deletedAt ?? head.summary.updatedAt }, now())
        || extra.has(head.id)
      )
        await store.update(head.id, () => null)
    await sweepImages(store, now())
  }

  /** They reach disk after the chat that names them: a full disk only loses the image. */
  async function saveImages(chat: AssistantChat) {
    for (const id of imageIds(chat)) {
      const data = pictures.get(id)
      if (!data || onDisk.has(id)) continue
      try {
        await store.putImage(id, data)
        onDisk.add(id)
      }
      catch {
        noRoom.value = !owner
      }
    }
  }

  /** Sends the ones the account doesn't have. Returns the ones it has. */
  async function pushImages(account: string, chat: AssistantChat, already: string[] = []) {
    const sent = new Set(already)
    for (const id of imageIds(chat)) {
      if (sent.has(id)) continue
      const data = pictures.get(id) ?? (await store.image(id).catch(() => undefined))
      if (!data) continue
      if (owner !== account) break
      await api.putImage(account, id, data).catch((error) => {
        if (![400, 404, 413].includes(error?.statusCode)) throw error
      })
      sent.add(id)
    }
    return [...sent]
  }

  /** An image's bytes: from this visit, from disk or from the account. `null` if nobody has it. */
  async function image(id: string): Promise<string | null> {
    const mine = pictures.get(id) ?? (await store.image(id).catch(() => undefined))
    if (isImageData(mine)) {
      pictures.set(id, mine)
      return mine
    }
    const account = owner
    const theirs = account ? await api.image(account, id).catch(() => null) : null
    if (owner !== account || !isImageData(theirs)) return null
    pictures.set(id, theirs)
    await store.putImage(id, theirs).then(
      () => onDisk.add(id),
      () => {},
    )
    return theirs
  }

  function attach(added: ChatPicture[]) {
    for (const { id, data } of added) pictures.set(id, data)
  }

  /**
   * What was asked after another device deleted the chat continues in a new one: the deleted part doesn't
   * come back and whoever kept writing loses nothing.
   */
  const afterDeletion = (chat: AssistantChat, deletedAt: number): AssistantChat | null => {
    const turns = chat.turns.filter(turn => turn.at > deletedAt)
    if (!turns.length) return null
    return { ...chat, id: newChatId(), title: '', renamedAt: 0, createdAt: deletedAt, turns }
  }

  /** Sends a chat and saves what came back. Returns its id, which changes if it was deleted; '' if it's gone. */
  async function push(id: string): Promise<string> {
    const account = owner
    const sent = await store.get(id)
    if (!account || !sent?.chat || sent.owner !== account || !sent.dirty) return id
    const answer = await api.put(account, sent.chat)
    if (owner !== account) return id
    if ('goneAt' in answer) {
      await store.update(id, () => null)
      remote.delete(id)
      const rest = afterDeletion(sent.chat, answer.goneAt)
      return (rest && (await save(rest))?.id) || ''
    }
    const merged = answer.chat ? readChat(answer.chat, now()) : null
    const sentImages = await pushImages(account, sent.chat, sent.sentImages).catch(() => null)
    if (owner !== account) return id
    const saved = await store.update(id, (current) => {
      if (!current?.chat || current.deletedAt) return undefined
      const chat = merged ? mergeChats(current.chat, merged) : current.chat
      const behind
        = current.summary.updatedAt !== sent.summary.updatedAt
          || current.summary.renamedAt !== sent.summary.renamedAt
      return withChat(current, chat, {
        rev: answer.rev,
        dirty: behind || !sentImages,
        ...(sentImages ? { sentImages } : {}),
      })
    })
    if (saved) remote.set(id, { ...saved.summary, rev: answer.rev })
    return id
  }

  /**
   * One conversation with the account at a time. A chat uploaded while the list is in transit would be missing
   * from it and look deleted from another device.
   */
  let line: Promise<unknown> = Promise.resolve()
  function inLine<T>(task: () => Promise<T>): Promise<T> {
    const turn = line.then(task)
    line = turn.catch(() => {})
    return turn
  }

  /**
   * A chat the account rejects doesn't stop the ones after it: it stays pending in this browser. Without
   * connection, session or quota they'd all fail, and the round ends.
   */
  function skipRefused(error: { statusCode?: number }) {
    if (!error?.statusCode || [401, 403, 429].includes(error.statusCode)) throw error
  }

  /** Evens up this browser with the account. A failure changes nothing: the next round starts from zero. */
  const sync = () => inLine(level)
  async function level() {
    const account = owner
    if (!account) return
    const rows = await api.list(account)
    if (owner !== account) return
    remote = new Map(rows.map(row => [row.id, row]))
    for (const head of await store.heads()) {
      if (head.owner !== account) continue
      if (head.deletedAt) {
        if (now() - head.deletedAt < UNDO_WINDOW_MS) continue
        if (remote.has(head.id)) await api.remove(account, head.id)
        remote.delete(head.id)
        await store.update(head.id, () => null)
      }
      else if (head.dirty) await push(head.id).catch(skipRefused)
      // It may have received a question while the earlier ones uploaded: that version stays.
      else if (!remote.has(head.id)) await store.update(head.id, current => current?.dirty ? undefined : null)
      if (owner !== account) return
    }
    await sweepImages(store, now())
    await changed()
  }

  /**
   * On connect, what was asked here is added to the account. On disconnect, the account's chats leave
   * this browser.
   */
  async function setOwner(uid: string) {
    if (settled && owner === uid) return
    settled = true
    if (uid !== owner) {
      session++
      chats.value = []
    }
    if (owner) pictures.clear()
    owner = uid
    remote = new Map()
    home.value = homeOf(uid)
    noRoom.value = false
    await forgetAccountChats(store, uid)
    if (uid)
      for (const head of await store.heads())
        if (!head.owner && owner === uid)
          await store.update(head.id, current =>
            !current || current.deletedAt
              ? null
              : { ...current, owner: uid, rev: 0, dirty: true, sentImages: [] },
          )
    await prune()
    await changed()
    await sync().catch(() => {})
  }

  /** The chat, fetched from the account when it isn't here or is outdated. */
  async function open(id: string): Promise<AssistantChat | null> {
    const mine = await store.get(id).catch(() => undefined)
    if (mine && !listed(mine)) return null
    let latest = mine?.chat
    const theirs = remote.get(id)
    if (owner && theirs && theirs.rev !== mine?.rev) {
      const account = owner
      const answer = await api.get(account, id).catch((error) => {
        if (latest) return null
        throw error
      })
      const chat = answer && readChat(answer.chat, now())
      if (owner !== account) return null
      if (chat) {
        latest = latest ? mergeChats(latest, chat) : chat
        await store
          .update(id, (current) => {
            if (current?.deletedAt) return undefined
            const merged = current?.chat ? mergeChats(current.chat, chat) : chat
            const head = { id, owner: account, rev: 0, dirty: false, summary: summaryOf(merged) }
            return withChat(current ?? head, merged, { rev: answer.rev })
          })
          .catch(() => {})
      }
    }
    return latest ? readChat(latest, now()) : null
  }

  /**
   * Saves the on-screen chat together with whatever another tab has written. One deleted in the meantime
   * doesn't revive: what was asked afterward continues in a new one.
   */
  async function save(chat: AssistantChat): Promise<AssistantChat | null> {
    const mine = toStored(chat, now())
    if (!mine) return null
    let deletedAt = 0
    let saved: ChatRecord | undefined
    try {
      saved = await store.update(mine.id, (current) => {
        deletedAt = current?.deletedAt ?? 0
        if (deletedAt) return undefined
        const merged = current?.chat ? mergeChats(current.chat, mine) : mine
        const head = { id: mine.id, owner, rev: 0, dirty: true, summary: summaryOf(merged) }
        return withChat(current ?? head, merged, { dirty: true })
      })
    }
    catch {
      const kept = owner ? await api.put(owner, mine).catch(() => null) : null
      if (kept) await pushImages(owner, mine).catch(() => {})
      home.value = kept ? 'account' : 'nowhere'
      return mine
    }
    if (deletedAt) {
      const rest = afterDeletion(mine, deletedAt)
      return rest && save(rest)
    }
    home.value = homeOf(owner)
    if (saved?.chat) await saveImages(saved.chat)
    await prune()
    await changed()
    return saved?.chat ?? null
  }

  async function upload(id: string): Promise<string> {
    if (!owner) return id
    const kept = await inLine(() => push(id)).catch(() => id)
    await changed()
    return kept
  }

  async function rename(id: string, name: string) {
    const title = cleanTitle(name)
    if (!title || !(await open(id))) return
    await store.update(id, current =>
      current?.chat
        ? withChat(current, { ...current.chat, title, renamedAt: now() }, { dirty: true })
        : undefined,
    )
    await changed()
    await upload(id)
  }

  /** It leaves here right away, and the account when the notice with "Undo" closes. */
  async function remove(id: string): Promise<RemovedChat> {
    const account = owner
    const row = chats.value.find(item => item.id === id)
    let before: ChatRecord | undefined
    await store.update(id, (current) => {
      before = current
      return {
        id,
        owner: account,
        rev: current?.rev ?? 0,
        dirty: true,
        deletedAt: now(),
        images: current?.images,
        summary: { ...(row ?? current?.summary ?? blankChat(now(), id)), title: '' },
      }
    })
    await changed()
    return {
      async undo() {
        await store.update(id, () => before ?? null)
        await changed()
      },
      async commit() {
        await store.update(id, current =>
          current?.deletedAt ? { ...current, images: [] } : undefined,
        )
        await sweepImages(store, now())
        if (!account || owner !== account) return
        await inLine(() => api.remove(account, id))
        remote.delete(id)
        await store.update(id, current => (current?.deletedAt ? null : undefined))
      },
    }
  }

  function clear(account: string) {
    const confirmed = session
    const current = () => owner === account && session === confirmed
    const targets = new Set(chats.value.map(row => row.id))
    // The account endpoint clears everything. A sync ahead of us may have added another chat.
    const canSend = () => current() && chats.value.length === targets.size && chats.value.every(row => targets.has(row.id))
    async function erase() {
      if (account && (!canSend() || !(await api.clear(account, canSend)))) return false
      if (!current()) return false
      remote = new Map()
      // Only the conversations on screen at confirmation. A later chat can already be on disk.
      const removedImages = new Set<string>()
      for (const id of targets) {
        if (!current()) return false
        await store.update(id, (record) => {
          if (!current() || record?.owner !== account || record.deletedAt) return undefined
          for (const image of record.images ?? []) removedImages.add(image)
          const { chat: _, ...saved } = record
          return { ...saved, dirty: true, deletedAt: now(), images: [] }
        })
      }
      if (!current()) return false
      for (const image of removedImages) pictures.delete(image)
      await sweepImages(store, now())
      if (!current()) return false
      await changed()
      return current()
    }
    return account ? inLine(erase) : erase()
  }

  return {
    chats,
    home,
    noRoom,
    refresh,
    sync,
    setOwner,
    open,
    save,
    upload,
    rename,
    remove,
    clear,
    attach,
    image,
  }
}

export type AssistantChats = ReturnType<typeof createAssistantChats>
