<!-- Says why the page someone asked for has not opened. See plugins/chunk-reload.client.ts. -->
<template>
  <v-snackbar :model-value="!!waiting" location="bottom" :timeout="-1" color="#12142a" min-height="68">
    {{ t('offline.waiting') }}
  </v-snackbar>
</template>

<script setup lang="ts">
const { t } = useI18n()
const waiting = useState<string>('page-waiting', () => '')
</script>
