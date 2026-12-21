<template>
  <DocumentList v-model:page="page" :view="view" :rows="rows" :loading="loading" :total="total"
    @search="emit('search',$event)" @load="emit('load')">
    <template #toolbar><el-button v-hasPermi="['erp:${key}:add']" @click="emit('create')">新增申请</el-button></template>
    <template #actions="{ row }"><slot name="actions" :row="row" /></template>
  </DocumentList>
</template>
<script setup lang="ts">
import DocumentList from '@/components/DocumentView/DocumentList.vue';
import type { DocumentView, Row } from '@/components/DocumentView/model';
defineProps<{view: DocumentView; rows: object[]; loading: boolean; total: number}>();
const page = defineModel<{ pageNum: number; pageSize: number }>('page',{required:true});
const emit = defineEmits<{create:[]; search:[filters:Row]; load:[]}>();
</script>
