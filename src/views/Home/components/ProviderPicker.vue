<template>
  <div class="provider-panel">
    <div class="provider-search-bar" :class="{ 'provider-search-bar--scrolled': scrollTop > 0 }">
      <div class="provider-search">
        <v-icon icon="mdi-magnify" size="20" />
        <input
          ref="searchInput"
          v-model="query"
          type="search"
          :placeholder="t('features.llm.config.searchProviders')"
          :aria-label="t('features.llm.config.searchProviders')"
        />
      </div>
    </div>
    <div ref="results" class="provider-results" @scroll="updateScrollTop">
      <p v-if="!visibleGroups.length" class="provider-empty" role="status">
        {{ t('features.llm.config.noProvidersFound') }}
      </p>
      <div
        v-for="group in visibleGroups"
        :key="group.id"
        :class="['provider-group', `provider-group--${group.id}`]"
      >
        <div v-if="group.title" class="provider-label provider-group-title">
          <span>{{ group.title }}</span>
          <span v-if="group.id === 'partners'" class="provider-group-caption">
            {{ t('features.llm.config.partnerProvidersCaption') }}
          </span>
        </div>
        <div class="provider-grid">
          <button
            v-for="item in group.items"
            :key="item.id"
            v-partner-impression="group.id === 'partners' ? item.id : undefined"
            type="button"
            class="provider-option"
            @click="emit('select', item.id)"
          >
            <span class="provider-brand">
              <ProviderIcon v-if="item.iconUrl || item.remoteIcon" :fallback="item.iconUrl" :hash="item.remoteIcon" />
              <span>
                 <span class="provider-name">
                   <span>{{ item.title }}</span>
                  <span v-if="item.offer" class="provider-offer" :title="item.offer.detail">
                    {{ item.offer.label }}
                   </span>
                 </span>
                <small v-if="item.description" class="provider-description">
                  {{ item.description }}
                </small>
              </span>
            </span>
            <v-icon icon="mdi-chevron-right" size="16" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch, type ObjectDirective } from 'vue'
import { useTranslation } from 'i18next-vue'
import type { ProviderPreset } from '@/lib/llm/provider-presets'
import ProviderIcon from './ProviderIcon.vue'

const props = defineProps<{
  groups: { partners: readonly ProviderPreset[]; common: readonly ProviderPreset[] }
}>()
const emit = defineEmits<{ select: [id: string]; impression: [id: string] }>()
const { i18next, t } = useTranslation()
const query = defineModel<string>('query', { required: true })
const scrollTop = defineModel<number>('scrollTop', { required: true })
const searchInput = ref<HTMLInputElement>()
const results = ref<HTMLElement>()
const stopObserving = new WeakMap<HTMLElement, () => void>()
const vPartnerImpression: ObjectDirective<HTMLElement, string | undefined> = {
  mounted(card, { value: id }) {
    if (!id || typeof IntersectionObserver === 'undefined') return
    let timer: number | undefined
    const cancel = () => {
      window.clearTimeout(timer)
      timer = undefined
    }
    const observer = new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1]
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5 && !document.hidden) {
        timer ??= window.setTimeout(() => {
          if (!document.hidden) emit('impression', id)
          stopObserving.get(card)?.()
        }, 1000)
      } else cancel()
    }, { threshold: 0.5 })
    const onVisibilityChange = () => {
      cancel()
      observer.takeRecords()
      observer.unobserve(card)
      if (!document.hidden) observer.observe(card)
    }
    stopObserving.set(card, () => {
      cancel()
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibilityChange)
      stopObserving.delete(card)
    })
    observer.observe(card)
    document.addEventListener('visibilitychange', onVisibilityChange)
  },
  beforeUnmount(card) {
    stopObserving.get(card)?.()
  },
}
const updateScrollTop = () => {
  if (results.value) scrollTop.value = results.value.scrollTop
}
onMounted(() => {
  searchInput.value?.focus({ preventScroll: true })
  if (results.value) results.value.scrollTop = scrollTop.value
  updateScrollTop()
})
watch(query, () => {
  if (results.value) results.value.scrollTop = 0
  scrollTop.value = 0
})

const groups = computed(() => {
  const preferChinese = (i18next?.resolvedLanguage ?? 'zh-CN').startsWith('zh')
  const toItem = (preset: ProviderPreset) => ({
    id: preset.id,
    title: (preferChinese && preset.nameZh) || preset.name,
    iconUrl: preset.iconUrl,
    remoteIcon: preset.remoteIcon?.sha256,
    description: preset.localizedDescription?.[preferChinese ? 'zh' : 'en'] ??
      (preset.descriptionKey ? t(preset.descriptionKey) : undefined),
    offer: preset.localizedOffer ? {
      label: preset.localizedOffer[preferChinese ? 'zh' : 'en'],
      detail: preset.localizedOffer[preferChinese ? 'detailZh' : 'detailEn'],
    } : preset.offer ? { label: t(preset.offer.labelKey), detail: t(preset.offer.detailKey) } : undefined,
    searchText: [preset.id, preset.name, preset.nameZh, preset.aliases].join(' '),
  })
  const custom = t('features.llm.config.customProvider')
  return [
    {
      id: 'partners',
      title: t('features.llm.config.partnerProviders'),
      items: props.groups.partners.map(toItem),
    },
    {
      id: 'common',
      title: t('features.llm.config.commonProviders'),
      items: props.groups.common.map(toItem),
    },
    {
      id: 'custom',
      items: [
        {
          id: 'custom',
          title: custom,
          searchText: custom,
          iconUrl: undefined,
          remoteIcon: undefined,
          description: undefined,
          offer: undefined,
        },
      ],
    },
  ]
})
const visibleGroups = computed(() => {
  const term = query.value.trim().toLocaleLowerCase()
  return groups.value
    .map((group) => ({
      ...group,
      items: group.items.filter(({ searchText }) => searchText.toLocaleLowerCase().includes(term)),
    }))
    .filter(({ items }) => items.length)
})
</script>

<style scoped>
.provider-option {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
  text-align: start;
  border-radius: 8px;
}
.provider-label {
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), 0.7);
}
.provider-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
}
.provider-search-bar {
  flex: 0 0 auto;
  padding: 4px var(--llm-config-gutter) 8px;
  border-bottom: 1px solid transparent;
}
.provider-search-bar--scrolled {
  border-bottom-color: rgba(var(--v-theme-on-surface), 0.12);
}
.provider-search {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 10px;
  border-radius: 8px;
  background: rgba(var(--v-theme-on-surface), 0.06);
}
.provider-search:focus-within,
.provider-option:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 1px;
}
.provider-option:focus-visible {
  outline-offset: -2px;
}
.provider-search input {
  width: 100%;
  min-height: 38px;
  outline: none;
  font-size: 0.875rem;
}
.provider-results {
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 0 var(--llm-config-gutter) 8px;
}
.provider-group + .provider-group {
  margin-top: 8px;
}
.provider-group-title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 8px;
  padding: 4px 8px;
  font-weight: 600;
}
.provider-group--partners .provider-group-title {
  color: rgb(var(--v-theme-on-surface));
  font-size: 0.875rem;
}
.provider-group-caption {
  color: rgba(var(--v-theme-on-surface), 0.65);
  font-size: 0.75rem;
  font-weight: 400;
}
.provider-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
}
.provider-group--custom .provider-grid {
  grid-template-columns: minmax(0, 1fr);
}
.provider-group--partners .provider-option {
  min-height: 48px;
}
.provider-group--partners + .provider-group {
  margin-top: 16px;
}
.provider-option {
  justify-content: space-between;
  min-height: 36px;
  padding: 6px 8px;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.provider-option:hover {
  background: rgba(var(--v-theme-primary), 0.14);
}
.provider-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.provider-description {
  display: block;
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), 0.75);
}
.provider-name {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 6px;
}
.provider-offer {
  padding: 0 5px;
  border-radius: 4px;
  background: rgba(var(--v-theme-primary), 0.12);
  color: rgb(var(--v-theme-primary));
  font-size: 0.6875rem;
  white-space: nowrap;
}
.provider-group--custom:not(:first-child) {
  padding-top: 6px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.12);
}
.provider-empty {
  padding: 12px 8px;
  font-size: 0.875rem;
  color: rgba(var(--v-theme-on-surface), 0.7);
}
@media (max-width: 420px) {
  .provider-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
