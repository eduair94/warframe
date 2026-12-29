import type { ChatImage, ChatTurn } from './chats'

/**
 * The images the asker sends: which are accepted, which are saved and which go back to the
 * model. The browser and the account use the same rules.
 *
 * An image lives while a saved chat names it. Nobody deletes them by hand: they get swept.
 */
export interface ChatPicture extends ChatImage {
  /** The bytes, as a `data:` address. */
  data: string
}

export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const
/** The original from a phone. Larger than this is slow to open. */
const MAX_ORIGINAL_BYTES = 25_000_000
export const MAX_IMAGE_BYTES = 600_000
/** Those from the most recently used chats: 36 MB at most. */
export const MAX_KEPT_IMAGES = 60
/** Per question, including its own: the asker pays for each image again on every call. */
export const MODEL_IMAGES = 4

/** The long side models read without shrinking, and then whatever fits. */
const STEPS: [longSide: number, quality: number][] = [[1568, 0.8], [1568, 0.65], [1280, 0.65], [1024, 0.55]]

/** Only this is drawn as an image, wherever it comes from. */
export const isImageData = (value: unknown): value is string =>
  typeof value === 'string' && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/.test(value)

export const imageIds = (chat: { turns: ChatTurn[] } | undefined): string[] =>
  chat?.turns.flatMap(turn => turn.images?.map(image => image.id) ?? []) ?? []

/** The ones that stay: the newest from the most recently used chats. */
export function keptImages(chats: { images?: string[], usedAt: number }[]): Set<string> {
  const newestFirst = [...chats].sort((a, b) => b.usedAt - a.usedAt).flatMap(chat => [...(chat.images ?? [])].reverse())
  return new Set(newestFirst.slice(0, MAX_KEPT_IMAGES))
}

/** The earlier images that go again with a question that brings `own`. */
export const imagesToResend = (turns: ChatTurn[], own: number): string[] =>
  imageIds({ turns: turns.filter(turn => turn.answer) }).reverse().slice(0, Math.max(0, MODEL_IMAGES - own))

/** The question as the model reads it. Says how many of its images no longer go. */
export function askedText({ question, images = [] }: Pick<ChatTurn, 'question' | 'images'>, sent: number): string {
  const missing = images.length - sent
  const text = question || 'Look at the picture and tell me what this site has about it.'
  return missing > 0 ? `${text}\n\n[${missing} earlier picture(s) were here. Ask for them again if you need to see them.]` : text
}

export function dataUrlBytes(dataUrl: string): number {
  const payload = dataUrl.slice(dataUrl.indexOf(',') + 1)
  return Math.floor((payload.length * 3) / 4) - (payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0)
}

/** The drawing size: long side capped, without distorting or enlarging. */
export function fitWithin(width: number, height: number, longSide: number) {
  const scale = Math.min(1, longSide / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export type PictureProblem = 'type' | 'size' | 'unreadable'

/**
 * The chosen file, small and ready to send. Drawing it on a canvas leaves only the pixels: the photo's
 * data, including its location, never leaves the device.
 */
export async function preparePicture(file: File, id: string): Promise<ChatPicture | PictureProblem> {
  if (!IMAGE_TYPES.includes(file.type as typeof IMAGE_TYPES[number])) return 'type'
  if (file.size > MAX_ORIGINAL_BYTES) return 'size'
  // `from-image` applies the photo's rotation before that data is lost.
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null)
  if (!bitmap) return 'unreadable'
  try {
    for (const [longSide, quality] of STEPS) {
      const { width, height } = fitWithin(bitmap.width, bitmap.height, longSide)
      const canvas = Object.assign(document.createElement('canvas'), { width, height })
      const context = canvas.getContext('2d')
      if (!context) return 'unreadable'
      context.drawImage(bitmap, 0, 0, width, height)
      let data = canvas.toDataURL('image/webp', quality)
      if (!data.startsWith('data:image/webp')) {
        // A browser that can't write WebP returns PNG. JPEG is much lighter, but paints
        // transparency black: a white background goes in.
        context.globalCompositeOperation = 'destination-over'
        context.fillStyle = 'white'
        context.fillRect(0, 0, width, height)
        data = canvas.toDataURL('image/jpeg', quality)
      }
      if (dataUrlBytes(data) <= MAX_IMAGE_BYTES) return { id, width, height, data }
    }
    return 'size'
  }
  finally {
    bitmap.close()
  }
}
