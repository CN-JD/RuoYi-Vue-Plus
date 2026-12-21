import { h, defineComponent } from 'vue'
import { Renderer, JSONUIProvider } from '@json-render/vue'
import { ElForm, ElFormItem } from 'element-plus'
import FieldInput from '@ui/FieldInput.vue'

export function mount({ view, draft, lines, editable }) {
  const element = render => defineComponent({ props:['element'], inheritAttrs:false,
    setup:(p,{slots}) => () => render(p.element.props.key,slots) })
  const registry = {
    Form: element((_,slots)=>h(ElForm,{labelPosition:'top',disabled:!editable},slots)),
    Lines: element(key=>lines(key)),
    Field: element(key=>{
      const f = view.fields[key]
      return h(ElFormItem,{label:f.label,required:f.required}, {default:()=>editable
        ? h(FieldInput,{field:f,modelValue:draft.values[key],'onUpdate:modelValue':v=>{draft.values[key]=v}})
        : draft.values[key]})
    })
  }
  const spec = { root:'form', elements:{form:{type:'Form',props:{},children:view.form.fields}} }
  for (const key of view.form.fields)
    spec.elements[key] = {type:view.form.tables[key] ? 'Lines' : 'Field',props:{key}}
  return { render:()=>h(JSONUIProvider,{registry},{default:()=>h(Renderer,{spec,registry})}) }
}
