import { RouterProvider } from 'react-router'
import { router } from './routes'
import { AppProvider } from './AppContext'
import { ToastProvider } from '@/components/ui/Toast'

export default function App() {
  return (
    <AppProvider>
      <ToastProvider>
        <RouterProvider router={router} />
      </ToastProvider>
    </AppProvider>
  )
}
