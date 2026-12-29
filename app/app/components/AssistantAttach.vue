<template>
  <div :class="{ attach: pictures.length || preparing || problem }">
    <input
      ref="input"
      type="file"
      multiple
      hidden
      :accept="IMAGE_TYPES.join(',')"
      data-testid="assistant-file"
      @change="onPick"
    >
    <ul v-if="pictures.length || preparing" class="attach__list">
      <li v-for="(picture, index) in pictures" :key="picture.id" class="attach__item">
        <img :src="picture.data" :alt="t('assistant.attach.picture', { n: index + 1 })" width="56" height="56">
        <v-btn
          class="attach__remove"
          icon="mdi-close"
          variant="flat"
          size="24"
          :aria-label="t('assistant.attach.remove', { n: index + 1 })"
          @click="pictures = pictures.filter(one => one.id !== picture.id)"
        />
      </li>
      <li v-if="preparing">
        <v-progress-circular indeterminate size="20" width="2" />
      </li>
    </ul>
    <p v-if="problem" class="attach__problem" role="alert">
      {{ t(`assistant.attach.${problem}`, { max: MAX_TURN_IMAGES }) }}
    </p>
  </div>
</template>

<script setup lang="ts">
import { MAX_TURN_IMAGES, newChatId } from '~/utils/assistant/chats'
import { type ChatPicture, IMAGE_TYPES, type PictureProblem, preparePicture } from '~/utils/assistant/images'

/** The pictures of the question being written: choose, paste, drop, remove. */
const pictures = defineModel<ChatPicture[]>({ required: true })
const { t } = useI18n()
const input = useTemplateRef<HTMLInputElement>('input')
const preparing = ref(false)
const problem = ref<PictureProblem | 'many' | ''>('')

async function add(files: File[]) {
  problem.value = ''
  preparing.value = true
  for (const file of files) {
    if (pictures.value.length >= MAX_TURN_IMAGES) {
      problem.value = 'many'
      break
    }
    const picture = await preparePicture(file, newChatId())
    if (typeof picture === 'string') problem.value = picture
    else pictures.value = [...pictures.value, picture]
  }
  preparing.value = false
}

function onPick() {
  const files = [...(input.value?.files ?? [])]
  // Choosing the same file twice has to be told twice.
  if (input.value) input.value.value = ''
  void add(files)
}
defineExpose({ add, pick: () => input.value?.click() })
</script>

<style scoped>
.attach { margin-bottom: 8px; }

.attach__list {
  display: flex;
  align-items: center;
  gap: 14px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.attach__item { position: relative; }

.attach__item img {
  display: block;
  border: 1px solid var(--orokin-line);
  border-radius: 4px;
  object-fit: cover;
}

.attach__remove {
  position: absolute;
  top: -8px;
  right: -8px;
  border: 1px solid var(--orokin-line);
  background: var(--void);
  color: var(--ink);
  font-size: 0.75rem;
}

.attach__problem {
  margin: 4px 0 0;
  color: var(--rose);
  font-size: 0.9rem;
}
</style>
