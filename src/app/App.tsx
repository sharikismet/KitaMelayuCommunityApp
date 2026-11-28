import { RouterProvider } from 'react-router'
import { router } from './routes'
import { AppProvider } from './AppContext'
import { NotificationsProvider } from './Notifications'
import { ToastProvider } from '@/components/ui/Toast'

export default function App() {
  return (
    <AppProvider>
      <NotificationsProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </NotificationsProvider>
    </AppProvider>
  )
}
