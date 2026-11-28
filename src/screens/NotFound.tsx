import { Link } from 'react-router'
import { Compass } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/primitives'

export function NotFound() {
  return (
    <div className="grid min-h-[70dvh] place-items-center pt-safe">
      <EmptyState
        icon={<Compass className="size-5" strokeWidth={1.5} />}
        title="This page has wandered off"
        body="The page you were looking for is not available."
        action={
          <Link to="/">
            <Button variant="outline">Return home</Button>
          </Link>
        }
      />
    </div>
  )
}
