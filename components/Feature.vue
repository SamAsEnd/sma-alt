<template>
  <div class="rounded-xl border border-white/5 bg-white/[0.02] p-4">
    <p class="flex items-center gap-1.5 font-medium text-slate-300">
      <span class="h-1 w-1 rounded-full bg-accent"></span>
      {{ title }}
    </p>
    <p class="mt-1 leading-relaxed text-slate-500">{{ detail }}</p>
  </div>
</template>

<script setup lang="ts">
defineProps<{ title: string; detail: string }>()
</script>
