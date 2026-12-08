export function TypingBubble(){
 return <div role="status" aria-label="Someone is typing" className="self-start rounded-3xl rounded-bl-md border border-gunmetal bg-carbon px-4 py-3">
  <span className="sr-only">Typing…</span>
  <span aria-hidden="true" className="flex h-4 items-center gap-1.5">{[0,1,2].map(i=><span key={i} className="size-2 animate-bounce rounded-full bg-gold/80 motion-reduce:animate-none" style={{animationDelay:i*150+'ms'}}/>)}</span>
 </div>
}
