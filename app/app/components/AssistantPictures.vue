<template>
  <div class="pictures">
    <template v-for="(picture, index) in images" :key="picture.id">
      <button
        v-if="data[picture.id]"
        type="button"
        class="pictures__item"
        :aria-label="t('assistant.attach.enlarge', { n: index + 1 })"
        @click="enlarge(picture.id, $event)"
      >
        <img :src="data[picture.id]!" :width="picture.width" :height="picture.height" alt="">
      </button>
      <span v-else class="pictures__item pictures__item--gone">{{ data[picture.id] === null ? t('assistant.attach.gone') : '' }}</span>
    </template>
    <v-dialog v-model="isOpen" max-width="1000" :aria-label="t('assistant.attach.enlarged')" @after-leave="opener?.focus()">
      <button type="button" class="pictures__large" data-clarity-mask="true" :aria-label="t('assistant.close')" @click="isOpen = false">
        <img :src="enlarged" :alt="t('assistant.attach.enlarged')">
      </button>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import type { ChatImage } from '~/utils/assistant/chats'

/** The pictures of a question already asked. The bytes come apart: from this browser or from the account. */
const props = defineProps<{ images: ChatImage[] }>()
const { t } = useI18n()
const { image: read } = useAssistant()

/** `null`: nobody has it any more. */
const data = reactive<Record<string, string | null>>({})
const enlarged = ref('')
const isOpen = ref(false)
let opener: HTMLElement | undefined

function enlarge(id: string, event: MouseEvent) {
  opener = event.currentTarget as HTMLElement
  enlarged.value = data[id]!
  isOpen.value = true
}
watch(() => props.images, (images) => {
  for (const { id } of images) if (!(id in data)) void read(id).then(found => (data[id] = found), () => (data[id] = null))
}, { immediate: true })
</script>

<style scoped>
.pictures {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}

.pictures__item {
  display: block;
  overflow: hidden;
  width: 96px;
  height: 96px;
  padding: 0;
  border: 1px solid var(--orokin-line);
  border-radius: 6px;
  background: var(--voidglass);
  cursor: zoom-in;
}

.pictures__item img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pictures__item--gone {
  display: grid;
  place-items: center;
  padding: 8px;
  color: var(--ink-dim);
  font-size: 0.85rem;
  text-align: center;
  cursor: default;
}

.pictures__large {
  padding: 0;
  border: 0;
  background: transparent;
  cursor: zoom-out;
}

.pictures__large img {
  display: block;
  max-width: 100%;
  max-height: 88dvh;
  height: auto;
  margin-inline: auto;
  border-radius: 6px;
}
</style>
