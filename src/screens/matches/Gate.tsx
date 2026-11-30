import { Link } from 'react-router'
import { Heart } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { EmptyState } from '@/components/ui/primitives'

export function NeedsProfile() {
  return (
    <EmptyState
      icon={<Heart className="size-5" strokeWidth={1.5} />}
      title="No matrimonial profile yet"
      body="Kita Matrimony is optional and separate from your community profile. Create a profile to use this page."
      action={
        <Link to="/matches">
          <Button>Learn about Kita Matrimony</Button>
        </Link>
      }
    />
  )
}
