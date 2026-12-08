import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Loader2 } from 'lucide-react'
import { QUESTIONS, SCALE_LABELS, SECTIONS, answeredShare, type AnswerValue, type Answers } from '@/lib/compatibility'
import { matrimonyService } from '@/services/matrimony'
import { useMyMatrimony } from '@/hooks/useMyMatrimony'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Button } from '@/components/ui/Button'
import { ErrorState, Skeleton } from '@/components/ui/primitives'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/asset'
import { NeedsProfile } from './Gate'
import { PrivacyNote } from './shared'

/** One question at a time. Structured answers retain the existing score contract;
 * optional custom text is private and compared by normalized literal overlap. */
export function QuestionnaireForm({ initial, onDone, doneLabel = 'Done' }: { initial: Answers; onDone?: () => void; doneLabel?: string }) {
  const toast=useToast()
  const [answers,setAnswers]=useState<Answers>(initial)
  const [index,setIndex]=useState(0)
  const [state,setState]=useState<'idle'|'saving'|'saved'|'error'>('idle')
  const [finishing,setFinishing]=useState(false)
  const [customOpen,setCustomOpen]=useState(false)
  const pending=useRef<Record<string,AnswerValue|null>>({})
  const timer=useRef<ReturnType<typeof setTimeout>>(undefined)
  const inFlight=useRef<Promise<boolean>|null>(null)
  const active=useRef(true)
  const heading=useRef<HTMLHeadingElement>(null)
  const q=QUESTIONS[index]
  const section=SECTIONS.find(s=>s.key===q.section)!
  const customKey='custom_'+q.key
  const shareKey='share_custom_'+q.key
  const shareCustom=answers[shareKey]==='yes'
  const autoShare=q.key==='hobbies'||q.key==='sports'
  const note=typeof answers[customKey]==='string'?String(answers[customKey]):''
  const value=answers[q.key]

  const flush=useCallback(async():Promise<boolean>=>{
    if(!active.current)return false
    if(inFlight.current) return inFlight.current
    // Do not register an already-resolved empty save: a subsequent edit could
    // otherwise join it and finish without sending the newly queued answers.
    if(!Object.keys(pending.current).length)return true
    const work=async()=>{
      while(active.current&&Object.keys(pending.current).length){
        const batch=pending.current
        pending.current={}
        setState('saving')
        try{
          const saved=await matrimonyService.saveAnswers(batch)
          // Detect an older server which silently discards custom answers.
          for(const [key,val] of Object.entries(batch)){
            if((key.startsWith('custom_')||key.startsWith('share_custom_'))&&typeof val==='string'&&val.trim()&&saved?.[key]!==val.trim())throw new Error('Custom answers require the updated database migration.')
          }
        }catch(e){
          if(active.current){
            pending.current={...batch,...pending.current}
            setState('error')
            toast((e as Error).message)
          }
          return false
        }
      }
      if(active.current)setState('saved')
      return active.current
    }
    const promise=work()
    inFlight.current=promise
    try{return await promise}finally{if(inFlight.current===promise)inFlight.current=null}
  },[toast])
  useEffect(()=>{
    active.current=true
    return ()=>{
      active.current=false
      clearTimeout(timer.current)
      // Never start an old account's queued writes after unmount.
    }
  },[])
  const update=(key:string,v:AnswerValue|null)=>{
    const clean=v===null||(Array.isArray(v)&&!v.length)||(typeof v==='string'&&!v.trim())?null:v
    setAnswers(a=>{const next={...a};if(clean===null)delete next[key];else next[key]=clean;return next})
    pending.current[key]=clean
    setState('saving')
    clearTimeout(timer.current)
    timer.current=setTimeout(()=>void flush(),500)
  }
  const go=(next:number)=>{
    if(next<0||next>=QUESTIONS.length)return
    setCustomOpen(false)
    setIndex(next)
    clearTimeout(timer.current)
    void flush()
  }
  useEffect(()=>{
    if(index>0){
      heading.current?.focus({preventScroll:true})
      heading.current?.scrollIntoView?.({block:'nearest',behavior:'auto'})
    }
  },[index])
  const finish=async()=>{
    clearTimeout(timer.current)
    setFinishing(true)
    try{
      // A save already in progress can settle just before another patch is queued.
      // Drain again until every pending answer is acknowledged.
      do { if(!await flush())return } while(active.current&&Object.keys(pending.current).length)
      if(active.current)onDone?.()
    }finally{if(active.current)setFinishing(false)}
  }
  const choose=(v:AnswerValue)=>{
    update(q.key,v)
    if(q.kind!=='multi'&&index<QUESTIONS.length-1&&!customOpen&&!note)go(index+1)
  }
  const options=q.kind==='scale'?SCALE_LABELS.map((label,i)=>[i+1,label] as const):q.options
  useEffect(()=>{
    const warn=(event:BeforeUnloadEvent)=>{
      if(Object.keys(pending.current).length||inFlight.current){event.preventDefault();event.returnValue=''}
    }
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[])
  return <div className="mx-auto max-w-2xl scroll-mt-24">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-silver">
      <span>Question {index+1} of {QUESTIONS.length}</span>
      <span>{answeredShare(answers)}% of scored questions answered</span>
      <span aria-live="polite" className="flex items-center gap-1">
        {state==='saving'&&<><Loader2 className="size-3 animate-spin"/> Saving</>}
        {state==='saved'&&<><Check className="size-3 text-gold"/> Saved</>}
        {state==='error'&&<span className="text-red-300">Not saved</span>}
      </span>
    </div>
    <div role="progressbar" aria-label="Questionnaire position" aria-valuemin={0} aria-valuemax={QUESTIONS.length} aria-valuenow={index+1} className="h-1.5 overflow-hidden rounded-full bg-gunmetal">
      <div className="h-full rounded-full bg-gold transition-all" style={{width:((index+1)/QUESTIONS.length*100)+'%'}}/>
    </div>
    <div className="mt-5 flex flex-wrap gap-2" aria-label="Questionnaire sections">
      {SECTIONS.map(s=><button type="button" disabled={finishing} key={s.key} onClick={()=>go(QUESTIONS.findIndex(item=>item.section===s.key))} aria-current={s.key===q.section?'step':undefined} className={cn('rounded-pill border px-3 py-2 text-xs',s.key===q.section?'border-gold bg-gold/10 text-gold':'border-gunmetal text-silver')}>{s.title}</button>)}
    </div>
    <fieldset disabled={finishing} className="mt-6 min-w-0 rounded-card border border-gold/25 bg-carbon p-4 sm:p-6">
      <p className="text-xs uppercase tracking-wider text-gold">{section.title}</p>
      <h2 ref={heading} tabIndex={-1} className="mt-3 font-display text-xl font-semibold outline-none">{q.prompt}</h2>
      <p className="mt-2 text-sm text-silver">{q.kind==='multi'?'Select all that apply, then continue.':'Choose one answer to continue. All questions are optional.'}</p>
      {q.sensitive&&<div className="mt-4"><PrivacyNote>Voluntary. Answer only what you are comfortable sharing.</PrivacyNote></div>}
      <div className="mt-5 grid gap-2 sm:grid-cols-2" role="group" aria-label={q.prompt}>
        {options.map(([v,label])=>{
          const selected=q.kind==='multi'?Array.isArray(value)&&value.includes(String(v)):value===v
          return <button key={v} type="button" aria-pressed={selected} onClick={()=>{
            if(q.kind==='multi'){const list=Array.isArray(value)?value:[];update(q.key,selected?list.filter(x=>x!==v):[...list,String(v)])}
            else choose(v)
          }} className={cn('flex min-h-14 items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-gold',selected?'border-gold bg-gold/10 text-gold':'border-gunmetal text-pearl hover:border-gold/50')}>
            <span>{q.kind==='scale'?v+' · ':''}{label}</span>
            <span aria-hidden="true" className={cn('grid size-5 shrink-0 place-items-center rounded-full border',selected?'border-gold bg-gold text-on-gold':'border-silver/50')}>{selected&&<Check className="size-3"/>}</span>
          </button>
        })}
      </div>
      {q.kind!=='scale'&&<div className="mt-4">
        <button type="button" className="min-h-11 text-sm font-medium text-gold" onClick={()=>setCustomOpen(x=>!x)} aria-expanded={customOpen||!!note}>+ Other / add your own answer</button>
        {(customOpen||!!note)&&<><label className="block text-xs text-silver" htmlFor={'custom-'+q.key}>{autoShare?'Other '+q.prompt.toLowerCase():'Your own answer (private unless you choose to share; included in compatibility)'}</label><textarea id={'custom-'+q.key} value={note} maxLength={240} rows={3} onChange={e=>{update(customKey,e.target.value);if(autoShare)update(shareKey,e.target.value.trim()?'yes':null);else if(!e.target.value.trim()&&shareCustom)update(shareKey,null)}} placeholder={q.kind==='multi'?'e.g. cycling, pottery, other interests':'Describe your answer'} className="mt-2 w-full rounded-xl border border-gunmetal bg-obsidian p-3 text-sm text-pearl"/><p className="text-right text-xs text-silver">{note.length}/240</p><p className="text-xs text-silver">{q.kind==='multi'?'Separate each additional interest with a comma.':'Your custom answer takes precedence over the selected option for matching.'} Matching compares text, not inferred meaning.</p>{autoShare&&<p className="mt-2 text-xs text-silver">Included in compatibility and your Matrimony profile’s shared Interests section. Do not include phone numbers or email addresses.</p>}{!autoShare&&!!note.trim()&&<label className="mt-3 flex min-h-11 items-start gap-2 text-sm text-silver"><input className="mt-1 size-4 shrink-0 accent-[var(--km-gold)]" type="checkbox" checked={shareCustom} onChange={e=>update(shareKey,e.target.checked?'yes':null)}/><span>Show this custom answer on my Matrimony profile when this questionnaire section is shared. Do not include phone numbers or email addresses.</span></label>}</>}
      </div>}
      {value!==undefined&&<button type="button" className="mt-3 min-h-11 text-xs text-silver underline" onClick={()=>update(q.key,null)}>Clear selected answer</button>}
    </fieldset>
    {state==='error'&&<div className="mt-3 flex items-center justify-between gap-3 text-sm text-red-300"><span>Answers have not been saved. Retry before closing.</span><Button variant="outline" size="sm" onClick={()=>void flush()}>Retry save</Button></div>}
    <div className="mt-5 flex flex-wrap gap-3">
      <Button variant="outline" disabled={index===0||finishing} onClick={()=>go(index-1)}>Back</Button>
      {index<QUESTIONS.length-1?<Button className="flex-1" disabled={finishing} onClick={()=>go(index+1)}>{value===undefined&&!note?'Skip for now':'Continue'}</Button>:<Button className="flex-1" loading={finishing} onClick={()=>void finish()}>{doneLabel}</Button>}
    </div>
    {index<QUESTIONS.length-1&&<button type="button" disabled={finishing} onClick={()=>void finish()} className="mt-3 min-h-11 w-full text-sm text-silver underline">Save and finish later</button>}
  </div>
}

export function QuestionnairePage() {
  return (
    <GuestGate title="Kita Matrimony" body="Sign in to answer the compatibility questionnaire.">
      <Inner />
    </GuestGate>
  )
}
function Inner() {
  const { profile, loading, error, reload } = useMyMatrimony()
  return (
    <>
      <PageHeader title="Compatibility questionnaire" />
      <Page className="py-8 pb-16">
        <div className="mb-6">
          <PrivacyNote>Your answers are compared on the server. Members see compatibility explanations and only the answers you choose to share. Custom hobbies and sports are included automatically in your shared Interests section; other custom answers need their own sharing permission.</PrivacyNote>
        </div>
        {loading && <Skeleton className="h-96 rounded-card" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {!loading && !error && !profile && <NeedsProfile />}
        {profile && <QuestionnaireForm initial={profile.answers} onDone={() => history.back()} doneLabel="Save and close" />}
      </Page>
    </>
  )
}
