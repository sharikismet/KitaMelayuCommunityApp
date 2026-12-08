// Shared client/FCM lock-screen copy. Exact server notification kind only.
export function notificationCopy(kind:unknown):{title:string;body:string}{
 switch(kind){
  case 'janazah_published':return {title:'New Janazah announcement',body:'Open Kita Melayu for funeral details and arrangements.'}
  case 'janazah_moderation':return {title:'Janazah awaiting review',body:'A request requires your review.'}
  case 'janazah_condolence':return {title:'New condolence',body:'Open Kita Melayu to view the condolence.'}
  case 'janazah_approved':case 'janazah_rejected':case 'janazah_changes':case 'janazah_corrected':case 'janazah_cancelled':case 'janazah_correction_approved':case 'janazah_correction_rejected':
   return {title:'Janazah announcement update',body:'Open Kita Melayu for the latest information.'}
  case 'matrimony_match':return {title:'New Matrimony match',body:'Open Kita Melayu to view your latest match.'}
  case 'matrimony_interest':return {title:'New Matrimony interest',body:'Someone has expressed interest. Open Kita Melayu to review.'}
  case 'matrimony_accepted':return {title:'New Matrimony match',body:'Your interest was accepted. Open Kita Melayu to view your introduction.'}
  case 'matrimony_declined':case 'matrimony_ended':case 'matrimony_photos':case 'matrimony_moderation':case 'matrimony_family_invite':case 'matrimony_family_response':case 'matrimony_family_permissions':
   return {title:'Matrimony update',body:'Open Kita Melayu to view the details.'}
  case 'matrimony_verification':return {title:'Matrimony verification update',body:'Open Kita Melayu to view the result.'}
  case 'matrimony_review':return {title:'Matrimony application update',body:'Open Kita Melayu to view your application.'}
  case 'matrimony_staff_application':return {title:'Matrimony application awaiting approval',body:'A request requires your review.'}
  case 'matrimony_staff_verification':return {title:'Verification awaiting approval',body:'A request requires your review.'}
  case 'community_message':case 'matrimony_message':return {title:'New message activity',body:'Open Kita Melayu to view your messages.'}
  case 'event_reminder':return {title:'Upcoming event reminder',body:'An event you registered for is approaching.'}
  case 'event_cancelled':return {title:'Event cancelled',body:'Open Kita Melayu for the latest details.'}
  case 'event_updated':return {title:'Event details changed',body:'Check the updated event information.'}
  case 'event_registered':case 'event_waitlist_promoted':return {title:'Event registration confirmed',body:'Open Kita Melayu to view your registration.'}
  case 'event_waitlisted':case 'event_registration_cancelled':return {title:'Event registration update',body:'Open Kita Melayu to view your registration.'}
  case 'event_moderation':return {title:'Event awaiting approval',body:'A request requires your review.'}
  case 'association_new_event':return {title:'New community event',body:'Explore the new event in Kita Melayu.'}
  case 'event_approved':case 'event_rejected':return {title:'Event submission update',body:'Open Kita Melayu for the latest details.'}
  case 'connection_request':return {title:'New connection request',body:'Someone has requested to connect with you.'}
  case 'connection_accepted':return {title:'Connection request accepted',body:'Open Kita Melayu to view your connections.'}
  case 'platform_announcement':return {title:'Community announcement',body:'View the latest community announcement.'}
  case 'community_comment':return {title:'New comment on your post',body:'Open Kita Melayu to view the comment.'}
  case 'community_reaction':return {title:'New reaction to your post',body:'Open Kita Melayu to view the reaction.'}
  case 'group_invitation':return {title:'New group invitation',body:'Open Kita Melayu to view your invitation.'}
  case 'group_membership':return {title:'Group membership update',body:'Open Kita Melayu to view the details.'}
  case 'association_verification_request':return {title:'Organisation awaiting verification',body:'A request requires your review.'}
  case 'association_verified':case 'association_rejected':case 'association_join_request':case 'association_membership_approved':case 'association_membership_declined':case 'association_role':case 'association_ownership_offer':case 'association_ownership_transferred':
   return {title:'Organisation update',body:'Open Kita Melayu to view the details.'}
  case 'service_review':return {title:'Submission review update',body:'Open Kita Melayu to view the result.'}
  case 'account_restriction':case 'account_reinstated':return {title:'Account update',body:'Open Kita Melayu to view the details.'}
  default:return {title:'Kita Melayu notification',body:'Open Kita Melayu to view your notifications.'}
 }
}
