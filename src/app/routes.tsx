import { createHashRouter } from 'react-router'
import { Root, RequireSession } from './Root'
import { AppShell } from '@/components/layout/AppShell'
import { Onboarding } from '@/screens/Onboarding'
import { Login, Register, VerifyEmail, ForgotPassword, ResetPassword } from '@/screens/auth/AuthScreens'
import { Home } from '@/screens/home/Home'
import { Explore, ModulePreview } from '@/screens/explore/Explore'
import { Matches } from '@/screens/matches/Matches'
import { Messages, Thread } from '@/screens/messages/Messages'
import { Profile } from '@/screens/profile/Profile'
import { EditProfile, PrivacySettings, DeleteAccount, Preferences } from '@/screens/profile/Settings'
import { NotFound } from '@/screens/NotFound'
import { JanazahFeed } from '@/screens/janazah/JanazahFeed'
import { JanazahDetail } from '@/screens/janazah/JanazahDetail'
import { JanazahForm } from '@/screens/janazah/JanazahForm'
import { MySubmissions } from '@/screens/janazah/MySubmissions'
import { Moderation } from '@/screens/janazah/Moderation'
import { JanazahAlerts } from '@/screens/janazah/Alerts'
import { Notifications } from '@/screens/notifications/Notifications'

// Hash routing keeps deep links working inside Capacitor's file-based WebView.
export const router = createHashRouter([
  {
    path: '/',
    Component: Root,
    children: [
      { path: 'welcome', Component: Onboarding },
      { path: 'auth/login', Component: Login },
      { path: 'auth/register', Component: Register },
      { path: 'auth/verify', Component: VerifyEmail },
      { path: 'auth/forgot', Component: ForgotPassword },
      { path: 'auth/reset', Component: ResetPassword },
      {
        Component: RequireSession,
        children: [
          {
            Component: AppShell,
            children: [
              { index: true, Component: Home },
              { path: 'explore', Component: Explore },
              { path: 'module/:slug', Component: ModulePreview },
              { path: 'janazah', Component: JanazahFeed },
              { path: 'janazah/new', element: <JanazahForm mode="new" /> },
              { path: 'janazah/mine', Component: MySubmissions },
              { path: 'janazah/moderation', Component: Moderation },
              { path: 'janazah/alerts', Component: JanazahAlerts },
              { path: 'janazah/:id', Component: JanazahDetail },
              { path: 'janazah/:id/edit', element: <JanazahForm mode="edit" /> },
              { path: 'janazah/:id/correct', element: <JanazahForm mode="correct" /> },
              { path: 'notifications', Component: Notifications },
              { path: 'matches', Component: Matches },
              { path: 'messages', Component: Messages },
              { path: 'messages/:id', Component: Thread },
              { path: 'profile', Component: Profile },
              { path: 'profile/edit', Component: EditProfile },
              { path: 'settings/privacy', Component: PrivacySettings },
              { path: 'settings/account', Component: DeleteAccount },
              { path: 'settings/preferences', Component: Preferences },
              { path: '*', Component: NotFound },
            ],
          },
        ],
      },
    ],
  },
])
