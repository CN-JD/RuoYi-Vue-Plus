import { h, defineComponent } from 'vue'
import { createForm, onFormValuesChange } from '@formily/core'
import { createSchemaField, FormProvider } from '@formily/vue'
import { FormItem, Input, DatePicker } from '@formily/element-plus'

export function mount({ view, draft, lines, editable }) {
  const Lines = defineComponent({ props:['name'], setup: props => () => lines(props.name) })
  const { SchemaField } = createSchemaField({ components:{ FormItem, Input, DatePicker, Lines } })
  const properties = {}
  for (const key of view.form.fields) {
    const f = view.fields[key]
    properties[key] = view.form.tables[key]
      ? { type:'void', 'x-component':'Lines', 'x-component-props':{name:key} }
      : { type:'string', title:f.label, required:f.required, 'x-decorator':'FormItem',
          'x-component':f.type === 'date' ? 'DatePicker' : 'Input',
          'x-component-props':f.type === 'date' ? {valueFormat:'YYYY-MM-DD'} : {maxlength:f.maxLength} }
  }
  const form = createForm({ initialValues:{...draft.values}, disabled:!editable,
    effects() { onFormValuesChange(f => Object.assign(draft.values, f.values)) } })
  const schema = { type:'object', properties }
  return { render:()=>h(FormProvider, { form }, {default:()=>h(SchemaField,{schema})}) }
}
