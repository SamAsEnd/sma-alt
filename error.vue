<template>
  <div class="min-h-full grid-noise flex items-center justify-center px-6">
    <div class="card max-w-md w-full p-8 text-center">
      <p class="font-mono text-7xl font-bold text-accent text-glow">{{ error?.statusCode || 500 }}</p>
      <p class="mt-4 text-slate-300">{{ error?.statusMessage || 'Something went wrong.' }}</p>
      <button class="btn-primary mt-8" @click="handleError">Return to safety</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { NuxtError } from '#app'

defineProps<{ error: NuxtError }>()
const handleError = () => clearError({ redirect: '/' })
</script>
