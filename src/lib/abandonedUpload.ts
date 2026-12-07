import { supabase } from '@/lib/supabase'
/** Best effort only. Never delete bytes after an ambiguous write failure:
 * the server may have committed the record before the response was lost. */
export async function queueAbandonedUpload(bucket:'avatars'|'janazah-photos',path:string){
  try{await supabase.rpc('queue_my_abandoned_upload',{_bucket:bucket,_path:path})}catch{/* A network failure cannot confirm a queue entry. */}
}
