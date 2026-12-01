import { createHashRouter, Navigate } from 'react-router'
import { Root, RequireSession } from './Root'
import { AppShell } from '@/components/layout/AppShell'
import { RouteError } from '@/components/layout/RouteError'
import { Onboarding } from '@/screens/Onboarding'
import { Login, Register, VerifyEmail, ForgotPassword, ResetPassword } from '@/screens/auth/AuthScreens'
import { Home } from '@/screens/home/Home'
import { Explore, ModulePreview } from '@/screens/explore/Explore'
import { Matches } from '@/screens/matches/Matches'
import { MatrimonySetup } from '@/screens/matches/Setup'
import { MatrimonyProfilePage } from '@/screens/matches/ProfileForm'
import { QuestionnairePage } from '@/screens/matches/Questionnaire'
import { PreferencesPage } from '@/screens/matches/PreferencesForm'
import { PhotosPage } from '@/screens/matches/Photos'
import { VerificationPage } from '@/screens/matches/Verification'
import { ProfileView, SelfPreview } from '@/screens/matches/ProfileView'
import { MatrimonySettings } from '@/screens/matches/MatrimonySettings'
import { FamilyPage, FamilyViewPage } from '@/screens/matches/Family'
import { MatrimonySafety } from '@/screens/matches/Safety'
import { MatrimonyModeration } from '@/screens/matches/Moderation'
import { Messages, Thread } from '@/screens/messages/Messages'
import { Profile } from '@/screens/profile/Profile'
import { EditProfile, PrivacySettings, DeleteAccount, Preferences } from '@/screens/profile/Settings'
import { AccountHub, AccountSecurity, Help } from '@/screens/profile/Account'
import { NotFound } from '@/screens/NotFound'
import { JanazahFeed } from '@/screens/janazah/JanazahFeed'
import { JanazahDetail } from '@/screens/janazah/JanazahDetail'
import { JanazahForm } from '@/screens/janazah/JanazahForm'
import { MySubmissions } from '@/screens/janazah/MySubmissions'
import { Moderation } from '@/screens/janazah/Moderation'
import { JanazahAlerts } from '@/screens/janazah/Alerts'
import { Notifications } from '@/screens/notifications/Notifications'
import { EventsFeed } from '@/screens/events/EventsFeed'
import { EventDetail } from '@/screens/events/EventDetail'
import { EventForm } from '@/screens/events/EventForm'
import { EventTicket } from '@/screens/events/EventTicket'
import { EventManage } from '@/screens/events/EventManage'
import { EventDrafts } from '@/screens/events/EventDrafts'
import { MyEvents } from '@/screens/events/MyEvents'
import { AssociationsDirectory } from '@/screens/associations/Directory'
import { AssociationProfile } from '@/screens/associations/AssociationProfile'
import { AssociationForm } from '@/screens/associations/AssociationForm'
import { AssociationManage } from '@/screens/associations/AssociationManage'
import { AssociationModeration } from '@/screens/associations/AssociationModeration'
import { RootsHome } from '@/screens/roots/RootsHome'
import { TreeCreatePage } from '@/screens/roots/TreeCreate'
import { TreeViewPage } from '@/screens/roots/TreeView'
import { PersonDetailPage } from '@/screens/roots/PersonDetail'
import { TreeSettingsPage } from '@/screens/roots/TreeSettings'
import { InvitationsPage } from '@/screens/roots/Invitations'
import { DiscoverPage } from '@/screens/roots/Discover'
import { ConnectionsPage } from '@/screens/roots/Connections'
import { CalculatorPage } from '@/screens/roots/Calculator'
import { HowRelatedPage } from '@/screens/roots/HowRelated'
import { ArchivePage, PlacesPage, TimelinePage } from '@/screens/roots/Heritage'
import { ImportExportPage } from '@/screens/roots/ImportExport'
import { RootsPrivacyPage } from '@/screens/roots/RootsPrivacy'
import { RootsModerationPage } from '@/screens/roots/RootsModeration'
import { CommunityFeed } from '@/screens/community/Feed'
import { GroupCreate, GroupDetail, GroupManage, GroupsPage } from '@/screens/community/Groups'
import { ConnectionsPage as MemberConnections, MemberProfile } from '@/screens/community/Connections'
import { CommunityThread } from '@/screens/community/CommunityMessages'
import { CommunityModeration } from '@/screens/community/Moderation'
import { AdminLayout } from '@/screens/admin/AdminLayout'
import { AdminDashboard } from '@/screens/admin/Dashboard'
import { AdminMembers } from '@/screens/admin/Members'
import { AdminModeration } from '@/screens/admin/Moderation'
import { AdminAnnouncements } from '@/screens/admin/Announcements'
import { AdminModules } from '@/screens/admin/Modules'
import { AdminSettings } from '@/screens/admin/Settings'
import { AdminAudit } from '@/screens/admin/Audit'
import { AdminHealth } from '@/screens/admin/Health'
import { AdminServicesModeration } from '@/screens/admin/ServicesModeration'
import { Sahabat, ServiceDetail, ServiceDirectory, ServiceForm } from '@/screens/services/Services'

// Hash routing keeps deep links working inside Capacitor's file-based WebView.
export const router = createHashRouter([
  {
    path: '/',
    Component: Root,
    ErrorBoundary: RouteError,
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
              {
                // Errors inside a module render here, inside the shell, so navigation keeps working.
                ErrorBoundary: RouteError,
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
              { path: 'events', Component: EventsFeed },
              { path: 'events/new', element: <EventForm mode="new" /> },
              { path: 'events/mine', Component: MyEvents },
              { path: 'events/drafts', Component: EventDrafts },
              // Former platform approval queue: routine events are now published by organisations.
              { path: 'events/moderation', element: <Navigate to="/events/drafts" replace /> },
              { path: 'events/:id', Component: EventDetail },
              { path: 'events/:id/edit', element: <EventForm mode="edit" /> },
              { path: 'events/:id/ticket', Component: EventTicket },
              { path: 'events/:id/manage', Component: EventManage },
              { path: 'associations', Component: AssociationsDirectory },
              { path: 'associations/new', element: <AssociationForm mode="new" /> },
              { path: 'associations/moderation', Component: AssociationModeration },
              { path: 'associations/:id', Component: AssociationProfile },
              { path: 'associations/:id/edit', element: <AssociationForm mode="edit" /> },
              { path: 'associations/:id/manage', Component: AssociationManage },
              { path: 'matches', Component: Matches },
              { path: 'matches/setup', Component: MatrimonySetup },
              { path: 'matches/profile', Component: MatrimonyProfilePage },
              { path: 'matches/preview', Component: SelfPreview },
              { path: 'matches/questionnaire', Component: QuestionnairePage },
              { path: 'matches/preferences', Component: PreferencesPage },
              { path: 'matches/photos', Component: PhotosPage },
              { path: 'matches/verification', Component: VerificationPage },
              { path: 'matches/settings', Component: MatrimonySettings },
              { path: 'matches/family', Component: FamilyPage },
              { path: 'matches/family/:id', Component: FamilyViewPage },
              { path: 'matches/safety', Component: MatrimonySafety },
              { path: 'matches/moderation', Component: MatrimonyModeration },
              { path: 'matches/p/:pid', Component: ProfileView },
              { path: 'roots', Component: RootsHome },
              { path: 'roots/new', Component: TreeCreatePage },
              { path: 'roots/trees/:treeId', Component: TreeViewPage },
              { path: 'roots/trees/:treeId/people/:personId', Component: PersonDetailPage },
              { path: 'roots/trees/:treeId/settings', Component: TreeSettingsPage },
              { path: 'roots/trees/:treeId/collaborators', element: <Navigate to="../settings?tab=collaborators" relative="path" replace /> },
              { path: 'roots/invitations', Component: InvitationsPage },
              { path: 'roots/discover', Component: DiscoverPage },
              { path: 'roots/connections', Component: ConnectionsPage },
              { path: 'roots/calculator', Component: CalculatorPage },
              { path: 'roots/related', Component: HowRelatedPage },
              { path: 'roots/archive', Component: ArchivePage },
              { path: 'roots/timeline', Component: TimelinePage },
              { path: 'roots/places', Component: PlacesPage },
              { path: 'roots/gedcom', Component: ImportExportPage },
              { path: 'roots/privacy', Component: RootsPrivacyPage },
              { path: 'roots/moderation', Component: RootsModerationPage },
              { path: 'module/family-tree', element: <Navigate to="/roots" replace /> },
              { path: 'community', Component: CommunityFeed },
              { path: 'community/posts/:postId', Component: CommunityFeed },
              { path: 'groups', Component: GroupsPage },
              { path: 'groups/new', Component: GroupCreate },
              { path: 'groups/:id', Component: GroupDetail },
              { path: 'groups/:id/manage', Component: GroupManage },
              { path: 'connections', Component: MemberConnections },
              { path: 'members/:id', Component: MemberProfile },
              { path: 'community/moderation', Component: CommunityModeration },
              { path: 'messages', Component: Messages },
              { path: 'messages/community/:id', Component: CommunityThread },
              { path: 'messages/:id', Component: Thread },
              { path: 'profile', Component: Profile },
              { path: 'profile/edit', Component: EditProfile },
              { path: 'settings/privacy', Component: PrivacySettings },
              { path: 'settings/account', Component: DeleteAccount },
              { path: 'settings/preferences', Component: Preferences },
              { path: 'settings/security', Component: AccountSecurity },
              { path: 'account', Component: AccountHub },
              { path: 'help', Component: Help },
              { path:'admin',Component:AdminLayout,children:[
                {index:true,Component:AdminDashboard},
                {path:'members',Component:AdminMembers},
                {path:'roles',element:<AdminMembers rolesOnly/>},
                {path:'approvals',element:<AdminModeration approvalsOnly/>},
                {path:'moderation',Component:AdminModeration},
                {path:'announcements',Component:AdminAnnouncements},
                {path:'modules',Component:AdminModules},
                {path:'settings',Component:AdminSettings},
                {path:'audit',Component:AdminAudit},
                {path:'health',Component:AdminHealth},
                {path:'services/:module',Component:AdminServicesModeration},
              ]},
              { path: 'sahabat', Component: Sahabat },
              { path: ':module/new', Component: ServiceForm },
              { path: ':module/:id/edit', Component: ServiceForm },
              { path: ':module/:id', Component: ServiceDetail },
              { path: ':module', Component: ServiceDirectory },
              { path: '*', Component: NotFound },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
])
