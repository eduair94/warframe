/**
 * Where the chats live in this browser: IndexedDB, because one can weigh up to half a megabyte and
 * localStorage gives five to the whole site.
 * Any access can fail (private mode, full disk, blocked data). The chat never depends on
 * this: with no database it keeps them in memory and `persistent` says so.
 */
import type { AssistantChat, ChatSummary } from './chats'
import { keptImages } from './images'

/** What the list needs, without reading every chat. */
export interface ChatHead {
  id: string
  /** The owning account; '' for a chat of whoever uses this browser. */
  owner: string
  /** The account revision this copy was last even with; 0 if it never was. */
  rev: number
  /** Something here hasn't reached the account yet. */
  dirty: boolean
  /** Deleted here. It stays without its text until the account knows, so another tab doesn't revive it. */
  deletedAt?: number
  summary: ChatSummary
  images?: string[]
  /** The images the account already has. */
  sentImages?: string[]
}

export interface ChatRecord extends ChatHead {
  chat?: AssistantChat
}

export interface ChatStore {
  readonly persistent: boolean
  heads(): Promise<ChatHead[]>
  get(id: string): Promise<ChatRecord | undefined>
  /**
   * Reads, changes and writes a chat in one step: two tabs never overwrite each other. `change` returns the
   * new record, `null` to delete it or `undefined` to leave it as is.
   */
  update(
    id: string,
    change: (current: ChatRecord | undefined) => ChatRecord | null | undefined
  ): Promise<ChatRecord | undefined>
  image(id: string): Promise<string | undefined>
  putImage(id: string, data: string): Promise<void>
  /** Deletes every image that isn't one of these. */
  sweepImages(kept: ReadonlySet<string>): Promise<void>
}

/** Longer than the notice with "Undo". */
export const UNDO_WINDOW_MS = 15_000

/** Deletes images that no chat names. A deleted chat still names them while it can be undone. */
export async function sweepImages(store: ChatStore, now = Date.now()): Promise<void> {
  const live = (await store.heads()).filter(
    head => !head.deletedAt || now - head.deletedAt < UNDO_WINDOW_MS,
  )
  const kept = keptImages(
    live.map(head => ({ images: head.images, usedAt: head.summary.updatedAt })),
  )
  await store.sweepImages(kept).catch(() => {})
}

export function memoryChatStore(): ChatStore {
  const records = new Map<string, ChatRecord>()
  const images = new Map<string, string>()
  const copy = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)))
  return {
    persistent: false,
    heads: async () => [...records.values()].map(({ chat: _, ...head }) => copy(head)),
    get: async id => copy(records.get(id)),
    async update(id, change) {
      const next = change(copy(records.get(id)))
      if (next === null) records.delete(id)
      else if (next) records.set(id, copy(next))
      return copy(records.get(id))
    },
    image: async id => images.get(id),
    async putImage(id, data) {
      images.set(id, data)
    },
    async sweepImages(kept) {
      for (const id of images.keys()) if (!kept.has(id)) images.delete(id)
    },
  }
}

/** Bump it together with a migration in `onupgradeneeded`. An old tab closes on its own. */
const DB_VERSION = 1
const HEADS = 'heads'
const BODIES = 'bodies'
const IMAGES = 'images'
/** Safari sometimes leaves an open request unanswered: the chat doesn't wait for it. */
const OPEN_TIMEOUT_MS = 4_000

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

function openDb(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('IndexedDB did not open')), OPEN_TIMEOUT_MS)
    const request = indexedDB.open(name, DB_VERSION)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(HEADS, { keyPath: 'id' })
      request.result.createObjectStore(BODIES, { keyPath: 'id' })
      request.result.createObjectStore(IMAGES)
    }
    request.onsuccess = () => {
      clearTimeout(timer)
      resolve(request.result)
    }
    request.onerror = () => {
      clearTimeout(timer)
      reject(request.error)
    }
  })
}

/** The browser's database, or memory when there's no database. */
export async function openChatStore(name: string): Promise<ChatStore> {
  let db: IDBDatabase | null
  try {
    db = await openDb(name)
  }
  catch {
    return memoryChatStore()
  }
  const connection = async () => {
    if (db) return db
    db = await openDb(name)
    return watched(db)
  }
  const watched = (opened: IDBDatabase) => {
    opened.onversionchange = () => {
      opened.close()
      db = null
    }
    opened.onclose = () => {
      db = null
    }
    return opened
  }
  watched(db)

  /** A change is done once it reaches disk: a full disk fails when the transaction closes. */
  const committed = (tx: IDBTransaction) =>
    new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
    })

  return {
    persistent: true,
    async heads() {
      const tx = (await connection()).transaction(HEADS)
      return done<ChatHead[]>(tx.objectStore(HEADS).getAll())
    },
    async get(id) {
      const tx = (await connection()).transaction([HEADS, BODIES])
      const [head, body] = await Promise.all([
        done<ChatHead | undefined>(tx.objectStore(HEADS).get(id)),
        done<AssistantChat | undefined>(tx.objectStore(BODIES).get(id)),
      ])
      return head && { ...head, chat: body }
    },
    async update(id, change) {
      const tx = (await connection()).transaction([HEADS, BODIES], 'readwrite')
      const heads = tx.objectStore(HEADS)
      const bodies = tx.objectStore(BODIES)
      const head = heads.get(id)
      const body = bodies.get(id)
      let result: ChatRecord | undefined
      body.onsuccess = () => {
        const current: ChatRecord | undefined = head.result && {
          ...head.result,
          chat: body.result,
        }
        const next = change(current)
        result = next === undefined ? current : (next ?? undefined)
        if (next === undefined) return
        if (next === null) {
          heads.delete(id)
          bodies.delete(id)
          return
        }
        const { chat, ...rest } = next
        heads.put(rest)
        if (chat) bodies.put(chat)
        else bodies.delete(id)
      }
      await committed(tx)
      return result
    },
    async image(id) {
      const tx = (await connection()).transaction(IMAGES)
      return done<string | undefined>(tx.objectStore(IMAGES).get(id))
    },
    async putImage(id, data) {
      const tx = (await connection()).transaction(IMAGES, 'readwrite')
      tx.objectStore(IMAGES).put(data, id)
      await committed(tx)
    },
    async sweepImages(kept) {
      const tx = (await connection()).transaction(IMAGES, 'readwrite')
      const images = tx.objectStore(IMAGES)
      const keys = images.getAllKeys()
      keys.onsuccess = () => {
        for (const id of keys.result) if (!kept.has(String(id))) images.delete(id)
      }
      await committed(tx)
    },
  }
}

/**
 * On sign out, this browser forgets the account's chats. One that never reached the account stays,
 * hidden, until the same person returns: deleting it would lose the only copy.
 */
export async function forgetAccountChats(store: ChatStore, keep = ''): Promise<void> {
  for (const head of await store.heads())
    if (head.owner && head.owner !== keep)
      await store.update(head.id, current => (current?.dirty ? undefined : null))
  await sweepImages(store)
}
