<template>
  <DocumentForm v-model="draft" :view="view" existing :editable="false" :busy="false" :catalogs="{}" />
  <el-button v-for="action in allowedActions" :key="action" @click="emit('transition',action)">{{ view.labels[action] }}</el-button>
</template>
<script setup lang="ts">
import DocumentForm from '@/components/DocumentView/DocumentForm.vue';
import type { Draft, DocumentView } from '@/components/DocumentView/model';
const draft = defineModel<Draft>({ required: true });
defineProps<{view: DocumentView; allowedActions:string[]}>();
const emit = defineEmits<{transition:[action:string]}>();
</script>
