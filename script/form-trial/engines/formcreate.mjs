import { h, defineComponent, markRaw } from 'vue'
import fc from '@form-create/element-ui'
const Component = fc.$form()
export function mount({ view, draft, lines, editable }) {
  const rules = view.form.fields.map(key => {
    if (view.form.tables[key]) {
      return { type:'div', component:markRaw(defineComponent({ inheritAttrs:false, setup:()=>()=>lines(key) })) }
    }
    const f = view.fields[key]
    return {
      field:key, title:f.label, type:f.type === 'date' ? 'datePicker' : 'input',
      value:draft.values[key], props:{disabled:!editable,...(f.type === 'date' ? {valueFormat:'YYYY-MM-DD'} : {maxlength:f.maxLength})},
      validate: [{ required:f.required, message:f.label }]
    }
  })
  const option = { form:{ labelPosition:'top' }, submitBtn:false, resetBtn:false, disabled:!editable }
  return {
    install:app => app.use(fc),
    render:()=>h(Component, { rule:rules, option, modelValue:draft.values,
      'onUpdate:modelValue': values => Object.assign(draft.values, values) })
  }
}
