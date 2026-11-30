<template>
  <span ref="container" class="provider-icon" aria-hidden="true">
    <img v-if="remoteUrl || fallback" :src="remoteUrl || fallback" alt="" width="28" height="28" />
    <v-icon v-else icon="mdi-server" size="24" />
  </span>
</template>

<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'

const props = defineProps<{ fallback?: string; hash?: string }>()
const container = ref<HTMLElement>()
const remoteUrl = ref<string>()
let observer: IntersectionObserver | undefined
let active = true

onMounted(() => {
  const hash = props.hash
  if (!hash || !container.value || typeof IntersectionObserver === 'undefined') return
  observer = new IntersectionObserver((entries) => {
    if (!entries.some(entry => entry.isIntersecting)) return
    observer?.disconnect()
    void window.electron?.getProviderIcon?.(hash).then((url) => {
      if (active && props.hash === hash) remoteUrl.value = url
    }).catch(() => {})
  })
  observer.observe(container.value)
})

onUnmounted(() => {
  active = false
  observer?.disconnect()
})
</script>

<style scoped>
.provider-icon {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: 28px;
  height: 28px;
}
.provider-icon img {
  object-fit: contain;
  border-radius: 5px;
}
</style>
