<template>
  <DocumentLines v-model="lines" :table="table" :editable="editable" :options="options" />
</template>
<script setup lang="ts">
import DocumentLines from '@/components/DocumentView/DocumentLines.vue';
import type { LineTable, Row } from '@/components/DocumentView/model';
defineProps<{table: LineTable; editable: boolean; options: Row[]}>();
const lines = defineModel<Row[]>({required:true});
</script>
