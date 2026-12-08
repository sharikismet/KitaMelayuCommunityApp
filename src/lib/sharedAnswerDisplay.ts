import { OPTION_LABEL, QUESTIONS, SCALE_LABELS, SECTIONS, type Answers } from './compatibility'
/** Only render the server-filtered shared answers payload, not a member's private row. */
export function sharedAnswerGroups(answers:Answers){
 return SECTIONS.map(s=>({section:s.key,rows:QUESTIONS.filter(q=>q.section===s.key).flatMap(q=>{
  const v=answers[q.key]
  const custom=q.kind!=='scale'&&typeof answers['custom_'+q.key]==='string'?String(answers['custom_'+q.key]).trim():''
  const standard=v===undefined?'':q.kind==='scale'?SCALE_LABELS[Number(v)-1]??'':Array.isArray(v)?v.map(x=>OPTION_LABEL[x]??x).join(', '):OPTION_LABEL[String(v)]??String(v)
  const text=q.kind==='multi'?[standard,custom].filter(Boolean).join(', '):custom||standard
  return text?[{key:q.key,prompt:q.prompt,text}]:[]
 })})).filter(s=>s.rows.length)
}
