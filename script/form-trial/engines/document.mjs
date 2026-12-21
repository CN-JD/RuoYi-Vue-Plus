import { h } from 'vue'
import DocumentForm from '@ui/DocumentForm.vue'
export function mount({view, draft, editable, catalogs}) {
  return { render: () => h(DocumentForm, { view, modelValue:draft, catalogs, editable, existing:false, busy:false }) }
}
