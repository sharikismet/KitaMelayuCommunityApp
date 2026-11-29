import { useState } from 'react'
import { Link } from 'react-router'
import { Eye, Pencil, Send, Trash2 } from 'lucide-react'
import { eventService, type KitaEvent } from '@/services/events'
import { Button } from '@/components/ui/Button'
import { Sheet } from '@/components/ui/Sheet'
import { useToast } from '@/components/ui/Toast'

/**
 * Publish / delete controls for an organisation draft. The database re-checks the
 * caller's organisation role, the organisation's verification and the event details.
 */
export function DraftActions({ e, onChanged, preview = true, verified }: { e: KitaEvent; onChanged: () => void; preview?: boolean; verified: boolean }) {
  const toast = useToast()
  const [busy, setBusy] = useState<'publish' | 'delete' | null>(null)
  const [confirm, setConfirm] = useState<'publish' | 'delete' | null>(null)

  const run = async (kind: 'publish' | 'delete') => {
    setBusy(kind)
    try {
      if (kind === 'publish') await eventService.publish(e.id)
      else await eventService.deleteDraft(e.id)
      toast(kind === 'publish' ? 'Event published' : 'Draft deleted')
      setConfirm(null)
      onChanged()
    } catch (err) {
      toast((err as Error).message)
    } finally {
      setBusy(null)
    }
  }

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={<Send className="size-3.5" />} disabled={!verified} onClick={() => setConfirm('publish')}>
          Publish
        </Button>
        {preview && (
          <Link to={`/events/${e.id}`}>
            <Button size="sm" variant="outline" icon={<Eye className="size-3.5" />}>
              Preview
            </Button>
          </Link>
        )}
        <Link to={`/events/${e.id}/edit`}>
          <Button size="sm" variant="outline" icon={<Pencil className="size-3.5" />}>
            Edit
          </Button>
        </Link>
        <Button size="sm" variant="ghost" className="border border-gunmetal" icon={<Trash2 className="size-3.5" />} onClick={() => setConfirm('delete')}>
          Delete draft
        </Button>
      </div>
      {!verified && <p className="mt-2 text-xs text-silver">Publishing is available once your organisation is verified.</p>}
      <Sheet open={!!confirm} onClose={() => setConfirm(null)} title={confirm === 'publish' ? 'Publish event' : 'Delete draft'}>
        <div className="flex flex-col gap-5">
          <p className="text-sm leading-relaxed text-silver">
            {confirm === 'publish'
              ? `“${e.title}” will appear immediately in Kita Events. Your organisation’s followers and members will be notified.`
              : `“${e.title}” will be permanently deleted. This cannot be undone.`}
          </p>
          <Button block variant={confirm === 'delete' ? 'danger' : 'primary'} loading={busy === confirm} onClick={() => confirm && run(confirm)}>
            {confirm === 'publish' ? 'Publish now' : 'Delete draft'}
          </Button>
        </div>
      </Sheet>
    </>
  )
}
