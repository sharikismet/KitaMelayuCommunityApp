import { useId } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/asset'

/** Native radios supply keyboard navigation, a large hit target and a clear selected state. */
export function ChoiceCards({label,value,onChange,options,error}:{label:string;value:string;onChange:(value:string)=>void;options:readonly (readonly [string,string])[];error?:string}){
  const id=useId()
  return <fieldset className="min-w-0" aria-describedby={error?id+'-error':undefined}>
    <legend className="mb-2 text-[0.8rem] font-medium leading-snug text-pearl">{label}</legend>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {options.map(([v,l])=><label key={v} className={cn('relative flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-3 text-left text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-gold',v===value?'border-gold bg-gold/10 text-gold':'border-gunmetal text-pearl')}>
        <input className="sr-only" type="radio" name={id} value={v} checked={v===value} onChange={()=>onChange(v)}/>
        <span className="min-w-0 flex-1 break-words leading-snug">{l}</span><span aria-hidden="true" className={cn('grid size-5 shrink-0 place-items-center rounded-full border',v===value?'border-gold bg-gold text-on-gold':'border-silver/50')}>{v===value&&<Check className="size-3"/>}</span>
      </label>)}
    </div>
    {error&&<p id={id+'-error'} role="alert" className="mt-2 text-xs text-red-300 light:text-red-700">{error}</p>}
  </fieldset>
}
