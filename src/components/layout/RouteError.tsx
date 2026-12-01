import { Link, isRouteErrorResponse, useLocation, useRouteError } from 'react-router'
import { Home, RotateCcw } from 'lucide-react'
import { Logo, Wordmark } from '@/components/brand/Logo'
import { Songket } from '@/components/brand/Songket'
import { Button } from '@/components/ui/Button'

const MODULES: [RegExp, string, string][] = [
  [/^\/matches/, '/matches', 'Kita Matrimony'],
  [/^\/messages/, '/messages', 'Messages'],
  [/^\/events/, '/events', 'Kita Events'],
  [/^\/janazah/, '/janazah', 'Kita Janazah'],
  [/^\/associations/, '/associations', 'Organisations'],
  [/^\/(profile|settings|account)/, '/profile', 'Your profile'],
]

/**
 * Branded route error boundary. Shows a calm message and safe ways forward; never exposes stack
 * traces, tokens or database details in production. Development builds show diagnostics.
 */
export function RouteError() {
  const error = useRouteError()
  const { pathname } = useLocation()
  const notFound = isRouteErrorResponse(error) && error.status === 404
  const module = MODULES.find(([re]) => re.test(pathname))
  if (import.meta.env.DEV) console.error('[Kita Melayu] route error', error)
  const detail = error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : isRouteErrorResponse(error) ? `${error.status} ${error.statusText}` : String(error)

  return (
    <div className="relative flex min-h-[80dvh] flex-col items-center justify-center overflow-hidden px-8 py-16 pt-safe text-center">
      <Songket opacity={0.05} className="[mask-image:radial-gradient(circle,black,transparent_65%)]" />
      <div className="relative flex items-center gap-3">
        <Logo size={40} />
        <Wordmark />
      </div>
      <h1 className="relative mt-10 font-brand text-2xl tracking-wide">{notFound ? 'Page not found' : 'Something went wrong'}</h1>
      <p className="relative mt-3 max-w-sm text-sm leading-relaxed text-silver">
        {notFound ? 'This page does not exist or is no longer available.' : 'We could not show this page. Your information is safe. Please try again, or return to a familiar place.'}
      </p>
      <div className="relative mt-8 flex flex-wrap justify-center gap-3">
        {!notFound && (
          <Button icon={<RotateCcw className="size-4" />} onClick={() => window.location.reload()}>
            Try again
          </Button>
        )}
        {module && module[1] !== pathname && (
          <Link to={module[1]}>
            <Button variant="outline">Back to {module[2]}</Button>
          </Link>
        )}
        <Link to="/">
          <Button variant="outline" icon={<Home className="size-4" />}>
            Return to Home
          </Button>
        </Link>
      </div>
      {import.meta.env.DEV && (
        <details className="relative mt-10 max-w-2xl text-left">
          <summary className="cursor-pointer text-xs text-silver">Developer diagnostics (development builds only)</summary>
          <pre className="mt-3 max-h-80 overflow-auto whitespace-pre-wrap rounded-2xl border border-gunmetal bg-graphite p-4 text-[0.7rem] text-silver">{detail}</pre>
        </details>
      )}
    </div>
  )
}
