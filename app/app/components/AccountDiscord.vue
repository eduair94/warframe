<template>
  <section v-if="shown" id="discord" class="ac-sec">
    <h2 class="ac-sec__title">{{ t('access.discord.title') }}</h2>
    <p class="ac-sec__lede">{{ t('access.discord.lede') }}</p>

    <div class="ac-blocks ac-blocks--two">
      <div class="an-block">
        <div class="an-block__lbl"><v-icon size="16" aria-hidden="true">mdi-account-circle-outline</v-icon> {{ t('access.discord.account') }}</div>
        <template v-if="person">
          <p class="ac-block__body">{{ t('access.discord.confirm', { name: person }) }}</p>
          <div class="ac-blockcta">
            <button type="button" class="ac-btn ac-btn--gold" :disabled="busy" @click="connect">{{ t('access.discord.connect') }}</button>
            <button type="button" class="ac-btn ac-btn--ghost" :disabled="busy" @click="person = ''">{{ t('account.confirm.cancel') }}</button>
          </div>
        </template>
        <template v-else-if="state?.linked">
          <p class="ac-block__body">
            <b>{{ state.linked.name }}</b><br />
            {{ t(state.linked.inServer ? 'access.discord.ready' : 'access.discord.outside') }}
          </p>
          <div class="ac-blockcta">
            <a v-if="DISCORD.invite" class="ac-btn ac-btn--ghost" :href="DISCORD.invite" target="_blank" rel="noopener" @click="opened">{{ t('access.discord.open') }}</a>
            <button type="button" class="ac-btn ac-btn--ghost" :disabled="busy" @click="disconnect">{{ t('access.discord.disconnect') }}</button>
          </div>
        </template>
        <template v-else>
          <p class="ac-block__body">{{ t('access.discord.how') }}</p>
          <a v-if="DISCORD.invite" class="ac-btn ac-btn--gold" :href="DISCORD.invite" target="_blank" rel="noopener" @click="opened">{{ t('access.discord.join') }}</a>
        </template>
        <p class="ac-error" role="alert">{{ error }}</p>
      </div>

      <div class="an-block">
        <div class="an-block__lbl"><v-icon size="16" aria-hidden="true">mdi-shield-star-outline</v-icon> {{ t('access.discord.roles') }}</div>
        <ul class="ad-roles">
          <li><b class="ad-role">Tenno</b> {{ t('access.discord.roleLinked') }}</li>
          <template v-if="salesOpen">
            <li v-for="one in SUPPORTERS" :key="one.name">
              <b class="ad-role" :style="{ color: one.color }">{{ one.name }}</b> {{ t('access.discord.roleSupporter', { amount: `US$${one.amount}` }) }}
            </li>
          </template>
        </ul>
        <nuxt-link v-if="salesOpen" class="ac-link" :to="localePath('/ad-free')">{{ t('adFree.offer') }} →</nuxt-link>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { DISCORD, DISCORD_LINK_STORE, SUPPORTERS } from '~/utils/discord'
import { writeStored } from '~/utils/safe-storage'

/** Joins the account with a Discord account, for the roles of our server. `token`: what `/link` of the bot gave. */
const props = defineProps<{ token: string }>()

interface DiscordState {
  available: boolean
  linked: { name: string, inServer: boolean } | null
}

const { t } = useI18n()
const localePath = useLocalePath()
const { trackAction } = useAnalytics()
const { call } = useUserApi()
const { salesOpen } = useAdFree()
const { busy, error, run } = useAccountTask()

const state = ref<DiscordState | null>(null)
/** The Discord account that waits for a yes. Somebody else could have sent the link, so its name is shown first. */
const person = ref('')
const shown = computed(() => !!state.value && (state.value.available || !!state.value.linked))

const opened = () => trackAction('discord_open', { source: 'account' })
const texts = { expired_link: t('access.discord.expired') }

async function load() {
  // Quiet: without an answer the section is not there.
  state.value = await call<DiscordState>('/me/discord').catch(() => null)
}
onMounted(async () => {
  await load()
  if (!props.token || !shown.value) return
  writeStored(DISCORD_LINK_STORE, null)
  await run(async () => {
    person.value = (await call<{ name: string }>('/me/discord/check', { method: 'POST', body: { token: props.token } })).name
  }, texts)
  await nextTick()
  document.getElementById('discord')?.scrollIntoView({ block: 'start' })
})

async function connect() {
  const done = await run(async () => {
    state.value = await call<DiscordState>('/me/discord', { method: 'PUT', body: { token: props.token } })
  }, texts)
  person.value = ''
  if (done) trackAction('discord_link')
}
const disconnect = () => run(async () => {
  state.value = await call<DiscordState>('/me/discord', { method: 'DELETE' })
  trackAction('discord_unlink')
})
</script>

<style scoped src="~/assets/account-panels.css"></style>
<style scoped>
.ad-roles {
  margin: 0 0 12px;
  padding: 0;
  list-style: none;
  color: #b6bcd0;
  font-size: 0.92rem;
  line-height: 1.7;
}
.ad-role {
  display: inline-block;
  min-width: 3.6em;
  color: #35d6d0;
}
</style>
