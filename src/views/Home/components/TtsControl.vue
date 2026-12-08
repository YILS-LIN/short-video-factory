<template>
  <div class="h-full min-h-0">
    <v-form class="h-full min-h-0" :disabled="disabled">
      <v-sheet class="h-full min-h-0 p-2 overflow-y-auto" border rounded>
        <v-combobox
          v-model="appStore.language"
          density="comfortable"
          :label="t('features.tts.config.language')"
          :items="appStore.languageList"
          :no-data-text="t('common.states.noData')"
          @update:model-value="clearVoice"
        ></v-combobox>
        <v-select
          v-model="appStore.gender"
          density="comfortable"
          :label="t('features.tts.config.gender')"
          :items="genderItems"
          item-title="label"
          item-value="value"
          @update:model-value="clearVoice"
        ></v-select>
        <v-select
          v-model="appStore.voice"
          density="comfortable"
          :label="t('features.tts.config.voice')"
          :items="filteredVoicesList"
          item-title="FriendlyName"
          return-object
          :no-data-text="t('features.tts.config.selectLanguageGenderFirst')"
        ></v-select>
        <v-select
          v-model="appStore.speed"
          density="comfortable"
          :label="t('features.tts.config.speed')"
          :items="speedItems"
          item-title="label"
          item-value="value"
        ></v-select>
        <v-text-field
          v-model="appStore.tryListeningText"
          density="comfortable"
          :label="t('features.tts.config.tryText')"
        ></v-text-field>
        <v-btn
          class="mb-2"
          prepend-icon="mdi-volume-high"
          block
          :loading="tryListeningLoading"
          :disabled="disabled"
          @click="handleTryListening"
        >
          {{ t('features.tts.config.tryListen') }}
        </v-btn>
      </v-sheet>
    </v-form>
  </div>
</template>

<script lang="ts" setup>
import { ref, computed, onMounted, onUnmounted, h } from 'vue'
import { useAppStore } from '@/store'
import { useToast } from 'vue-toastification'
import { useTranslation } from 'i18next-vue'
import ActionToastEmbed from '@/components/ActionToastEmbed.vue'
import { formatErrorForCopy } from '@/lib/error-copy'
import { createAnalyticsOperationId, trackAnalytics } from '@/lib/analytics'

const toast = useToast()
const appStore = useAppStore()
const { t } = useTranslation()

defineProps<{
  disabled?: boolean
}>()

const configValid = (text?: string) => {
  if (!appStore.voice) {
    toast.warning(t('features.tts.config.selectVoiceWarning'))
    return false
  }

  if (!text?.trim()) {
    toast.warning(t('features.tts.config.tryTextEmptyWarning'))
    return false
  }

  return true
}

const tryListeningLoading = ref(false)
let synthesisRequestSequence = 0
let currentAudio: HTMLAudioElement | null = null
const handleTryListening = async () => {
  if (!configValid(appStore.tryListeningText)) return

  if (currentAudio) {
    currentAudio.pause()
    currentAudio.currentTime = 0
    currentAudio = null
  }

  tryListeningLoading.value = true
  const startedAt = performance.now()
  const operationId = createAnalyticsOperationId()
  let analyticsReported = false
  try {
    const speech = await window.electron.edgeTtsSynthesizeToBase64({
      text: appStore.tryListeningText,
      voice: appStore.voice!.ShortName,
      options: {
        rate: appStore.speed,
      },
    })
    currentAudio = new Audio(`data:audio/mp3;base64,${speech}`)
    await currentAudio.play()
    trackAnalytics('tts_preview_finished', {
      operation_id: operationId,
      outcome: 'success',
      duration_ms: Math.max(0, Math.floor(performance.now() - startedAt)),
      tts_characters: appStore.tryListeningText.length,
    })
    analyticsReported = true
    toast.info(t('features.tts.info.playTryAudio'))
  } catch (error: any) {
    if (!analyticsReported) {
      trackAnalytics('tts_preview_finished', {
        operation_id: operationId,
        outcome: 'failed',
        duration_ms: Math.max(0, Math.floor(performance.now() - startedAt)),
        tts_characters: appStore.tryListeningText.length,
        error_code: 'unknown',
      })
    }
    console.log('试听语音合成失败', error)
    const errorMessage = error?.error?.message || error?.message || error
    toast.error({
      component: {
        // 使用vnode方式创建自定义错误弹窗实例，以获得良好的类型提示
        render: () =>
          h(ActionToastEmbed, {
            message: t('features.tts.errors.trySynthesisNetwork'),
            detail: String(errorMessage),
            actionText: t('common.buttons.copyErrorDetail'),
            onActionTirgger: () => {
              navigator.clipboard.writeText(
                formatErrorForCopy(
                  t('features.tts.errors.trySynthesisNetwork'),
                  String(errorMessage),
                ),
              )
              toast.success(t('common.messages.success.copySuccess'))
            },
          }),
      },
    })
  } finally {
    tryListeningLoading.value = false
  }
}
const clearVoice = () => {
  appStore.voice = null
}

const filteredVoicesList = computed(() => {
  if (!appStore.language || !appStore.gender) return []
  return appStore.originalVoicesList.filter(
    (voice) => voice.FriendlyName.includes(appStore.language!) && voice.Gender === appStore.gender,
  )
})

const genderItems = computed(() => {
  return [
    { label: t('features.tts.config.genderMale'), value: 'Male' },
    { label: t('features.tts.config.genderFemale'), value: 'Female' },
  ]
})

const speedItems = computed(() => {
  return [
    { label: t('features.tts.config.speedSlow'), value: -30 },
    { label: t('features.tts.config.speedMedium'), value: 0 },
    { label: t('features.tts.config.speedFast'), value: 30 },
  ]
})

let voiceRequestSequence = 0
const fetchVoices = async () => {
  const sequence = ++voiceRequestSequence
  try {
    const voices = await window.electron.edgeTtsGetVoiceList()
    if (sequence !== voiceRequestSequence) return
    appStore.originalVoicesList = voices
    if (!voices.some((voice) => voice.Name === appStore.voice?.Name)) appStore.voice = null
    console.info('EdgeTTS语音列表已更新', { voiceCount: appStore.originalVoicesList.length })
  } catch (error: any) {
    if (sequence !== voiceRequestSequence) return
    console.log('获取EdgeTTS语音列表失败', error)
    const errorMessage = error?.error?.message || error?.message || error
    toast.error({
      component: {
        // 使用vnode方式创建自定义错误弹窗实例，以获得良好的类型提示
        render: () =>
          h(ActionToastEmbed, {
            message: t('features.tts.errors.fetchVoicesFailed'),
            detail: String(errorMessage),
            actionText: t('common.buttons.copyErrorDetail'),
            onActionTirgger: () => {
              navigator.clipboard.writeText(
                formatErrorForCopy(
                  t('features.tts.errors.fetchVoicesFailed'),
                  String(errorMessage),
                ),
              )
              toast.success(t('common.messages.success.copySuccess'))
            },
          }),
      },
    })
  }
}
const refreshVoices = () => void fetchVoices()
onMounted(() => {
  window.addEventListener('proxy-settings-changed', refreshVoices)
  refreshVoices()
})

onUnmounted(() => {
  window.removeEventListener('proxy-settings-changed', refreshVoices)
  voiceRequestSequence++
  if (currentAudio) {
    currentAudio.pause()
    currentAudio.currentTime = 0
    currentAudio = null
  }
})

const synthesizedSpeechToFile = async (option: {
  text: string
  withCaption?: boolean
  abortSignal?: AbortSignal
}) => {
  if (!configValid(option.text)) throw new Error(t('features.tts.errors.configInvalid'))
  if (option.abortSignal?.aborted) {
    const error = new Error('语音合成已取消')
    error.name = 'AbortError'
    throw error
  }

  const requestId = `tts-${Date.now()}-${++synthesisRequestSequence}`
  const onAbort = () => window.ipcRenderer.send('cancel-edge-tts-synthesis', requestId)
  option.abortSignal?.addEventListener('abort', onAbort, { once: true })

  try {
    const result = await window.electron.edgeTtsSynthesizeToFile({
      text: option.text,
      voice: appStore.voice!.ShortName,
      options: {
        rate: appStore.speed,
      },
      withCaption: option?.withCaption,
      requestId,
    })
    if (option.abortSignal?.aborted) {
      const error = new Error('语音合成已取消')
      error.name = 'AbortError'
      throw error
    }
    return result
  } catch (error) {
    if (option.abortSignal?.aborted || (error as { name?: string })?.name === 'AbortError') {
      const abortError = new Error('语音合成已取消')
      abortError.name = 'AbortError'
      throw abortError
    }
    console.log('语音合成失败', error)
    throw new Error(t('features.tts.errors.synthesisFailed') + ' ' + String(error))
  } finally {
    option.abortSignal?.removeEventListener('abort', onAbort)
  }
}

defineExpose({ synthesizedSpeechToFile })
</script>

<style lang="scss" scoped>
//
</style>
