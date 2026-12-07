import { supabase, friendlyError } from '@/lib/supabase'
export type MediaAllowance={key:string;used:number;limit:number|null;remaining:number|null}
export async function myMediaAllowances():Promise<MediaAllowance[]>{
  const {data,error}=await supabase.rpc('my_media_allowances')
  if(error)throw friendlyError(error)
  return data as MediaAllowance[]
}
