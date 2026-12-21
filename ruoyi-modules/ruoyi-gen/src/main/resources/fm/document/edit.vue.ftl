<template>
  <DocumentForm v-model="draft" :view="view" :existing="version != null" editable :busy="busy" :catalogs="catalogs" />
  <el-button :disabled="busy" @click="save">保存草稿</el-button>
</template>
<script setup lang="ts">
import DocumentForm from '@/components/DocumentView/DocumentForm.vue';
import { projectSave, type Draft, type DocumentView, type Catalogs } from '@/components/DocumentView/model';
const draft = defineModel<Draft>({ required: true });
const props = defineProps<{ version?: number; view: DocumentView; catalogs: Catalogs; busy: boolean }>();
const emit = defineEmits<{ save: [body: object] }>();
function save() {
  emit('save', { ...projectSave(props.view, draft.value, props.catalogs), version: props.version });
}
</script>
