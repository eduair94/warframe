<template>
  <section id="api-keys" class="ac-sec">
    <h2 class="ac-sec__title">{{ t('access.keys.title') }}</h2>
    <p class="ac-sec__lede">
      {{ t('access.keys.lede') }}
      <nuxt-link class="ac-link" :to="localePath('/developers')">{{ t('access.keys.guide') }} →</nuxt-link>
    </p>

    <div class="ac-blocks ac-blocks--two">
      <form class="an-block" @submit.prevent="create">
        <div class="an-block__lbl">{{ t('access.keys.new') }}</div>
        <v-text-field
          v-model="name"
          variant="outlined"
          density="compact"
          hide-details
          persistent-placeholder
          maxlength="60"
          :label="t('access.keys.name')"
          :placeholder="t('access.keys.nameExample')"
        />
        <v-checkbox v-model="canWrite" density="compact" hide-details color="var(--gold-ink)" :label="t('access.keys.write')" />
        <button type="submit" class="ac-btn ac-btn--gold" :disabled="busy || !name.trim()">
          <v-icon size="17">mdi-key-plus</v-icon>
          <span>{{ t('access.keys.create') }}</span>
        </button>
      </form>

      <div class="an-block">
        <div class="an-block__lbl">{{ t('access.keys.yours') }}</div>
        <p v-if="!keys?.length" class="ac-block__body">{{ t(keys ? 'access.keys.none' : 'access.loading') }}</p>
        <ul v-else class="ak-list">
          <li v-for="key in keys" :key="key.id" class="ak-key">
            <div class="ak-key__text">
              <b>{{ key.name }}</b> <span>…{{ key.tail }}</span>
              <div class="ak-key__sub">
                {{ t(key.scopes.includes('alerts:write') ? 'access.keys.scopeWrite' : 'access.keys.scopeRead') }} ·
                {{ key.lastUsedAt ? t('access.keys.used', { when: dayjs(key.lastUsedAt).fromNow() }) : t('access.keys.unused') }}
              </div>
            </div>
            <button type="button" class="ac-btn ac-btn--danger" :disabled="busy" @click="doomed = key">{{ t('access.keys.delete') }}</button>
          </li>
        </ul>
      </div>
    </div>
    <p class="ac-error" role="alert">{{ error }}</p>

    <ShownOnceDialog v-model="fresh" :title="t('access.keys.freshTitle')">
      <nuxt-link class="ac-link" :to="localePath('/developers')" @click="fresh = ''">{{ t('access.keys.guide') }} →</nuxt-link>
    </ShownOnceDialog>

    <VoidDialog
      :model-value="!!doomed"
      tone="danger"
      :title="t('access.keys.deleteTitle', { name: doomed?.name ?? '' })"
      :close-label="t('account.confirm.close')"
      @update:model-value="doomed = null"
    >
      <p class="ac-block__body">{{ t('access.keys.deleteText') }}</p>
      <template #actions>
        <button type="button" class="ac-btn ac-btn--ghost" @click="doomed = null">{{ t('account.confirm.cancel') }}</button>
        <button type="button" class="ac-btn ac-btn--danger" :disabled="busy" @click="remove">{{ t('access.keys.delete') }}</button>
      </template>
    </VoidDialog>
  </section>
</template>

<script setup lang="ts">
import dayjs from 'dayjs'

/** API keys of the account: make one, see when each was used, delete it. */
interface KeyRecord {
  id: string
  name: string
  tail: string
  scopes: string[]
  lastUsedAt: string | null
}

const { t } = useI18n()
const localePath = useLocalePath()
const { trackAction } = useAnalytics()
const { call } = useUserApi()
const { busy, error, run } = useAccountTask()

const keys = ref<KeyRecord[] | null>(null)
const name = ref('')
const canWrite = ref(false)
/** The key just made, while it is on screen. */
const fresh = ref('')
const doomed = ref<KeyRecord | null>(null)

const load = () => run(async () => {
  keys.value = (await call<{ keys: KeyRecord[] }>('/me/keys')).keys
})

const create = () => run(async () => {
  const made = await call<{ key: string, record: KeyRecord }>('/me/keys', {
    method: 'POST',
    body: { name: name.value, scopes: canWrite.value ? ['read', 'alerts:write'] : ['read'] },
  })
  fresh.value = made.key
  keys.value = [...(keys.value ?? []), made.record]
  name.value = ''
  canWrite.value = false
  trackAction('api_key_create', { write: made.record.scopes.includes('alerts:write') })
})

const remove = () => run(async () => {
  const gone = doomed.value
  doomed.value = null
  if (!gone) return
  await call(`/me/keys/${gone.id}`, { method: 'DELETE' })
  keys.value = (keys.value ?? []).filter(key => key.id !== gone.id)
  trackAction('api_key_delete')
})

onMounted(load)
</script>

<style scoped src="~/assets/account-panels.css"></style>
<style scoped>
.ak-list {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.ak-key {
  display: flex;
  align-items: center;
  gap: 12px;
}
.ak-key__text {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  font-family: 'Rajdhani', sans-serif;
  color: var(--ink);
}
.ak-key__text span,
.ak-key__sub {
  color: var(--ink-dim);
  font-size: 0.86rem;
}
.ak-key .ac-btn {
  flex: none;
}
</style>
