import {useState} from 'react'
import {useNavigate} from 'react-router'
import {Trash2} from 'lucide-react'
import {matrimonyService,type MyMatrimonyProfile} from '@/services/matrimony'
import {Button} from '@/components/ui/Button'
import {Field} from '@/components/ui/Field'
import {Card} from '@/components/ui/primitives'
import {useToast} from '@/components/ui/Toast'
import {ConfirmSheet} from './shared'
export function DeleteMatrimony({profile}:{profile:MyMatrimonyProfile}){
 const [del,setDel]=useState(false)
 const [confirmText,setConfirmText]=useState('')
 const nav=useNavigate(),toast=useToast()
 return <section className="mt-10">
 <h2 className="mb-3 text-xs uppercase tracking-wider text-silver">Matrimonial account</h2>
 <Card className="p-4">          <div className="flex flex-wrap items-center gap-4 border-t border-gunmetal pt-4">
            <p className="flex-1 text-sm text-silver">Permanently delete your matrimonial profile, answers, photographs, interests and introductions. Your community account is kept.</p>
            <Button size="sm" variant="danger" icon={<Trash2 className="size-4" />} onClick={() => setDel(true)}>
              Delete
            </Button>
          </div></Card>
       <ConfirmSheet
        open={del}
        onClose={() => setDel(false)}
        title="Delete matrimonial profile"
        tone="danger"
        confirm="Delete permanently"
        body="This removes your matrimonial profile, questionnaire answers, preferences, photographs, saved profiles, interests, introductions and private matrimonial conversations. Stored photographs and verification documents are queued for secure removal. Removal may not be immediate. People you were introduced to will be told an introduction has ended. This cannot be undone."
        onConfirm={async () => {
          if (confirmText.trim().toUpperCase() !== 'DELETE') throw new Error('Type DELETE to confirm.')
          await matrimonyService.deleteProfile(profile.public_id)
          toast('Your matrimonial profile has been deleted')
          nav('/matches', { replace: true })
        }}
      >
        <Field label="Type DELETE to confirm" value={confirmText} onChange={(e) => setConfirmText(e.target.value)} autoCapitalize="characters" />
      </ConfirmSheet>
 </section>
}
