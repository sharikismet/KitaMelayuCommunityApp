import { Link } from 'react-router'
import { Button } from '@/components/ui/Button'
import { Card, ErrorState, Skeleton } from '@/components/ui/primitives'
import { useAsync } from '@/hooks/useAsync'
import { rootsService, type DirectoryBranch, type Person } from '@/services/roots'

export function BranchCard({branch}:{branch:DirectoryBranch}){
  return <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-gunmetal p-3">
    <p className="break-words text-sm font-medium">{branch.name}</p>
    {branch.matched_surname&&<p className="text-xs text-gold">Possible surname connection: {branch.matched_surname}</p>}
    <p className="text-xs text-silver">{branch.has_shared_people?'Shared family records available':branch.has_historical_records?'Shared historical records available':'Shared branch name; no historical records published yet'}</p>
    <div className="flex flex-wrap gap-2">
      <Link to={'/roots/directory/'+branch.id}><Button size="sm" variant="outline">View family branch</Button></Link>
      {branch.contact_member_id&&<Link to={'/members/'+branch.contact_member_id}><Button size="sm" variant="ghost">Contact family owner</Button></Link>}
    </div>
  </div>
}

export function BranchMatches({tree,person,version}:{tree:string;person?:Person;version?:string}){
  const q=useAsync(()=>rootsService.branchMatches(tree,person?.id),[tree,person?.id,person?.version,version])
  const surnames=[...new Set([person?.surname,person?.birth_surname].filter((v):v is string=>!!v))]
  return <Card className="flex min-w-0 flex-col gap-3 p-4">
    <p className="text-sm font-medium text-gold">Possible family surname connections</p>
    <p className="text-xs text-silver">Includes current and birth surnames, even for living relatives. These are leads, not confirmed relationships.</p>
    {q.loading&&<Skeleton className="h-10"/>}{q.error&&<ErrorState message={q.error.message} onRetry={q.reload}/>}
    {!q.loading&&!q.error&&q.data?.length===0&&<p className="text-xs text-silver">No other shared branches match yet. A family owner must enable sharing before their branch can be found.</p>}
    {!q.loading&&!q.error&&q.data?.slice(0,6).map(b=><BranchCard key={b.id+':'+b.matched_surname} branch={b}/>)}
    {!!q.data&&q.data.length>6&&<p className="text-xs text-silver">Showing the first six leads. Search a particular surname to see more.</p>}
    <div className="flex flex-wrap gap-2">{surnames.map(name=><Link key={name} to={'/connections?q='+encodeURIComponent(name)}><Button size="sm" variant="outline">Find {name} members</Button></Link>)}</div>
    <Link to="/roots/discover?tab=directory" className="self-start text-xs text-gold">Search family surnames</Link>
    <Button size="sm" variant="ghost" className="self-start" onClick={q.reload}>Refresh surname matches</Button>
  </Card>
}
