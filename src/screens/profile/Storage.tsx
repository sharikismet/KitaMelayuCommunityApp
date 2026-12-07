import { useApp } from '@/app/AppContext'
import { GuestGate } from '@/components/GuestGate'
import { Page, PageHeader } from '@/components/layout/PageHeader'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { Button } from '@/components/ui/Button'
import { useAsync } from '@/hooks/useAsync'
import { myMediaAllowances } from '@/services/storageAllowances'
const labels:Record<string,string>={avatars:'Profile photographs','community-media':'Community media','services-media':'Service listing media','janazah-photos':'Janazah photographs','matrimony-photos':'Matrimony photographs'}
export function MyStorage(){
  const {session}=useApp()
  return <GuestGate title="My storage" body="Sign in to view your own upload allowances."><StorageContent key={session?.user?.id??'guest'}/></GuestGate>
}
function StorageContent(){
  const q=useAsync(myMediaAllowances)
  return <><PageHeader title="My storage"/><Page className="flex flex-col gap-4 py-6 pb-14">
    <p className="text-sm text-silver">Personal stored-file allowances. Successful removal frees a slot; pending and abandoned uploads still count. Shared family trees, events and organisations have separate limits.</p>
    <Button variant="outline" size="sm" disabled={q.loading} onClick={q.reload}>Refresh allowances</Button>
    {q.loading&&<Skeleton className="h-32 rounded-card"/>}
    {q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    {!q.loading&&!q.error&&q.data?.map(c=><Card key={c.key} className="p-4"><h2 className="text-sm font-medium">{labels[c.key]??c.key}</h2><p className="mt-2 text-sm">{c.used} stored{c.limit!==null?' / '+c.limit+' files':''}</p>
      {c.limit!==null&&<progress className="mt-2 h-2 w-full accent-[var(--km-gold)]" aria-label={(labels[c.key]??c.key)+' used'} max={c.limit} value={Math.min(c.used,c.limit)}/>}
      <p className="mt-2 text-xs text-silver">{c.remaining===null?'No additional file-count cap':c.remaining===0?'Limit reached — remove unused media or contact support.':c.remaining+' upload slots remaining'}</p></Card>)}
    <p className="text-xs text-silver">These are file counts, not a guarantee of available storage bytes. Upload permissions and project capacity still apply.</p>
  </Page></>
}
