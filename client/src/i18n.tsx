// FixMe internationalisation + theme preferences.
//
// Three interface languages (English, French, Arabic) and a manual
// light/dark theme. Both choices persist in localStorage; first visit
// follows the browser language and the system colour scheme. Arabic
// switches the document to RTL. User-written content (names, bios, request
// text, quotes, reviews) is data, not interface copy, so it stays in the
// language it was written in.

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { Globe, Moon, Sun } from "lucide-react";

export type Lang = "en" | "fr" | "ar";
export type Theme = "light" | "dark";

const LOCALES: Record<Lang, string> = { en: "en-US", fr: "fr-FR", ar: "ar" };

const en: Record<string, string> = {
  language: "Language", theme: "Theme", lightMode: "Light mode", darkMode: "Dark mode",
  switchToDark: "Switch to dark mode", switchToLight: "Switch to light mode",
  login: "Log in", getStarted: "Get started", signUp: "Sign up", logout: "Log out",
  back: "Back", cancel: "Cancel", save: "Save", edit: "Edit", delete: "Delete",
  close: "Close", verified: "Verified", verifiedTechnician: "Verified technician",
  new: "New", fromPrice: "from {price}", day: "{n} day", days: "{n} days",
  byName: "by {name}", locationNotSet: "Location not set", noLocation: "No location",
  all: "All", somethingWrong: "Something went wrong. Please try again.",
  "role.customer": "Customer", "role.technician": "Technician", "role.admin": "Administrator",
  "roles.customer": "Customers", "roles.technician": "Technicians", "roles.admin": "Admins",
  "status.pending": "Pending", "status.offers_received": "Offers received",
  "status.accepted": "Accepted", "status.in_progress": "In progress",
  "status.completed": "Completed", "status.cancelled": "Cancelled",
  "quoteStatus.pending": "Pending", "quoteStatus.accepted": "Accepted",
  "quoteStatus.rejected": "Rejected", "quoteStatus.withdrawn": "Withdrawn",
  "category.Phone": "Phone", "category.Laptop": "Laptop", "category.Tablet": "Tablet",
  "category.Console": "Console", "category.Audio": "Audio", "category.Wearable": "Wearable",
  "category.Other": "Other",
  ratedOutOf5: "Rated {value} out of 5",
  offerOne: "{n} offer · from {price}", offerOther: "{n} offers · from {price}",
  finalAmount: "Final {price}", sentAgo: "Sent {time}",
  // Landing
  fixpertEyebrow: "Meet Fixpert · AI diagnosis assistant",
  fixpertTitle: "Sharp eyes on every fault.",
  fixpertSub: "Describe the symptoms. Fixpert explains likely causes, a cautious price range, and drafts your request.",
  fixpertPoint1: "Possible causes, in plain language",
  fixpertPoint2: "A cautious estimate — never a guaranteed price",
  fixpertPoint3: "A ready-to-send request draft",
  fixpertCta: "Ask Fixpert",
  fixpertHint: "Tap me to diagnose your device.",
  fixpertOpen: "Open Fixpert, the AI assistant",
  heroA: "Broken Device?", heroB: "Let's Fix It.", heroNearby: "nearby",
  heroC: ", at a price you ", heroCompare: "compare first", heroD: ".",
  heroSub: "Describe the problem. Compare quotes. Track the repair to the final price.",
  requestRepair: "Request a repair", statReviews: "customer reviews", mascotWaving: "Fixpert, the FixMe assistant falcon",
  fixHi: "Hi, I'm Fixpert.",
  fixIntro: "Tell me what's wrong with your device and I'll help you describe it clearly — estimates are a guide, never a guarantee.",
  assistantEstimate: "Assistant estimate {range}", assistantEstimateLabel: "Assistant estimate",
  estimateOnlyNote: "estimate only, final price confirmed by the technician",
  compareTheseQuotes: "Compare these quotes", verifiedTechsNearYou: "Verified technicians near you",
  loginToRequestQuotes: "Log in to request quotes",
  findTechnician: "Find a Technician", tryAiDiagnosis: "Try AI Diagnosis",
  loginForAi: "Log in to ask Fixpert.",
  explodedPhoneLabel: "Exploded smartphone with display, motherboard, battery, cameras and rear panel floating apart against black",
  explodeControl: "Exploded view", explodeAuto: "Auto", dragHint: "Drag to explore",
  partDisplay: "Display", partFrame: "Frame", partMotherboard: "Motherboard",
  partBattery: "Battery", partCamera: "Cameras", partRear: "Rear panel",
  partSpeaker: "Speaker", partConnectors: "Connectors",
  insideTitle: "Inside every repair",
  insideSub: "Display, motherboard, battery, cameras — the anatomy our technicians open and bring back to life.",
  deviceLaptopTitle: "Laptop, layer by layer",
  deviceLaptopBody: "Every layer inspected before a quote is written.",
  deviceLaptopLabel: "Disassembled laptop motherboard, hard drive and keyboard laid out for repair",
  deviceTabletTitle: "Precision repair, up close",
  deviceTabletBody: "Board-level work that saves devices other shops call unfixable.",
  deviceTabletLabel: "Technician micro-soldering a smartphone motherboard under a microscope",
  devicePhoneTitle: "Smartphone internals",
  devicePhoneBody: "Separated layer by layer, exactly as on the bench.",
  devicePhoneLabel: "Exploded smartphone layers floating against a black background",
  howTitle: "How FixMe works", howSub: "Four steps. No phone tag. No surprise prices.",
  step1Title: "Describe the problem",
  step1Body: "Ask Fixpert, or write the request yourself.",
  step2Title: "See nearby technicians",
  step2Body: "Specialties, services and reviews — on a map and in a list.",
  step3Title: "Compare quotes side by side",
  step3Body: "Price, turnaround, inclusions, ratings. Side by side.",
  step4Title: "Track the repair to the final price",
  step4Body: "From accepted to completed, final price recorded.",
  forCustomers: "For customers",
  custPoint1: "Possible causes before you commit",
  custPoint2: "A cautious estimate, labelled as one",
  custPoint3: "Quotes you can actually compare",
  custPoint4: "Progress and final price in one place",
  createCustomerAccount: "Create a customer account",
  forTechnicians: "For technicians",
  techPoint1: "Profile, specialties, service area",
  techPoint2: "Requests matched to your devices",
  techPoint3: "Quote on your terms, one job queue",
  techPoint4: "Reviews that build your reputation",
  joinTechnician: "Join as a technician",
  meetTechs: "Meet the technicians", meetTechsSub: "Verified technicians.",
  faqTitle: "Questions, answered honestly",
  faq1Q: "Is the assistant's price the price I'll pay?",
  faq1A: "No. Fixpert estimates from your description; the technician confirms the price in their quote.",
  faq3Q: "How are technicians verified?",
  faq3A: "An admin reviews each technician before the verified badge appears.",
  faq4Q: "What if a quote changes?",
  faq4A: "Quotes and final prices stay recorded on the request. Report any issue from the request page.",
  // Auth
  authHeadline1: "Repair,", authHeadline2: "reimagined.",
  authTagline: "One account for every repair.", newToFixMe: "New to FixMe?",
  showPassword: "Show password", hidePassword: "Hide password",
  backToFixMe: "Back to FixMe",
  loginTitle: "Log in", loginSub: "Welcome back to FixMe.",
  email: "Email", password: "Password", yourPassword: "Your password", loggingIn: "Logging in…",
  forgotPassword: "Forgot password?", createAccount: "Create an account",
  welcomeBack: "Welcome back.", signupTitle: "Create your account", signupSub: "First, who are you on FixMe?",
  accountType: "Account type", customerDesc: "I need a device repaired",
  technicianDesc: "I repair devices for customers",
  fullName: "Full name", yourName: "Your name", passwordHint6: "At least 6 characters.",
  choosePassword: "Choose a password", serviceArea: "Service area", yourArea: "Your area",
  areaPlaceholder: "e.g. Downtown Austin", creatingAccount: "Creating account…",
  createCustomerBtn: "Create customer account", createTechnicianBtn: "Create technician account",
  alreadyAccount: "Already have an account?",
  accountCreatedTech: "Account created. An admin verifies technician accounts.",
  accountCreatedCustomer: "Account created — welcome to FixMe.",
  forgotTitle: "Forgot your password?", forgotSub: "No email is sent — use the on-screen code below.",
  getResetCode: "Get my reset code", checking: "Checking…",
  yourResetCode: "Your reset code is", resetCode: "Reset code", pasteCode: "Paste the code above",
  newPassword: "New password", chooseNewPassword: "Choose a new password",
  confirmNewPassword: "Confirm new password", repeatNewPassword: "Repeat the new password",
  setNewPassword: "Set new password", resetting: "Resetting…",
  passwordResetDone: "Your password has been reset. Log in with your new password.",
  goToLogin: "Go to log in", backToLogin: "Back to log in",
  errPasswordShort: "Choose a password of at least 6 characters.",
  errPasswordMismatch: "The two passwords don't match.",
  toastPasswordReset: "Password reset. Log in with your new password.",
  // Shared request/quote pieces
  timelineSent: "Request sent", timelineOffers: "Offers received", timelineAccepted: "Quote accepted",
  timelineInProgress: "Repair in progress", timelineCompleted: "Completed",
  requestCancelled: "This request was cancelled.", repairProgress: "Repair progress: {status}",
  lowestPrice: "Lowest price", fastest: "Fastest", bestRated: "Best rated",
  quotedPrice: "quoted price", turnaround: "Turnaround", rating: "Rating",
  whatsIncluded: "What's included", askTechnician: "Ask the technician",
  noReviewsYet: "No reviews yet",
  // Customer home
  welcomeBackName: "Welcome back, {name}",
  quotesWaitingOne: "You have {n} quote waiting to compare.",
  quotesWaitingOther: "You have {n} quotes waiting to compare.",
  repairsInMotionOne: "{n} repair is in motion.", repairsInMotionOther: "{n} repairs are in motion.",
  noActiveRepairsMsg: "No active repairs right now. Fixpert is here when something breaks.",
  newRepairRequest: "New repair request", askFix: "Ask Fixpert",
  quickActions: "Quick actions", qaAssistant: "AI assistant", qaAssistantDesc: "Understand the problem",
  qaNew: "New request", qaNewDesc: "Describe your device",
  qaTechs: "Nearby technicians", qaTechsDesc: "Map & profiles",
  qaCompare: "Compare quotes", waitingCount: "{n} waiting",
  activeRequests: "Active requests", nothingWorkshop: "Nothing in the workshop",
  nothingWorkshopBody: "Submitted requests appear here with status and offers.",
  recentActivity: "Recent activity",
  activityEmpty: "New quotes and status changes will appear here.",
  activityQuoted: "{tech} quoted {price} for your {device}",
  estimatesVsFinal: "Estimates vs final prices",
  estimatesVsFinalBody: "Fixpert's estimate is a guide. The quote is the price to compare; the final price is recorded on completion.",
  // Assistant
  assistantGreeting: "Hi, I'm Fixpert. Which device is misbehaving, and what does it do — or not do?",
  fixAssistantTitle: "Fixpert, your repair assistant",
  stateThinking: "Listening and thinking…", stateNeedsInfo: "Needs a bit more information",
  stateSuccess: "Ready to prepare your request", stateResponding: "Explaining what I found",
  stateIdle: "Ready when you are",
  assistantDisclaimer: "Possible causes and an estimated range — neither is guaranteed. A technician confirms both after inspection.",
  suggestion1: "My iPhone screen cracked after a drop", suggestion2: "Laptop won't turn on",
  suggestion3: "Phone battery drains fast",
  fixThinking: "Fixpert is thinking", possibleCauses: "Possible causes",
  estimatedRange: "Estimated repair range",
  estimateDisclaimer: "An estimate from your description only — not a guaranteed final price. Technicians quote their own prices.",
  draftRequest: "Draft repair request", useDraft: "Use this in a repair request",
  deviceRepairTitle: "{device} repair", repairRequestFallback: "Repair request",
  assistantInputLabel: "Describe your device problem",
  assistantInputPh: "e.g. iPhone 13, screen flickers since I dropped it…", send: "Send",
  // New request
  newRequestTitle: "Create a repair request",
  newRequestSub: "The clearer the description, the better the quotes.",
  prefilledFromChat: "Prefilled from your chat with Fixpert",
  prefilledEstimate: " — estimate {range} (guide only)",
  editBeforeSubmit: ". Edit anything before submitting.",
  deviceCategory: "Device category", brand: "Brand", brandPh: "e.g. Apple",
  model: "Model", modelPh: "e.g. iPhone 13", problemTitle: "Problem title",
  problemTitlePh: "e.g. Cracked screen, touch still works",
  whatHappened: "What happened?",
  whatHappenedHint: "Symptoms, when it started, anything that happened just before, and what you've already tried.",
  descriptionPh: "Describe the problem…", yourLocation: "Your location",
  photoOptional: "Photo (optional)", changePhoto: "Change photo", addPhoto: "Add a photo",
  attachPhotoLabel: "Attach a photo of the device", attachedPhotoAlt: "Your attached device photo",
  submitRequest: "Submit request", submitting: "Submitting…", askFixFirst: "Ask Fixpert first",
  errImageFile: "Please choose an image file.",
  errTitleShort: "Give the problem a short title (at least 4 characters).",
  errDescriptionShort: "Describe the problem in a little more detail so technicians can quote accurately.",
  toastRequestSubmitted: "Repair request submitted. Technicians can now quote.",
  // Technicians
  techniciansTitle: "Nearby technicians",
  techniciansSub: "Technicians around Austin. Select a pin or profile for services and reviews.",
  searchTechs: "Search technicians", searchTechsPh: "Search name, area or specialty…",
  verifiedOnly: "Verified only", useMyLocation: "Use my location",
  geoUnavailable: "Geolocation isn't available in this browser.",
  geoAsking: "Asking your browser for permission…", geoSorted: "Sorted by distance from you.",
  geoDeclined: "Location permission was declined — showing technicians by rating instead.",
  mapUnavailable: "Map unavailable here",
  mapUnavailableBody: "The interactive map couldn't load in this view. The technician list beside it has the same information.",
  noTechsMatch: "No technicians match",
  noTechsMatchBody: "Try a different search, or clear the verified-only filter.",
  noMapPin: "No map pin for this technician", kmAway: "{dist} km away",
  // Compare
  compareTitle: "Compare quotes",
  compareSub: "Price, turnaround, inclusions, ratings — side by side.",
  noQuotesCompare: "No quotes to compare yet",
  noQuotesCompareBody: "Submit a repair request and technician quotes will land here for side-by-side comparison.",
  repairRequestLabel: "Repair request",
  chooseRequestLabel: "Choose a repair request to compare quotes for",
  fixEstimateWas: "Fixpert's estimate was {range} (guide only). ",
  quotesOwnPrices: "Quotes below are the technicians' own prices; the final price is recorded when the repair completes.",
  acceptQuote: "Accept {price} quote",
  toastQuoteAcceptedNotify: "Quote accepted.",
  // My requests
  myRequestsTitle: "My requests", myRequestsSub: "Every request, its offers, and its repair history.",
  newRequest: "New request", filterByStatus: "Filter by status",
  noRequestsHere: "No requests here", noRequestsYet: "You haven't submitted a repair request yet.",
  noRequestsStatus: "No requests with this status right now.",
  // Request detail
  backToRequests: "Back to requests", submittedAgo: "Submitted {time}",
  guideOnly: "Guide only", acceptedQuote: "Accepted quote", finalPrice: "Final price",
  recordedOnCompletion: "Recorded on completion", offers: "Offers",
  compareQuotesOne: "Compare {n} quote", compareQuotesOther: "Compare {n} quotes",
  cancelRequest: "Cancel request", yesCancel: "Yes, cancel it", keepRequest: "Keep request",
  offersCount: "Offers ({n})", waitingQuotes: "Waiting for technician quotes",
  waitingQuotesBody: "Technicians who repair this kind of device can now see your request and send quotes.",
  leaveReview: "Leave a review", howWasRepair: "How was the repair by {name}?",
  yourRating: "Your rating", starOne: "{n} star", starOther: "{n} stars",
  yourReview: "Your review", reviewPh: "What went well? Was the final price as quoted?",
  publishReview: "Publish review", reportIssue: "Report an issue with this request",
  whatsIssue: "What's the issue?", reportPh: "e.g. Final price differed from the quote",
  sendReport: "Send report", requestNotFound: "Request not found",
  requestNotFoundBody: "It may have been removed.",
  requestPhotoAlt: "Photo attached to the {device} repair request",
  toastQuoteAccepted: "Quote accepted.", toastRequestCancelled: "Request cancelled.",
  toastReviewPublished: "Thanks — your review is published.",
  toastReportSent: "Report sent to the FixMe team.",
  reportDetail: "Request #{id}: {device} — {title}",
  // Profile
  reviewsFromOne: "{avg} from {n} review", reviewsFromOther: "{avg} from {n} reviews",
  verificationPending: "Verification pending", uploadPhoto: "Upload profile photo",
  savePhoto: "Save photo", savingPhoto: "Saving photo…", removePhoto: "Remove photo",
  removing: "Removing…", previewNote: "Preview shown above — choose “Save photo” to use it across FixMe.",
  errPhotoType: "Please choose a PNG, JPEG, WebP, or GIF image.",
  errPhotoSize: "That photo is too large. Please choose an image under 6 MB.",
  techAwaitingVerification: "Your technician account is awaiting admin verification. Complete your profile and services so the review is quick.",
  professionalProfile: "Professional profile",
  adminProfileSettings: "Admin profile & account settings",
  profileSettings: "Profile & account settings",
  phone: "Phone", signInEmailHint: "Your sign-in email.", accountTypeLabel: "Account type",
  serviceLocation: "Service location", specialties: "Specialties",
  specialtiesHint: "Comma-separated, e.g. Screen replacement, Battery, iPhone",
  aboutYou: "About you",
  aboutTechHint: "Experience, turnaround, and how you work. Customers read this before accepting a quote.",
  aboutAdminHint: "A short note about your role on the FixMe team.",
  saveProfile: "Save profile", saving: "Saving…",
  toastProfileSaved: "Profile saved.", toastPhotoSaved: "Profile photo saved.",
  toastPhotoRemoved: "Profile photo removed.",
  // Technician
  addSpecialties: "Add your specialties", viewIncoming: "View incoming requests",
  verificationPendingBanner: "Verification pending — an admin reviews new technician accounts. You can still complete your profile and services.",
  performanceOverview: "Performance overview", incomingStat: "Incoming requests",
  waitingForQuotes: "Waiting for quotes", activeRepairs: "Active repairs",
  acceptedOrInProgress: "Accepted or in progress", completedStat: "Completed",
  inFinalPrices: "{amount} in final prices", ratingStat: "Rating",
  reviewsCountOne: "{n} review", reviewsCountOther: "{n} reviews",
  newestIncoming: "Newest incoming", noNewRequests: "No new requests",
  noNewRequestsBody: "Requests matching the platform will appear here as customers submit them.",
  noActiveRepairsTitle: "No active repairs",
  noActiveRepairsBody: "Accepted quotes become repairs here, ready for status updates.",
  yourPrice: "Your price ($)", turnaroundDays: "Turnaround (days)",
  includesPh: "e.g. OEM-grade screen, fitting, 12-month warranty",
  messageToCustomer: "Message to the customer",
  messagePh: "What you think it is, what you'll check first, and anything that could change the price…",
  errQuotePrice: "Enter your quoted price in dollars.",
  errQuoteMessage: "Add a short message explaining your approach.",
  sendQuote: "Send quote", sending: "Sending…", toastQuoteSent: "Quote sent to the customer.",
  incomingTitle: "Incoming requests",
  incomingSub: "Open requests. Inspect, then quote.",
  noOpenRequests: "No open requests", noOpenRequestsBody: "New customer requests will appear here.",
  assistantEstimateInline: "assistant estimate {range}", youQuoted: "You quoted {price}",
  sendAQuote: "Send a quote", quoteOnLabel: "Quote on {device} request",
  closeQuoteLabel: "Close {device} request",
  customerPhotoAlt: "Customer photo of the {device}",
  myQuotesTitle: "My quotes", myQuotesSub: "Every quote you've sent and where it stands.",
  noQuotesYet: "No quotes yet", noQuotesYetBody: "Quote on incoming requests and they'll be tracked here.",
  seeIncoming: "See incoming requests", requestRemoved: "Request removed",
  sentTurnaround: "sent {time} · {days} turnaround", withdraw: "Withdraw",
  toastQuoteWithdrawn: "Quote withdrawn.",
  repairsTitle: "Repairs",
  repairsSub: "Update progress; record the final price on completion.",
  noAcceptedRepairs: "No accepted repairs yet",
  noAcceptedRepairsBody: "When a customer accepts your quote, the job lands here.",
  quotedAmount: "quoted {price}", startRepair: "Start repair",
  finalPriceInput: "Final price ($)", finalPriceFor: "Final price for {device}",
  completeRepair: "Complete repair",
  finalPriceNote: "The customer sees this final price next to your accepted quote.",
  toastRepairUpdated: "Repair updated.",
  myServices: "My services", myServicesSub: "Your profile services, with starting prices.",
  noServices: "No services yet",
  noServicesBody: "Add the repairs you offer so customers know what to ask you for.",
  hidden: "Hidden", hide: "Hide", show: "Show", deleteService: "Delete {name}",
  editService: "Edit service", addService: "Add a service",
  serviceName: "Service name", serviceNamePh: "e.g. Screen replacement",
  deviceTypes: "Device types", deviceTypesPh: "e.g. iPhone, Samsung, Pixel",
  priceFrom: "Price from ($)", description: "Description",
  serviceDescPh: "What's included, warranty, turnaround…",
  errServiceName: "Name the service, e.g. Screen replacement.",
  saveChanges: "Save changes", toastServiceSaved: "Service saved.",
  toastServiceRemoved: "Service removed.",
  customerReviews: "Customer reviews",
  avgFromReviewsOne: "{avg} average from {n} review",
  avgFromReviewsOther: "{avg} average from {n} reviews",
  noReviewsBody: "Completed repairs can be reviewed by customers, and they'll show up here.",
  // Admin
  platformOverview: "Platform overview",
  techsAwaitingOne: "{n} technician awaiting verification",
  techsAwaitingOther: "{n} technicians awaiting verification",
  keyStats: "Key statistics", repairRequestsStat: "Repair requests",
  verifiedCount: "{n} verified", completedCount: "{n} completed",
  finalPriceTotal: "Final-price total", completedRepairsSub: "Completed repairs",
  requestsByStatus: "Requests by status", chartRequests: "Requests",
  openReportsOne: "{n} open reported issue", openReportsOther: "{n} open reported issues",
  reviewInRequests: "Review in requests",
  usersTitle: "Users", usersSub: "Suspended accounts can't log in.",
  searchUsers: "Search users", searchUsersPh: "Search name, email or area…",
  filterByRole: "Filter by role", allRoles: "All roles", joinedAgo: "joined {time}",
  suspended: "Suspended", reactivate: "Reactivate", suspend: "Suspend",
  noUsersMatch: "No users match", noUsersMatchBody: "Try a different search or role filter.",
  toastAccountUpdated: "Account updated.",
  verificationTitle: "Technician verification",
  verificationSub: "Approve the verified badge customers see.",
  servicesCountOne: "{n} service", servicesCountOther: "{n} services",
  awaitingReview: "Awaiting review", revokeVerification: "Revoke verification",
  verifyTechnician: "Verify technician", noBio: "No bio provided yet.",
  toastVerificationUpdated: "Verification updated.",
  repairRequestsTitle: "Repair requests",
  monitorSub: "Every request on the platform.",
  noRequestsStatusAdmin: "No requests with this status", tryAnotherFilter: "Try another filter.",
  reportedIssues: "Reported issues", noReports: "No reports",
  noReportsBody: "Issues reported by users will appear here.",
  byReporter: "by {name} · {time}", markResolved: "Mark resolved",
  toastReportResolved: "Report resolved.",
  "reportStatus.open": "Open", "reportStatus.resolved": "Resolved",
  statistics: "Statistics", statsSub: "Requests, quotes and reviews at a glance.",
  avgQuote: "Avg quote", quotesSent: "{n} quotes sent",
  avgFinalPrice: "Avg final price", completedRepairsCount: "{n} completed repairs",
  quoteAcceptance: "Quote acceptance", acceptedOfAll: "Accepted of all quotes",
  avgRatingSub: "{avg} average rating", requestsByCategory: "Requests by device category",
  // Shell / navigation
  loadingFixMe: "Loading FixMe…", loadingSub: "Fixpert is fetching the workshop keys.",
  couldntLoad: "FixMe couldn't load", loadErrorFallback: "Something went wrong while loading.",
  tryAgain: "Try again", welcomeFixMe: "Welcome to FixMe",
  notReady: "FixMe is getting ready. Reload in a moment.",
  reload: "Reload", loggedOut: "Logged out.",
  openMenu: "Open navigation menu", closeMenu: "Close menu",
  navigationMenu: "Navigation menu", primaryNav: "Primary",
  roleNavigation: "{role} navigation",
  "nav.home": "Home", "nav.dashboard": "Dashboard", "nav.assistant": "AI assistant",
  "nav.newRequest": "New request", "nav.technicians": "Technicians",
  "nav.compare": "Compare quotes", "nav.myRequests": "My requests", "nav.profile": "Profile",
  "nav.incoming": "Incoming requests", "nav.myQuotes": "My quotes", "nav.repairs": "Repairs",
  "nav.services": "Services", "nav.reviews": "Reviews", "nav.users": "Users",
  "nav.verification": "Verification", "nav.requestsReports": "Requests & reports",
  "nav.statistics": "Statistics",
  "navShort.home": "Home", "navShort.dashboard": "Dashboard", "navShort.assistant": "Assistant",
  "navShort.new": "New", "navShort.techs": "Techs", "navShort.compare": "Compare",
  "navShort.requests": "Requests", "navShort.profile": "Profile",
  "navShort.incoming": "Incoming", "navShort.quotes": "Quotes", "navShort.repairs": "Repairs",
  "navShort.services": "Services", "navShort.reviews": "Reviews", "navShort.users": "Users",
  "navShort.verify": "Verify", "navShort.stats": "Stats",
};

const fr: Record<string, string> = {
  language: "Langue", theme: "Thème", lightMode: "Mode clair", darkMode: "Mode sombre",
  switchToDark: "Passer en mode sombre", switchToLight: "Passer en mode clair",
  login: "Se connecter", getStarted: "Commencer", signUp: "S'inscrire", logout: "Se déconnecter",
  back: "Retour", cancel: "Annuler", save: "Enregistrer", edit: "Modifier",
  delete: "Supprimer", close: "Fermer", verified: "Vérifié",
  verifiedTechnician: "Technicien vérifié", new: "Nouveau", fromPrice: "à partir de {price}",
  day: "{n} jour", days: "{n} jours", byName: "par {name}",
  locationNotSet: "Localisation non définie", noLocation: "Aucune localisation",
  all: "Tout", somethingWrong: "Une erreur s'est produite. Veuillez réessayer.",
  "role.customer": "Client", "role.technician": "Technicien", "role.admin": "Administrateur",
  "roles.customer": "Clients", "roles.technician": "Techniciens", "roles.admin": "Administrateurs",
  "status.pending": "En attente", "status.offers_received": "Offres reçues",
  "status.accepted": "Acceptée", "status.in_progress": "En cours",
  "status.completed": "Terminée", "status.cancelled": "Annulée",
  "quoteStatus.pending": "En attente", "quoteStatus.accepted": "Accepté",
  "quoteStatus.rejected": "Refusé", "quoteStatus.withdrawn": "Retiré",
  "category.Phone": "Téléphone", "category.Laptop": "Ordinateur portable",
  "category.Tablet": "Tablette", "category.Console": "Console", "category.Audio": "Audio",
  "category.Wearable": "Montre connectée", "category.Other": "Autre",
  ratedOutOf5: "Note {value} sur 5",
  offerOne: "{n} offre · à partir de {price}", offerOther: "{n} offres · à partir de {price}",
  finalAmount: "Final {price}", sentAgo: "Envoyé {time}",
  fixpertEyebrow: "Voici Fixpert · Assistant de diagnostic IA",
  fixpertTitle: "Un œil vif sur chaque panne.",
  fixpertSub: "Décrivez les symptômes. Fixpert explique les causes probables, une fourchette prudente, et prépare votre demande.",
  fixpertPoint1: "Les causes possibles, en langage simple",
  fixpertPoint2: "Une estimation prudente — jamais un prix garanti",
  fixpertPoint3: "Une demande prête à envoyer",
  fixpertCta: "Demander à Fixpert",
  fixpertHint: "Touchez-moi pour diagnostiquer votre appareil.",
  fixpertOpen: "Ouvrir Fixpert, l'assistant IA",
  heroA: "Un appareil en panne ?", heroB: "Réparons-le.",
  heroNearby: "près de chez vous", heroC: ", à un prix que vous ",
  heroCompare: "comparez d'abord", heroD: ".",
  heroSub: "Décrivez le problème. Comparez les devis. Suivez la réparation jusqu'au prix final.",
  requestRepair: "Demander une réparation", statReviews: "avis clients", mascotWaving: "Fixpert, le faucon assistant de FixMe",
  fixHi: "Bonjour, je suis Fixpert.",
  fixIntro: "Dites-moi ce qui ne va pas avec votre appareil et je vous aiderai à le décrire clairement — les estimations sont indicatives, jamais garanties.",
  assistantEstimate: "Estimation de l'assistant {range}", assistantEstimateLabel: "Estimation de l'assistant",
  estimateOnlyNote: "estimation seulement, prix final confirmé par le technicien",
  compareTheseQuotes: "Comparer ces devis",
  verifiedTechsNearYou: "Techniciens vérifiés près de chez vous",
  loginToRequestQuotes: "Connectez-vous pour demander des devis",
  findTechnician: "Trouver un technicien", tryAiDiagnosis: "Essayer le diagnostic IA",
  loginForAi: "Connectez-vous pour demander à Fixpert.",
  explodedPhoneLabel: "Smartphone éclaté : écran, carte mère, batterie, caméras et panneau arrière flottant sur fond noir",
  explodeControl: "Vue éclatée", explodeAuto: "Auto", dragHint: "Glissez pour explorer",
  partDisplay: "Écran", partFrame: "Châssis", partMotherboard: "Carte mère",
  partBattery: "Batterie", partCamera: "Caméras", partRear: "Panneau arrière",
  partSpeaker: "Haut-parleur", partConnectors: "Connecteurs",
  insideTitle: "À l'intérieur de chaque réparation",
  insideSub: "Écran, carte mère, batterie, caméras — l'anatomie que nos techniciens ouvrent et ramènent à la vie.",
  deviceLaptopTitle: "L'ordinateur portable, couche par couche",
  deviceLaptopBody: "Chaque couche inspectée avant le devis.",
  deviceLaptopLabel: "Carte mère, disque dur et clavier d'ordinateur portable démontés pour réparation",
  deviceTabletTitle: "Réparation de précision, en gros plan",
  deviceTabletBody: "Un travail au niveau de la carte qui sauve des appareils jugés irréparables.",
  deviceTabletLabel: "Technicien en micro-soudure sur une carte mère de smartphone sous microscope",
  devicePhoneTitle: "L'intérieur du smartphone",
  devicePhoneBody: "Séparés couche par couche, comme sur l'établi.",
  devicePhoneLabel: "Couches éclatées d'un smartphone flottant sur fond noir",
  howTitle: "Comment fonctionne FixMe",
  howSub: "Quatre étapes. Sans appels interminables. Sans prix surprises.",
  step1Title: "Décrivez le problème",
  step1Body: "Demandez à Fixpert, ou rédigez la demande vous-même.",
  step2Title: "Voyez les techniciens à proximité",
  step2Body: "Spécialités, services et avis — sur une carte et en liste.",
  step3Title: "Comparez les devis côte à côte",
  step3Body: "Prix, délai, inclusions, notes. Côte à côte.",
  step4Title: "Suivez la réparation jusqu'au prix final",
  step4Body: "De l'acceptation à la fin, prix final enregistré.",
  forCustomers: "Pour les clients",
  custPoint1: "Les causes possibles avant de vous engager",
  custPoint2: "Une estimation prudente, indiquée comme telle",
  custPoint3: "Des devis vraiment comparables",
  custPoint4: "Avancement et prix final au même endroit",
  createCustomerAccount: "Créer un compte client",
  forTechnicians: "Pour les techniciens",
  techPoint1: "Profil, spécialités, zone d'intervention",
  techPoint2: "Des demandes adaptées à vos appareils",
  techPoint3: "Devissez à vos conditions, une seule file",
  techPoint4: "Des avis qui construisent votre réputation",
  joinTechnician: "Rejoindre comme technicien",
  meetTechs: "Rencontrez les techniciens",
  meetTechsSub: "Techniciens vérifiés.",
  faqTitle: "Questions, réponses honnêtes",
  faq1Q: "Le prix de l'assistant est-il celui que je paierai ?",
  faq1A: "Non. Fixpert estime à partir de votre description ; le technicien confirme le prix dans son devis.",
  faq3Q: "Comment les techniciens sont-ils vérifiés ?",
  faq3A: "Un administrateur examine chaque technicien avant l'apparition du badge vérifié.",
  faq4Q: "Et si un devis change ?",
  faq4A: "Devis et prix finaux restent enregistrés sur la demande. Signalez tout problème depuis la demande.",
  authHeadline1: "La réparation,", authHeadline2: "réinventée.",
  authTagline: "Un compte pour chaque réparation.", newToFixMe: "Nouveau sur FixMe ?",
  showPassword: "Afficher le mot de passe", hidePassword: "Masquer le mot de passe",
  backToFixMe: "Retour à FixMe",
  loginTitle: "Se connecter", loginSub: "Bon retour sur FixMe.",
  email: "E-mail", password: "Mot de passe", yourPassword: "Votre mot de passe",
  loggingIn: "Connexion…", forgotPassword: "Mot de passe oublié ?",
  createAccount: "Créer un compte", welcomeBack: "Bon retour.", signupTitle: "Créez votre compte", signupSub: "D'abord, qui êtes-vous sur FixMe ?",
  accountType: "Type de compte", customerDesc: "J'ai un appareil à réparer",
  technicianDesc: "Je répare des appareils pour des clients",
  fullName: "Nom complet", yourName: "Votre nom", passwordHint6: "Au moins 6 caractères.",
  choosePassword: "Choisissez un mot de passe", serviceArea: "Zone d'intervention",
  yourArea: "Votre secteur", areaPlaceholder: "ex. Centre-ville d'Austin",
  creatingAccount: "Création du compte…",
  createCustomerBtn: "Créer un compte client", createTechnicianBtn: "Créer un compte technicien",
  alreadyAccount: "Vous avez déjà un compte ?",
  accountCreatedTech: "Compte créé. Un administrateur vérifie les comptes techniciens.",
  accountCreatedCustomer: "Compte créé — bienvenue sur FixMe.",
  forgotTitle: "Mot de passe oublié ?",
  forgotSub: "Aucun e-mail n'est envoyé — utilisez le code ci-dessous.",
  getResetCode: "Obtenir mon code", checking: "Vérification…",
  yourResetCode: "Votre code de réinitialisation est", resetCode: "Code de réinitialisation",
  pasteCode: "Collez le code ci-dessus", newPassword: "Nouveau mot de passe",
  chooseNewPassword: "Choisissez un nouveau mot de passe",
  confirmNewPassword: "Confirmer le nouveau mot de passe",
  repeatNewPassword: "Répétez le nouveau mot de passe",
  setNewPassword: "Définir le nouveau mot de passe", resetting: "Réinitialisation…",
  passwordResetDone: "Votre mot de passe a été réinitialisé. Connectez-vous avec le nouveau.",
  goToLogin: "Aller à la connexion", backToLogin: "Retour à la connexion",
  errPasswordShort: "Choisissez un mot de passe d'au moins 6 caractères.",
  errPasswordMismatch: "Les deux mots de passe ne correspondent pas.",
  toastPasswordReset: "Mot de passe réinitialisé. Connectez-vous avec le nouveau.",
  timelineSent: "Demande envoyée", timelineOffers: "Offres reçues",
  timelineAccepted: "Devis accepté", timelineInProgress: "Réparation en cours",
  timelineCompleted: "Terminée", requestCancelled: "Cette demande a été annulée.",
  repairProgress: "Avancement de la réparation : {status}",
  lowestPrice: "Prix le plus bas", fastest: "Le plus rapide", bestRated: "Mieux noté",
  quotedPrice: "prix du devis", turnaround: "Délai", rating: "Note",
  whatsIncluded: "Ce qui est inclus", askTechnician: "Demandez au technicien",
  noReviewsYet: "Pas encore d'avis",
  welcomeBackName: "Bon retour, {name}",
  quotesWaitingOne: "Vous avez {n} devis à comparer.",
  quotesWaitingOther: "Vous avez {n} devis à comparer.",
  repairsInMotionOne: "{n} réparation est en cours.",
  repairsInMotionOther: "{n} réparations sont en cours.",
  noActiveRepairsMsg: "Aucune réparation active pour le moment. Fixpert est là quand quelque chose casse.",
  newRepairRequest: "Nouvelle demande de réparation", askFix: "Demander à Fixpert",
  quickActions: "Actions rapides", qaAssistant: "Assistant IA",
  qaAssistantDesc: "Comprendre le problème", qaNew: "Nouvelle demande",
  qaNewDesc: "Décrivez votre appareil", qaTechs: "Techniciens à proximité",
  qaTechsDesc: "Carte et profils", qaCompare: "Comparer les devis",
  waitingCount: "{n} en attente", activeRequests: "Demandes actives",
  nothingWorkshop: "Rien à l'atelier",
  nothingWorkshopBody: "Les demandes soumises apparaissent ici avec état et offres.",
  recentActivity: "Activité récente",
  activityEmpty: "Les nouveaux devis et changements d'état apparaîtront ici.",
  activityQuoted: "{tech} a proposé {price} pour votre {device}",
  estimatesVsFinal: "Estimations et prix finaux",
  estimatesVsFinalBody: "L'estimation de Fixpert est indicative. Le devis est le prix à comparer ; le prix final est enregistré à la fin.",
  assistantGreeting: "Bonjour, je suis Fixpert. Quel appareil pose problème, et que fait-il — ou ne fait-il pas ?",
  fixAssistantTitle: "Fixpert, votre assistant réparation",
  stateThinking: "Écoute et réflexion…", stateNeedsInfo: "Besoin d'un peu plus d'informations",
  stateSuccess: "Prêt à préparer votre demande", stateResponding: "Explication de ce que j'ai trouvé",
  stateIdle: "Prêt quand vous l'êtes",
  assistantDisclaimer: "Causes possibles et fourchette estimée — rien n'est garanti. Un technicien confirme les deux après inspection.",
  suggestion1: "L'écran de mon iPhone s'est fissuré après une chute",
  suggestion2: "L'ordinateur portable ne s'allume pas",
  suggestion3: "La batterie du téléphone se décharge vite",
  fixThinking: "Fixpert réfléchit", possibleCauses: "Causes possibles",
  estimatedRange: "Fourchette de réparation estimée",
  estimateDisclaimer: "Une estimation à partir de votre description uniquement — pas un prix final garanti. Les techniciens proposent leurs propres prix.",
  draftRequest: "Brouillon de demande", useDraft: "Utiliser dans une demande de réparation",
  deviceRepairTitle: "Réparation {device}", repairRequestFallback: "Demande de réparation",
  assistantInputLabel: "Décrivez le problème de votre appareil",
  assistantInputPh: "ex. iPhone 13, l'écran scintille depuis que je l'ai fait tomber…",
  send: "Envoyer",
  newRequestTitle: "Créer une demande de réparation",
  newRequestSub: "Plus la description est claire, meilleurs sont les devis.",
  prefilledFromChat: "Prérempli depuis votre discussion avec Fixpert",
  prefilledEstimate: " — estimation {range} (indicative)",
  editBeforeSubmit: ". Modifiez ce que vous voulez avant d'envoyer.",
  deviceCategory: "Catégorie d'appareil", brand: "Marque", brandPh: "ex. Apple",
  model: "Modèle", modelPh: "ex. iPhone 13", problemTitle: "Titre du problème",
  problemTitlePh: "ex. Écran fissuré, tactile fonctionne encore",
  whatHappened: "Que s'est-il passé ?",
  whatHappenedHint: "Symptômes, début du problème, ce qui s'est passé juste avant, et ce que vous avez déjà essayé.",
  descriptionPh: "Décrivez le problème…", yourLocation: "Votre localisation",
  photoOptional: "Photo (facultatif)", changePhoto: "Changer la photo",
  addPhoto: "Ajouter une photo", attachPhotoLabel: "Joindre une photo de l'appareil",
  attachedPhotoAlt: "Votre photo d'appareil jointe",
  submitRequest: "Envoyer la demande", submitting: "Envoi…", askFixFirst: "Demander à Fixpert d'abord",
  errImageFile: "Veuillez choisir un fichier image.",
  errTitleShort: "Donnez un titre court au problème (au moins 4 caractères).",
  errDescriptionShort: "Décrivez le problème un peu plus en détail pour des devis précis.",
  toastRequestSubmitted: "Demande envoyée. Les techniciens peuvent maintenant proposer leurs devis.",
  techniciansTitle: "Techniciens à proximité",
  techniciansSub: "Techniciens autour d'Austin. Sélectionnez un repère ou un profil pour services et avis.",
  searchTechs: "Rechercher des techniciens",
  searchTechsPh: "Rechercher un nom, un secteur ou une spécialité…",
  verifiedOnly: "Vérifiés uniquement", useMyLocation: "Utiliser ma position",
  geoUnavailable: "La géolocalisation n'est pas disponible dans ce navigateur.",
  geoAsking: "Demande d'autorisation à votre navigateur…",
  geoSorted: "Triés par distance par rapport à vous.",
  geoDeclined: "Autorisation de localisation refusée — techniciens triés par note à la place.",
  mapUnavailable: "Carte indisponible ici",
  mapUnavailableBody: "La carte interactive n'a pas pu se charger dans cette vue. La liste des techniciens à côté contient les mêmes informations.",
  noTechsMatch: "Aucun technicien ne correspond",
  noTechsMatchBody: "Essayez une autre recherche, ou retirez le filtre vérifiés uniquement.",
  noMapPin: "Aucun repère pour ce technicien", kmAway: "à {dist} km",
  compareTitle: "Comparer les devis",
  compareSub: "Prix, délai, inclusions, notes — côte à côte.",
  noQuotesCompare: "Pas encore de devis à comparer",
  noQuotesCompareBody: "Soumettez une demande de réparation et les devis des techniciens arriveront ici pour comparaison côte à côte.",
  repairRequestLabel: "Demande de réparation",
  chooseRequestLabel: "Choisir une demande pour comparer ses devis",
  fixEstimateWas: "L'estimation de Fixpert était {range} (indicative). ",
  quotesOwnPrices: "Les devis ci-dessous sont les prix des techniciens ; le prix final est enregistré à la fin de la réparation.",
  acceptQuote: "Accepter le devis de {price}",
  toastQuoteAcceptedNotify: "Devis accepté.",
  myRequestsTitle: "Mes demandes",
  myRequestsSub: "Chaque demande, ses offres et son historique de réparation.",
  newRequest: "Nouvelle demande", filterByStatus: "Filtrer par état",
  noRequestsHere: "Aucune demande ici",
  noRequestsYet: "Vous n'avez pas encore soumis de demande de réparation.",
  noRequestsStatus: "Aucune demande avec cet état pour le moment.",
  backToRequests: "Retour aux demandes", submittedAgo: "Envoyée {time}",
  guideOnly: "Indicatif seulement", acceptedQuote: "Devis accepté", finalPrice: "Prix final",
  recordedOnCompletion: "Enregistré à la fin", offers: "Offres",
  compareQuotesOne: "Comparer {n} devis", compareQuotesOther: "Comparer {n} devis",
  cancelRequest: "Annuler la demande", yesCancel: "Oui, l'annuler",
  keepRequest: "Garder la demande", offersCount: "Offres ({n})",
  waitingQuotes: "En attente des devis des techniciens",
  waitingQuotesBody: "Les techniciens qui réparent ce type d'appareil peuvent maintenant voir votre demande et envoyer leurs devis.",
  leaveReview: "Laisser un avis", howWasRepair: "Comment s'est passée la réparation par {name} ?",
  yourRating: "Votre note", starOne: "{n} étoile", starOther: "{n} étoiles",
  yourReview: "Votre avis", reviewPh: "Qu'est-ce qui s'est bien passé ? Le prix final était-il celui du devis ?",
  publishReview: "Publier l'avis", reportIssue: "Signaler un problème avec cette demande",
  whatsIssue: "Quel est le problème ?", reportPh: "ex. Le prix final différait du devis",
  sendReport: "Envoyer le signalement", requestNotFound: "Demande introuvable",
  requestNotFoundBody: "Elle a peut-être été supprimée.",
  requestPhotoAlt: "Photo jointe à la demande de réparation {device}",
  toastQuoteAccepted: "Devis accepté.", toastRequestCancelled: "Demande annulée.",
  toastReviewPublished: "Merci — votre avis est publié.",
  toastReportSent: "Signalement envoyé à l'équipe FixMe.",
  reportDetail: "Demande n°{id} : {device} — {title}",
  reviewsFromOne: "{avg} sur {n} avis", reviewsFromOther: "{avg} sur {n} avis",
  verificationPending: "Vérification en attente", uploadPhoto: "Téléverser une photo de profil",
  savePhoto: "Enregistrer la photo", savingPhoto: "Enregistrement de la photo…",
  removePhoto: "Retirer la photo", removing: "Retrait…",
  previewNote: "Aperçu ci-dessus — choisissez « Enregistrer la photo » pour l'utiliser partout sur FixMe.",
  errPhotoType: "Veuillez choisir une image PNG, JPEG, WebP ou GIF.",
  errPhotoSize: "Cette photo est trop grande. Choisissez une image de moins de 6 Mo.",
  techAwaitingVerification: "Votre compte technicien attend la vérification d'un administrateur. Complétez votre profil et vos services pour un examen rapide.",
  professionalProfile: "Profil professionnel",
  adminProfileSettings: "Profil admin et paramètres du compte",
  profileSettings: "Profil et paramètres du compte",
  phone: "Téléphone", signInEmailHint: "Votre e-mail de connexion.",
  accountTypeLabel: "Type de compte", serviceLocation: "Lieu d'intervention",
  specialties: "Spécialités",
  specialtiesHint: "Séparées par des virgules, ex. Remplacement d'écran, Batterie, iPhone",
  aboutYou: "À propos de vous",
  aboutTechHint: "Expérience, délais et façon de travailler. Les clients lisent ceci avant d'accepter un devis.",
  aboutAdminHint: "Une courte note sur votre rôle dans l'équipe FixMe.",
  saveProfile: "Enregistrer le profil", saving: "Enregistrement…",
  toastProfileSaved: "Profil enregistré.", toastPhotoSaved: "Photo de profil enregistrée.",
  toastPhotoRemoved: "Photo de profil retirée.",
  addSpecialties: "Ajoutez vos spécialités", viewIncoming: "Voir les demandes entrantes",
  verificationPendingBanner: "Vérification en attente — un administrateur examine les nouveaux comptes techniciens. Vous pouvez quand même compléter votre profil et vos services.",
  performanceOverview: "Aperçu des performances", incomingStat: "Demandes entrantes",
  waitingForQuotes: "En attente de devis", activeRepairs: "Réparations actives",
  acceptedOrInProgress: "Acceptées ou en cours", completedStat: "Terminées",
  inFinalPrices: "{amount} en prix finaux", ratingStat: "Note",
  reviewsCountOne: "{n} avis", reviewsCountOther: "{n} avis",
  newestIncoming: "Demandes récentes", noNewRequests: "Aucune nouvelle demande",
  noNewRequestsBody: "Les demandes de la plateforme apparaîtront ici au fur et à mesure.",
  noActiveRepairsTitle: "Aucune réparation active",
  noActiveRepairsBody: "Les devis acceptés deviennent des réparations ici, prêtes pour les mises à jour d'état.",
  yourPrice: "Votre prix ($)", turnaroundDays: "Délai (jours)",
  includesPh: "ex. Écran qualité OEM, pose, garantie 12 mois",
  messageToCustomer: "Message au client",
  messagePh: "Ce que vous pensez que c'est, ce que vous vérifierez d'abord, et ce qui pourrait changer le prix…",
  errQuotePrice: "Entrez le prix de votre devis en dollars.",
  errQuoteMessage: "Ajoutez un court message expliquant votre approche.",
  sendQuote: "Envoyer le devis", sending: "Envoi…", toastQuoteSent: "Devis envoyé au client.",
  incomingTitle: "Demandes entrantes",
  incomingSub: "Demandes ouvertes. Examinez, puis devisez.",
  noOpenRequests: "Aucune demande ouverte",
  noOpenRequestsBody: "Les nouvelles demandes clients apparaîtront ici.",
  assistantEstimateInline: "estimation de l'assistant {range}",
  youQuoted: "Vous avez proposé {price}", sendAQuote: "Envoyer un devis",
  quoteOnLabel: "Devis pour la demande {device}", closeQuoteLabel: "Fermer la demande {device}",
  customerPhotoAlt: "Photo du client de l'appareil {device}",
  myQuotesTitle: "Mes devis", myQuotesSub: "Chaque devis envoyé et son état.",
  noQuotesYet: "Pas encore de devis",
  noQuotesYetBody: "Proposez des devis sur les demandes entrantes et ils seront suivis ici.",
  seeIncoming: "Voir les demandes entrantes", requestRemoved: "Demande supprimée",
  sentTurnaround: "envoyé {time} · délai {days}", withdraw: "Retirer",
  toastQuoteWithdrawn: "Devis retiré.",
  repairsTitle: "Réparations",
  repairsSub: "Mettez à jour l'avancement ; enregistrez le prix final à la fin.",
  noAcceptedRepairs: "Pas encore de réparations acceptées",
  noAcceptedRepairsBody: "Quand un client accepte votre devis, le travail arrive ici.",
  quotedAmount: "devis {price}", startRepair: "Commencer la réparation",
  finalPriceInput: "Prix final ($)", finalPriceFor: "Prix final pour {device}",
  completeRepair: "Terminer la réparation",
  finalPriceNote: "Le client voit ce prix final à côté de votre devis accepté.",
  toastRepairUpdated: "Réparation mise à jour.",
  myServices: "Mes services",
  myServicesSub: "Vos services de profil, avec prix de départ.",
  noServices: "Pas encore de services",
  noServicesBody: "Ajoutez les réparations que vous proposez pour que les clients sachent quoi vous demander.",
  hidden: "Masqué", hide: "Masquer", show: "Afficher", deleteService: "Supprimer {name}",
  editService: "Modifier le service", addService: "Ajouter un service",
  serviceName: "Nom du service", serviceNamePh: "ex. Remplacement d'écran",
  deviceTypes: "Types d'appareils", deviceTypesPh: "ex. iPhone, Samsung, Pixel",
  priceFrom: "Prix à partir de ($)", description: "Description",
  serviceDescPh: "Ce qui est inclus, garantie, délai…",
  errServiceName: "Nommez le service, ex. Remplacement d'écran.",
  saveChanges: "Enregistrer les modifications", toastServiceSaved: "Service enregistré.",
  toastServiceRemoved: "Service supprimé.",
  customerReviews: "Avis clients",
  avgFromReviewsOne: "{avg} de moyenne sur {n} avis",
  avgFromReviewsOther: "{avg} de moyenne sur {n} avis",
  noReviewsBody: "Les réparations terminées peuvent être évaluées par les clients et apparaîtront ici.",
  platformOverview: "Aperçu de la plateforme",
  techsAwaitingOne: "{n} technicien en attente de vérification",
  techsAwaitingOther: "{n} techniciens en attente de vérification",
  keyStats: "Statistiques clés", repairRequestsStat: "Demandes de réparation",
  verifiedCount: "{n} vérifiés", completedCount: "{n} terminées",
  finalPriceTotal: "Total des prix finaux", completedRepairsSub: "Réparations terminées",
  requestsByStatus: "Demandes par état", chartRequests: "Demandes",
  openReportsOne: "{n} problème signalé ouvert",
  openReportsOther: "{n} problèmes signalés ouverts",
  reviewInRequests: "Examiner dans les demandes",
  usersTitle: "Utilisateurs",
  usersSub: "Les comptes suspendus ne peuvent pas se connecter.",
  searchUsers: "Rechercher des utilisateurs",
  searchUsersPh: "Rechercher un nom, un e-mail ou un secteur…",
  filterByRole: "Filtrer par rôle", allRoles: "Tous les rôles", joinedAgo: "inscrit {time}",
  suspended: "Suspendu", reactivate: "Réactiver", suspend: "Suspendre",
  noUsersMatch: "Aucun utilisateur ne correspond",
  noUsersMatchBody: "Essayez une autre recherche ou un autre filtre de rôle.",
  toastAccountUpdated: "Compte mis à jour.",
  verificationTitle: "Vérification des techniciens",
  verificationSub: "Approuvez le badge vérifié que voient les clients.",
  servicesCountOne: "{n} service", servicesCountOther: "{n} services",
  awaitingReview: "En attente d'examen", revokeVerification: "Révoquer la vérification",
  verifyTechnician: "Vérifier le technicien", noBio: "Aucune biographie fournie pour le moment.",
  toastVerificationUpdated: "Vérification mise à jour.",
  repairRequestsTitle: "Demandes de réparation",
  monitorSub: "Chaque demande sur la plateforme.",
  noRequestsStatusAdmin: "Aucune demande avec cet état", tryAnotherFilter: "Essayez un autre filtre.",
  reportedIssues: "Problèmes signalés", noReports: "Aucun signalement",
  noReportsBody: "Les problèmes signalés par les utilisateurs apparaîtront ici.",
  byReporter: "par {name} · {time}", markResolved: "Marquer comme résolu",
  toastReportResolved: "Signalement résolu.",
  "reportStatus.open": "Ouvert", "reportStatus.resolved": "Résolu",
  statistics: "Statistiques", statsSub: "Demandes, devis et avis en un coup d'œil.",
  avgQuote: "Devis moyen", quotesSent: "{n} devis envoyés",
  avgFinalPrice: "Prix final moyen", completedRepairsCount: "{n} réparations terminées",
  quoteAcceptance: "Acceptation des devis", acceptedOfAll: "Acceptés parmi tous les devis",
  avgRatingSub: "{avg} de note moyenne",
  requestsByCategory: "Demandes par catégorie d'appareil",
  loadingFixMe: "Chargement de FixMe…", loadingSub: "Fixpert va chercher les clés de l'atelier.",
  couldntLoad: "FixMe n'a pas pu se charger",
  loadErrorFallback: "Une erreur s'est produite pendant le chargement.",
  tryAgain: "Réessayer", welcomeFixMe: "Bienvenue sur FixMe",
  notReady: "FixMe se prépare. Rechargez dans un instant.",
  reload: "Recharger", loggedOut: "Déconnecté.",
  openMenu: "Ouvrir le menu de navigation", closeMenu: "Fermer le menu",
  navigationMenu: "Menu de navigation", primaryNav: "Principale",
  roleNavigation: "Navigation {role}",
  "nav.home": "Accueil", "nav.dashboard": "Tableau de bord", "nav.assistant": "Assistant IA",
  "nav.newRequest": "Nouvelle demande", "nav.technicians": "Techniciens",
  "nav.compare": "Comparer les devis", "nav.myRequests": "Mes demandes", "nav.profile": "Profil",
  "nav.incoming": "Demandes entrantes", "nav.myQuotes": "Mes devis", "nav.repairs": "Réparations",
  "nav.services": "Services", "nav.reviews": "Avis", "nav.users": "Utilisateurs",
  "nav.verification": "Vérification", "nav.requestsReports": "Demandes et signalements",
  "nav.statistics": "Statistiques",
  "navShort.home": "Accueil", "navShort.dashboard": "Bord", "navShort.assistant": "Assistant",
  "navShort.new": "Nouveau", "navShort.techs": "Techniciens", "navShort.compare": "Comparer",
  "navShort.requests": "Demandes", "navShort.profile": "Profil",
  "navShort.incoming": "Entrantes", "navShort.quotes": "Devis", "navShort.repairs": "Réparations",
  "navShort.services": "Services", "navShort.reviews": "Avis", "navShort.users": "Utilisateurs",
  "navShort.verify": "Vérifier", "navShort.stats": "Stats",
};

const ar: Record<string, string> = {
  language: "اللغة", theme: "المظهر", lightMode: "الوضع الفاتح", darkMode: "الوضع الداكن",
  switchToDark: "التبديل إلى الوضع الداكن", switchToLight: "التبديل إلى الوضع الفاتح",
  login: "تسجيل الدخول", getStarted: "ابدأ الآن", signUp: "إنشاء حساب", logout: "تسجيل الخروج",
  back: "رجوع", cancel: "إلغاء", save: "حفظ", edit: "تعديل", delete: "حذف",
  close: "إغلاق", verified: "موثّق", verifiedTechnician: "فنّي موثّق",
  new: "جديد", fromPrice: "ابتداءً من {price}", day: "{n} يوم", days: "{n} أيام",
  byName: "بواسطة {name}", locationNotSet: "الموقع غير محدد", noLocation: "لا موقع",
  all: "الكل", somethingWrong: "حدث خطأ ما. حاول مرة أخرى.",
  "role.customer": "عميل", "role.technician": "فنّي", "role.admin": "مسؤول",
  "roles.customer": "العملاء", "roles.technician": "الفنيون", "roles.admin": "المسؤولون",
  "status.pending": "قيد الانتظار", "status.offers_received": "تم استلام عروض",
  "status.accepted": "مقبول", "status.in_progress": "قيد التنفيذ",
  "status.completed": "مكتمل", "status.cancelled": "ملغى",
  "quoteStatus.pending": "قيد الانتظار", "quoteStatus.accepted": "مقبول",
  "quoteStatus.rejected": "مرفوض", "quoteStatus.withdrawn": "مسحوب",
  "category.Phone": "هاتف", "category.Laptop": "حاسوب محمول", "category.Tablet": "جهاز لوحي",
  "category.Console": "وحدة تحكم", "category.Audio": "صوتيات",
  "category.Wearable": "ساعة ذكية", "category.Other": "أخرى",
  ratedOutOf5: "التقييم {value} من 5",
  offerOne: "عرض {n} · ابتداءً من {price}", offerOther: "{n} عروض · ابتداءً من {price}",
  finalAmount: "النهائي {price}", sentAgo: "أُرسل {time}",
  fixpertEyebrow: "تعرّف على Fixpert · مساعد التشخيص الذكي",
  fixpertTitle: "عين حادة على كل عطل.",
  fixpertSub: "صِف الأعراض. يشرح Fixpert الأسباب المحتملة ونطاق سعر حذراً، ويعدّ مسودة طلبك.",
  fixpertPoint1: "الأسباب المحتملة، بلغة بسيطة",
  fixpertPoint2: "تقدير حذر — لا سعر مضمون أبداً",
  fixpertPoint3: "مسودة طلب جاهزة للإرسال",
  fixpertCta: "اسأل Fixpert",
  fixpertHint: "اضغط عليّ لتشخيص جهازك.",
  fixpertOpen: "فتح Fixpert، المساعد الذكي",
  heroA: "جهازك معطّل؟", heroB: "لنصلحه.", heroNearby: "قريب منك",
  heroC: "، وبسعر ", heroCompare: "تقارنه أولاً", heroD: ".",
  heroSub: "صِف المشكلة. قارن العروض. تابع الإصلاح حتى السعر النهائي.",
  requestRepair: "اطلب إصلاحاً", statReviews: "تقييم من العملاء", mascotWaving: "Fixpert، صقر FixMe المساعد",
  fixHi: "مرحباً، أنا Fixpert.",
  fixIntro: "أخبرني ما مشكلة جهازك وسأساعدك على وصفها بوضوح — التقديرات إرشادية وليست مضمونة أبداً.",
  assistantEstimate: "تقدير المساعد {range}", assistantEstimateLabel: "تقدير المساعد",
  estimateOnlyNote: "تقدير فقط، والسعر النهائي يؤكده الفنّي",
  compareTheseQuotes: "قارن هذه العروض", verifiedTechsNearYou: "فنيون موثّقون بالقرب منك",
  loginToRequestQuotes: "سجّل الدخول لطلب عروض الأسعار",
  findTechnician: "ابحث عن فنّي", tryAiDiagnosis: "جرّب التشخيص بالذكاء الاصطناعي",
  loginForAi: "سجّل الدخول لسؤال Fixpert.",
  explodedPhoneLabel: "هاتف مفكك: الشاشة واللوحة الأم والبطارية والكاميرات والغطاء الخلفي تطفو منفصلة على خلفية سوداء",
  explodeControl: "المنظر المفكك", explodeAuto: "تلقائي", dragHint: "اسحب للاستكشاف",
  partDisplay: "الشاشة", partFrame: "الإطار", partMotherboard: "اللوحة الأم",
  partBattery: "البطارية", partCamera: "الكاميرات", partRear: "الغطاء الخلفي",
  partSpeaker: "مكبر الصوت", partConnectors: "الموصلات",
  insideTitle: "داخل كل إصلاح",
  insideSub: "الشاشة واللوحة الأم والبطارية والكاميرات — البنية التي يفتحها فنيونا ويعيدونها إلى الحياة.",
  deviceLaptopTitle: "الحاسوب المحمول، طبقة بعد طبقة",
  deviceLaptopBody: "تُفحص كل طبقة قبل كتابة العرض.",
  deviceLaptopLabel: "لوحة أم وقرص صلب ولوحة مفاتيح لحاسوب محمول مفكك للإصلاح",
  deviceTabletTitle: "إصلاح دقيق، عن قرب",
  deviceTabletBody: "عمل على مستوى اللوحة ينقذ أجهزة تعتبرها ورش أخرى غير قابلة للإصلاح.",
  deviceTabletLabel: "فني يلحم لوحة أم لهاتف تحت المجهر",
  devicePhoneTitle: "مكونات الهاتف الداخلية",
  devicePhoneBody: "منفصلة طبقة بعد طبقة، كما على طاولة العمل.",
  devicePhoneLabel: "طبقات هاتف مفكك تطفو على خلفية سوداء",
  howTitle: "كيف يعمل FixMe", howSub: "أربع خطوات. بلا مكالمات طويلة. بلا أسعار مفاجئة.",
  step1Title: "صِف المشكلة",
  step1Body: "اسأل Fixpert، أو اكتب الطلب بنفسك.",
  step2Title: "شاهد الفنيين القريبين",
  step2Body: "التخصصات والخدمات والتقييمات — على خريطة وفي قائمة.",
  step3Title: "قارن العروض جنباً إلى جنب",
  step3Body: "السعر والمدة والمشمولات والتقييمات. جنباً إلى جنب.",
  step4Title: "تابع الإصلاح حتى السعر النهائي",
  step4Body: "من القبول إلى الاكتمال، والسعر النهائي مسجّل.",
  forCustomers: "للعملاء",
  custPoint1: "الأسباب المحتملة قبل أن تلتزم",
  custPoint2: "تقدير حذر، موضّح أنه تقدير",
  custPoint3: "عروض يمكنك مقارنتها فعلاً",
  custPoint4: "التقدم والسعر النهائي في مكان واحد",
  createCustomerAccount: "أنشئ حساب عميل",
  forTechnicians: "للفنيين",
  techPoint1: "الملف والتخصصات ومنطقة الخدمة",
  techPoint2: "طلبات تناسب أجهزتك",
  techPoint3: "قدّم عروضك بشروطك، في قائمة واحدة",
  techPoint4: "تقييمات تبني سمعتك",
  joinTechnician: "انضم كفنّي",
  meetTechs: "تعرّف على الفنيين", meetTechsSub: "فنيون موثّقون.",
  faqTitle: "أسئلة، بإجابات صادقة",
  faq1Q: "هل سعر المساعد هو ما سأدفعه؟",
  faq1A: "لا. يقدّر Fixpert من وصفك؛ ويؤكد الفنّي السعر في عرضه.",
  faq3Q: "كيف يتم توثيق الفنيين؟",
  faq3A: "يراجع مسؤولٌ كل فنّي قبل ظهور شارة التوثيق.",
  faq4Q: "ماذا لو تغيّر العرض؟",
  faq4A: "تبقى العروض والأسعار النهائية مسجلة على الطلب. أبلغ عن أي مشكلة من صفحة الطلب.",
  authHeadline1: "الإصلاح،", authHeadline2: "برؤية جديدة.",
  authTagline: "حساب واحد لكل عملية إصلاح.", newToFixMe: "جديد على FixMe؟",
  showPassword: "إظهار كلمة المرور", hidePassword: "إخفاء كلمة المرور",
  backToFixMe: "العودة إلى FixMe",
  loginTitle: "تسجيل الدخول", loginSub: "مرحباً بعودتك إلى FixMe.",
  email: "البريد الإلكتروني", password: "كلمة المرور", yourPassword: "كلمة المرور الخاصة بك",
  loggingIn: "جارٍ تسجيل الدخول…", forgotPassword: "نسيت كلمة المرور؟",
  createAccount: "أنشئ حساباً", welcomeBack: "مرحباً بعودتك.", signupTitle: "أنشئ حسابك", signupSub: "أولاً، من أنت على FixMe؟",
  accountType: "نوع الحساب", customerDesc: "أحتاج إلى إصلاح جهاز",
  technicianDesc: "أصلح الأجهزة للعملاء",
  fullName: "الاسم الكامل", yourName: "اسمك", passwordHint6: "6 أحرف على الأقل.",
  choosePassword: "اختر كلمة مرور", serviceArea: "منطقة الخدمة", yourArea: "منطقتك",
  areaPlaceholder: "مثال: وسط أوستن", creatingAccount: "جارٍ إنشاء الحساب…",
  createCustomerBtn: "إنشاء حساب عميل", createTechnicianBtn: "إنشاء حساب فنّي",
  alreadyAccount: "لديك حساب بالفعل؟",
  accountCreatedTech: "تم إنشاء الحساب. يوثّق مسؤولٌ حسابات الفنيين.",
  accountCreatedCustomer: "تم إنشاء الحساب — مرحباً بك في FixMe.",
  forgotTitle: "نسيت كلمة المرور؟",
  forgotSub: "لا يُرسَل أي بريد — استخدم الرمز الظاهر أدناه.",
  getResetCode: "احصل على الرمز", checking: "جارٍ التحقق…",
  yourResetCode: "رمز إعادة التعيين هو", resetCode: "رمز إعادة التعيين",
  pasteCode: "الصق الرمز أعلاه", newPassword: "كلمة المرور الجديدة",
  chooseNewPassword: "اختر كلمة مرور جديدة",
  confirmNewPassword: "تأكيد كلمة المرور الجديدة",
  repeatNewPassword: "كرّر كلمة المرور الجديدة",
  setNewPassword: "تعيين كلمة المرور الجديدة", resetting: "جارٍ إعادة التعيين…",
  passwordResetDone: "تمت إعادة تعيين كلمة المرور. سجّل الدخول بالجديدة.",
  goToLogin: "اذهب إلى تسجيل الدخول", backToLogin: "العودة إلى تسجيل الدخول",
  errPasswordShort: "اختر كلمة مرور من 6 أحرف على الأقل.",
  errPasswordMismatch: "كلمتا المرور غير متطابقتين.",
  toastPasswordReset: "تمت إعادة تعيين كلمة المرور. سجّل الدخول بالجديدة.",
  timelineSent: "أُرسل الطلب", timelineOffers: "تم استلام العروض",
  timelineAccepted: "تم قبول العرض", timelineInProgress: "الإصلاح قيد التنفيذ",
  timelineCompleted: "اكتمل", requestCancelled: "تم إلغاء هذا الطلب.",
  repairProgress: "تقدم الإصلاح: {status}",
  lowestPrice: "أقل سعر", fastest: "الأسرع", bestRated: "الأعلى تقييماً",
  quotedPrice: "سعر العرض", turnaround: "المدة", rating: "التقييم",
  whatsIncluded: "ما يشمله العرض", askTechnician: "اسأل الفنّي",
  noReviewsYet: "لا تقييمات بعد",
  welcomeBackName: "مرحباً بعودتك، {name}",
  quotesWaitingOne: "لديك عرض {n} بانتظار المقارنة.",
  quotesWaitingOther: "لديك {n} عروض بانتظار المقارنة.",
  repairsInMotionOne: "إصلاح {n} قيد التنفيذ.", repairsInMotionOther: "{n} إصلاحات قيد التنفيذ.",
  noActiveRepairsMsg: "لا إصلاحات نشطة الآن. Fixpert هنا عندما يتعطل شيء.",
  newRepairRequest: "طلب إصلاح جديد", askFix: "اسأل Fixpert",
  quickActions: "إجراءات سريعة", qaAssistant: "المساعد الذكي",
  qaAssistantDesc: "افهم المشكلة", qaNew: "طلب جديد", qaNewDesc: "صِف جهازك",
  qaTechs: "الفنيون القريبون", qaTechsDesc: "الخريطة والملفات",
  qaCompare: "مقارنة العروض", waitingCount: "{n} بانتظارك",
  activeRequests: "الطلبات النشطة", nothingWorkshop: "لا شيء في الورشة",
  nothingWorkshopBody: "تظهر الطلبات المرسلة هنا مع الحالة والعروض.",
  recentActivity: "النشاط الأخير",
  activityEmpty: "ستظهر هنا العروض الجديدة وتغيرات الحالة.",
  activityQuoted: "قدّم {tech} عرضاً بسعر {price} لجهازك {device}",
  estimatesVsFinal: "التقديرات مقابل الأسعار النهائية",
  estimatesVsFinalBody: "تقدير Fixpert إرشادي. العرض هو السعر الذي تقارنه؛ ويُسجَّل السعر النهائي عند الاكتمال.",
  assistantGreeting: "مرحباً، أنا Fixpert. أي جهاز يسبب المشكلة، وماذا يفعل — أو لا يفعل؟",
  fixAssistantTitle: "Fixpert، مساعد الإصلاح الخاص بك",
  stateThinking: "يستمع ويفكر…", stateNeedsInfo: "يحتاج إلى مزيد من المعلومات",
  stateSuccess: "جاهز لإعداد طلبك", stateResponding: "يشرح ما وجده",
  stateIdle: "جاهز متى كنت جاهزاً",
  assistantDisclaimer: "أسباب محتملة ونطاق تقديري — لا شيء مضمون. يؤكد الفنّي كليهما بعد الفحص.",
  suggestion1: "انكسرت شاشة الآيفون بعد سقوطه",
  suggestion2: "الحاسوب المحمول لا يعمل",
  suggestion3: "بطارية الهاتف تفرغ بسرعة",
  fixThinking: "Fixpert يفكر", possibleCauses: "الأسباب المحتملة",
  estimatedRange: "نطاق الإصلاح التقديري",
  estimateDisclaimer: "تقدير من وصفك فقط — وليس سعراً نهائياً مضموناً. يقدم الفنيون أسعارهم الخاصة.",
  draftRequest: "مسودة طلب الإصلاح", useDraft: "استخدم هذا في طلب إصلاح",
  deviceRepairTitle: "إصلاح {device}", repairRequestFallback: "طلب إصلاح",
  assistantInputLabel: "صِف مشكلة جهازك",
  assistantInputPh: "مثال: iPhone 13، الشاشة تومض منذ سقط مني…",
  send: "إرسال",
  newRequestTitle: "إنشاء طلب إصلاح",
  newRequestSub: "كلما كان الوصف أوضح، كانت العروض أفضل.",
  prefilledFromChat: "مُعبّأ مسبقاً من محادثتك مع Fixpert",
  prefilledEstimate: " — التقدير {range} (إرشادي فقط)",
  editBeforeSubmit: ". عدّل أي شيء قبل الإرسال.",
  deviceCategory: "فئة الجهاز", brand: "العلامة التجارية", brandPh: "مثال: Apple",
  model: "الطراز", modelPh: "مثال: iPhone 13", problemTitle: "عنوان المشكلة",
  problemTitlePh: "مثال: شاشة مكسورة واللمس يعمل",
  whatHappened: "ماذا حدث؟",
  whatHappenedHint: "الأعراض، ومتى بدأت، وما حدث قبلها مباشرة، وما جربته بالفعل.",
  descriptionPh: "صِف المشكلة…", yourLocation: "موقعك",
  photoOptional: "صورة (اختياري)", changePhoto: "تغيير الصورة", addPhoto: "إضافة صورة",
  attachPhotoLabel: "إرفاق صورة للجهاز", attachedPhotoAlt: "صورة جهازك المرفقة",
  submitRequest: "إرسال الطلب", submitting: "جارٍ الإرسال…", askFixFirst: "اسأل Fixpert أولاً",
  errImageFile: "اختر ملف صورة من فضلك.",
  errTitleShort: "أعطِ المشكلة عنواناً قصيراً (4 أحرف على الأقل).",
  errDescriptionShort: "صِف المشكلة بمزيد من التفصيل ليقدم الفنيون عروضاً دقيقة.",
  toastRequestSubmitted: "تم إرسال طلب الإصلاح. يمكن للفنيين الآن تقديم عروضهم.",
  techniciansTitle: "الفنيون القريبون",
  techniciansSub: "فنيون حول أوستن. اختر علامة أو ملفاً للخدمات والتقييمات.",
  searchTechs: "البحث عن فنيين", searchTechsPh: "ابحث بالاسم أو المنطقة أو التخصص…",
  verifiedOnly: "الموثّقون فقط", useMyLocation: "استخدم موقعي",
  geoUnavailable: "تحديد الموقع غير متاح في هذا المتصفح.",
  geoAsking: "جارٍ طلب الإذن من متصفحك…", geoSorted: "مرتبون حسب المسافة منك.",
  geoDeclined: "تم رفض إذن الموقع — يظهر الفنيون مرتبين حسب التقييم بدلاً من ذلك.",
  mapUnavailable: "الخريطة غير متاحة هنا",
  mapUnavailableBody: "تعذّر تحميل الخريطة التفاعلية في هذا العرض. قائمة الفنيين بجانبها تحتوي المعلومات نفسها.",
  noTechsMatch: "لا فنيين مطابقين",
  noTechsMatchBody: "جرّب بحثاً آخر أو ألغِ مرشح الموثّقين فقط.",
  noMapPin: "لا علامة خريطة لهذا الفنّي", kmAway: "على بعد {dist} كم",
  compareTitle: "مقارنة العروض",
  compareSub: "السعر والمدة والمشمولات والتقييمات — جنباً إلى جنب.",
  noQuotesCompare: "لا عروض للمقارنة بعد",
  noQuotesCompareBody: "أرسل طلب إصلاح وستصل عروض الفنيين هنا للمقارنة جنباً إلى جنب.",
  repairRequestLabel: "طلب الإصلاح",
  chooseRequestLabel: "اختر طلب إصلاح لمقارنة عروضه",
  fixEstimateWas: "كان تقدير Fixpert هو {range} (إرشادي فقط). ",
  quotesOwnPrices: "العروض أدناه هي أسعار الفنيين أنفسهم؛ ويُسجَّل السعر النهائي عند اكتمال الإصلاح.",
  acceptQuote: "قبول عرض {price}",
  toastQuoteAcceptedNotify: "تم قبول العرض.",
  myRequestsTitle: "طلباتي", myRequestsSub: "كل طلب وعروضه وسجل إصلاحه.",
  newRequest: "طلب جديد", filterByStatus: "التصفية حسب الحالة",
  noRequestsHere: "لا طلبات هنا", noRequestsYet: "لم ترسل أي طلب إصلاح بعد.",
  noRequestsStatus: "لا طلبات بهذه الحالة الآن.",
  backToRequests: "العودة إلى الطلبات", submittedAgo: "أُرسل {time}",
  guideOnly: "إرشادي فقط", acceptedQuote: "العرض المقبول", finalPrice: "السعر النهائي",
  recordedOnCompletion: "يُسجَّل عند الاكتمال", offers: "العروض",
  compareQuotesOne: "قارن عرض {n}", compareQuotesOther: "قارن {n} عروض",
  cancelRequest: "إلغاء الطلب", yesCancel: "نعم، ألغِه", keepRequest: "الاحتفاظ بالطلب",
  offersCount: "العروض ({n})", waitingQuotes: "بانتظار عروض الفنيين",
  waitingQuotesBody: "يمكن للفنيين الذين يصلحون هذا النوع من الأجهزة الآن رؤية طلبك وإرسال عروضهم.",
  leaveReview: "اترك تقييماً", howWasRepair: "كيف كان الإصلاح لدى {name}؟",
  yourRating: "تقييمك", starOne: "نجمة {n}", starOther: "{n} نجوم",
  yourReview: "مراجعتك", reviewPh: "ما الذي سار جيداً؟ هل كان السعر النهائي كما في العرض؟",
  publishReview: "نشر التقييم", reportIssue: "الإبلاغ عن مشكلة في هذا الطلب",
  whatsIssue: "ما المشكلة؟", reportPh: "مثال: اختلف السعر النهائي عن العرض",
  sendReport: "إرسال البلاغ", requestNotFound: "الطلب غير موجود",
  requestNotFoundBody: "ربما تم حذفه.",
  requestPhotoAlt: "صورة مرفقة بطلب إصلاح {device}",
  toastQuoteAccepted: "تم قبول العرض.", toastRequestCancelled: "تم إلغاء الطلب.",
  toastReviewPublished: "شكراً — تم نشر تقييمك.",
  toastReportSent: "تم إرسال البلاغ إلى فريق FixMe.",
  reportDetail: "طلب رقم {id}: {device} — {title}",
  reviewsFromOne: "{avg} من تقييم {n}", reviewsFromOther: "{avg} من {n} تقييمات",
  verificationPending: "التوثيق قيد الانتظار", uploadPhoto: "رفع صورة الملف الشخصي",
  savePhoto: "حفظ الصورة", savingPhoto: "جارٍ حفظ الصورة…", removePhoto: "إزالة الصورة",
  removing: "جارٍ الإزالة…",
  previewNote: "المعاينة أعلاه — اختر «حفظ الصورة» لاستخدامها في كل FixMe.",
  errPhotoType: "اختر صورة PNG أو JPEG أو WebP أو GIF من فضلك.",
  errPhotoSize: "هذه الصورة كبيرة جداً. اختر صورة أقل من 6 ميغابايت.",
  techAwaitingVerification: "حسابك كفنّي بانتظار توثيق المسؤول. أكمل ملفك وخدماتك ليكون الفحص سريعاً.",
  professionalProfile: "الملف المهني",
  adminProfileSettings: "ملف المسؤول وإعدادات الحساب",
  profileSettings: "الملف الشخصي وإعدادات الحساب",
  phone: "الهاتف", signInEmailHint: "بريد تسجيل الدخول الخاص بك.",
  accountTypeLabel: "نوع الحساب", serviceLocation: "موقع الخدمة",
  specialties: "التخصصات",
  specialtiesHint: "مفصولة بفواصل، مثال: استبدال الشاشة، البطارية، iPhone",
  aboutYou: "نبذة عنك",
  aboutTechHint: "الخبرة والمدة وطريقة عملك. يقرأ العملاء هذا قبل قبول العرض.",
  aboutAdminHint: "ملاحظة قصيرة عن دورك في فريق FixMe.",
  saveProfile: "حفظ الملف الشخصي", saving: "جارٍ الحفظ…",
  toastProfileSaved: "تم حفظ الملف الشخصي.", toastPhotoSaved: "تم حفظ صورة الملف الشخصي.",
  toastPhotoRemoved: "تمت إزالة صورة الملف الشخصي.",
  addSpecialties: "أضف تخصصاتك", viewIncoming: "عرض الطلبات الواردة",
  verificationPendingBanner: "التوثيق قيد الانتظار — يراجع مسؤولٌ حسابات الفنيين الجدد. ما زال بإمكانك إكمال ملفك وخدماتك.",
  performanceOverview: "نظرة عامة على الأداء", incomingStat: "الطلبات الواردة",
  waitingForQuotes: "بانتظار العروض", activeRepairs: "الإصلاحات النشطة",
  acceptedOrInProgress: "مقبولة أو قيد التنفيذ", completedStat: "المكتملة",
  inFinalPrices: "{amount} في الأسعار النهائية", ratingStat: "التقييم",
  reviewsCountOne: "تقييم {n}", reviewsCountOther: "{n} تقييمات",
  newestIncoming: "أحدث الطلبات الواردة", noNewRequests: "لا طلبات جديدة",
  noNewRequestsBody: "ستظهر طلبات المنصة هنا عندما يرسلها العملاء.",
  noActiveRepairsTitle: "لا إصلاحات نشطة",
  noActiveRepairsBody: "تصبح العروض المقبولة إصلاحات هنا، جاهزة لتحديثات الحالة.",
  yourPrice: "سعرك ($)", turnaroundDays: "المدة (أيام)",
  includesPh: "مثال: شاشة بجودة OEM، تركيب، ضمان 12 شهراً",
  messageToCustomer: "رسالة إلى العميل",
  messagePh: "ما تعتقد أنه المشكلة، وما ستفحصه أولاً، وأي شيء قد يغيّر السعر…",
  errQuotePrice: "أدخل سعر عرضك بالدولار.",
  errQuoteMessage: "أضف رسالة قصيرة تشرح طريقتك.",
  sendQuote: "إرسال العرض", sending: "جارٍ الإرسال…", toastQuoteSent: "تم إرسال العرض إلى العميل.",
  incomingTitle: "الطلبات الواردة",
  incomingSub: "طلبات مفتوحة. افحص، ثم قدّم عرضك.",
  noOpenRequests: "لا طلبات مفتوحة", noOpenRequestsBody: "ستظهر طلبات العملاء الجديدة هنا.",
  assistantEstimateInline: "تقدير المساعد {range}", youQuoted: "قدّمت عرضاً بسعر {price}",
  sendAQuote: "إرسال عرض", quoteOnLabel: "عرض على طلب {device}",
  closeQuoteLabel: "إغلاق طلب {device}",
  customerPhotoAlt: "صورة العميل لجهاز {device}",
  myQuotesTitle: "عروضي", myQuotesSub: "كل عرض أرسلته وحالته.",
  noQuotesYet: "لا عروض بعد", noQuotesYetBody: "قدّم عروضاً على الطلبات الواردة وستُتابع هنا.",
  seeIncoming: "شاهد الطلبات الواردة", requestRemoved: "تم حذف الطلب",
  sentTurnaround: "أُرسل {time} · مدة {days}", withdraw: "سحب",
  toastQuoteWithdrawn: "تم سحب العرض.",
  repairsTitle: "الإصلاحات",
  repairsSub: "حدّث التقدم؛ وسجّل السعر النهائي عند الاكتمال.",
  noAcceptedRepairs: "لا إصلاحات مقبولة بعد",
  noAcceptedRepairsBody: "عندما يقبل عميل عرضك، يصل العمل إلى هنا.",
  quotedAmount: "العرض {price}", startRepair: "بدء الإصلاح",
  finalPriceInput: "السعر النهائي ($)", finalPriceFor: "السعر النهائي لجهاز {device}",
  completeRepair: "إكمال الإصلاح",
  finalPriceNote: "يرى العميل هذا السعر النهائي بجانب عرضك المقبول.",
  toastRepairUpdated: "تم تحديث الإصلاح.",
  myServices: "خدماتي", myServicesSub: "خدمات ملفك، مع أسعار البداية.",
  noServices: "لا خدمات بعد",
  noServicesBody: "أضف الإصلاحات التي تقدمها ليعرف العملاء ما يطلبونه منك.",
  hidden: "مخفي", hide: "إخفاء", show: "إظهار", deleteService: "حذف {name}",
  editService: "تعديل الخدمة", addService: "إضافة خدمة",
  serviceName: "اسم الخدمة", serviceNamePh: "مثال: استبدال الشاشة",
  deviceTypes: "أنواع الأجهزة", deviceTypesPh: "مثال: iPhone, Samsung, Pixel",
  priceFrom: "السعر ابتداءً من ($)", description: "الوصف",
  serviceDescPh: "ما يشمله، الضمان، المدة…",
  errServiceName: "سمِّ الخدمة، مثال: استبدال الشاشة.",
  saveChanges: "حفظ التغييرات", toastServiceSaved: "تم حفظ الخدمة.",
  toastServiceRemoved: "تم حذف الخدمة.",
  customerReviews: "تقييمات العملاء",
  avgFromReviewsOne: "متوسط {avg} من تقييم {n}",
  avgFromReviewsOther: "متوسط {avg} من {n} تقييمات",
  noReviewsBody: "يمكن للعملاء تقييم الإصلاحات المكتملة وستظهر هنا.",
  platformOverview: "نظرة عامة على المنصة",
  techsAwaitingOne: "فنّي {n} بانتظار التوثيق",
  techsAwaitingOther: "{n} فنيون بانتظار التوثيق",
  keyStats: "الإحصائيات الرئيسية", repairRequestsStat: "طلبات الإصلاح",
  verifiedCount: "{n} موثّقون", completedCount: "{n} مكتملة",
  finalPriceTotal: "مجموع الأسعار النهائية", completedRepairsSub: "الإصلاحات المكتملة",
  requestsByStatus: "الطلبات حسب الحالة", chartRequests: "الطلبات",
  openReportsOne: "مشكلة مُبلّغ عنها مفتوحة {n}",
  openReportsOther: "{n} مشاكل مُبلّغ عنها مفتوحة",
  reviewInRequests: "راجع في الطلبات",
  usersTitle: "المستخدمون",
  usersSub: "لا تستطيع الحسابات الموقوفة تسجيل الدخول.",
  searchUsers: "البحث عن مستخدمين", searchUsersPh: "ابحث بالاسم أو البريد أو المنطقة…",
  filterByRole: "التصفية حسب الدور", allRoles: "كل الأدوار", joinedAgo: "انضم {time}",
  suspended: "موقوف", reactivate: "إعادة تفعيل", suspend: "إيقاف",
  noUsersMatch: "لا مستخدمين مطابقين",
  noUsersMatchBody: "جرّب بحثاً آخر أو مرشح دور آخر.",
  toastAccountUpdated: "تم تحديث الحساب.",
  verificationTitle: "توثيق الفنيين",
  verificationSub: "اعتمد شارة التوثيق التي يراها العملاء.",
  servicesCountOne: "خدمة {n}", servicesCountOther: "{n} خدمات",
  awaitingReview: "بانتظار المراجعة", revokeVerification: "إلغاء التوثيق",
  verifyTechnician: "توثيق الفنّي", noBio: "لم تُقدَّم نبذة بعد.",
  toastVerificationUpdated: "تم تحديث التوثيق.",
  repairRequestsTitle: "طلبات الإصلاح",
  monitorSub: "كل طلب على المنصة.",
  noRequestsStatusAdmin: "لا طلبات بهذه الحالة", tryAnotherFilter: "جرّب مرشحاً آخر.",
  reportedIssues: "المشاكل المُبلّغ عنها", noReports: "لا بلاغات",
  noReportsBody: "ستظهر هنا المشاكل التي يبلغ عنها المستخدمون.",
  byReporter: "بواسطة {name} · {time}", markResolved: "وضع علامة محلول",
  toastReportResolved: "تم حل البلاغ.",
  "reportStatus.open": "مفتوح", "reportStatus.resolved": "محلول",
  statistics: "الإحصائيات", statsSub: "الطلبات والعروض والتقييمات في لمحة.",
  avgQuote: "متوسط العرض", quotesSent: "{n} عرض مُرسل",
  avgFinalPrice: "متوسط السعر النهائي", completedRepairsCount: "{n} إصلاحات مكتملة",
  quoteAcceptance: "قبول العروض", acceptedOfAll: "المقبولة من كل العروض",
  avgRatingSub: "متوسط التقييم {avg}", requestsByCategory: "الطلبات حسب فئة الجهاز",
  loadingFixMe: "جارٍ تحميل FixMe…", loadingSub: "Fixpert يجلب مفاتيح الورشة.",
  couldntLoad: "تعذّر تحميل FixMe",
  loadErrorFallback: "حدث خطأ أثناء التحميل.",
  tryAgain: "حاول مرة أخرى", welcomeFixMe: "مرحباً بك في FixMe",
  notReady: "FixMe يستعد. أعد التحميل بعد لحظة.",
  reload: "إعادة التحميل", loggedOut: "تم تسجيل الخروج.",
  openMenu: "فتح قائمة التنقل", closeMenu: "إغلاق القائمة",
  navigationMenu: "قائمة التنقل", primaryNav: "الرئيسية",
  roleNavigation: "تنقل {role}",
  "nav.home": "الرئيسية", "nav.dashboard": "لوحة التحكم", "nav.assistant": "المساعد الذكي",
  "nav.newRequest": "طلب جديد", "nav.technicians": "الفنيون",
  "nav.compare": "مقارنة العروض", "nav.myRequests": "طلباتي", "nav.profile": "الملف الشخصي",
  "nav.incoming": "الطلبات الواردة", "nav.myQuotes": "عروضي", "nav.repairs": "الإصلاحات",
  "nav.services": "الخدمات", "nav.reviews": "التقييمات", "nav.users": "المستخدمون",
  "nav.verification": "التوثيق", "nav.requestsReports": "الطلبات والبلاغات",
  "nav.statistics": "الإحصائيات",
  "navShort.home": "الرئيسية", "navShort.dashboard": "اللوحة", "navShort.assistant": "المساعد",
  "navShort.new": "جديد", "navShort.techs": "الفنيون", "navShort.compare": "المقارنة",
  "navShort.requests": "الطلبات", "navShort.profile": "الملف",
  "navShort.incoming": "الواردة", "navShort.quotes": "العروض", "navShort.repairs": "الإصلاحات",
  "navShort.services": "الخدمات", "navShort.reviews": "التقييمات", "navShort.users": "المستخدمون",
  "navShort.verify": "التوثيق", "navShort.stats": "الإحصائيات",
};

const DICTS: Record<Lang, Record<string, string>> = { en, fr, ar };

// Module-level current language for non-component helpers (money, timeAgo,
// status labels, server-message translation). The provider keeps it in sync
// and re-renders consumers whenever it changes.
let currentLang: Lang = "en";
export function getLang(): Lang { return currentLang; }

export function translate(lang: Lang, key: string, params?: Record<string, string | number>): string {
  let s = DICTS[lang][key] ?? en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) s = s.split(`{${k}}`).join(String(v));
  }
  return s;
}
/** Translate with the current language (for helpers outside components). */
export function tr(key: string, params?: Record<string, string | number>): string {
  return translate(currentLang, key, params);
}
/** Plural-aware: picks `${key}One` when n === 1, else `${key}Other`. */
export function tp(key: string, n: number, params?: Record<string, string | number>): string {
  return tr(n === 1 ? `${key}One` : `${key}Other`, { n, ...params });
}

export function money(n: number | null | undefined): string {
  if (n == null) return "—";
  return new Intl.NumberFormat(LOCALES[currentLang], {
    style: "currency", currency: "USD", maximumFractionDigits: 0,
  }).format(n);
}
export function num(n: number, digits = 1): string {
  return new Intl.NumberFormat(LOCALES[currentLang], {
    minimumFractionDigits: digits, maximumFractionDigits: digits,
  }).format(n);
}
export function daysLabel(n: number): string {
  return tr(n === 1 ? "day" : "days", { n });
}

export function timeAgo(iso: string): string {
  const s = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  const lang = currentLang;
  if (s < 3600) {
    const m = Math.max(1, Math.floor(s / 60));
    if (lang === "fr") return `il y a ${m} min`;
    if (lang === "ar") return m === 1 ? "قبل دقيقة" : m === 2 ? "قبل دقيقتين" : m <= 10 ? `قبل ${m} دقائق` : `قبل ${m} دقيقة`;
    return `${m}m ago`;
  }
  if (s < 86400) {
    const h = Math.floor(s / 3600);
    if (lang === "fr") return `il y a ${h} h`;
    if (lang === "ar") return h === 1 ? "قبل ساعة" : h === 2 ? "قبل ساعتين" : h <= 10 ? `قبل ${h} ساعات` : `قبل ${h} ساعة`;
    return `${h}h ago`;
  }
  const d = Math.floor(s / 86400);
  if (lang === "fr") return d === 1 ? "hier" : `il y a ${d} jours`;
  if (lang === "ar") return d === 1 ? "أمس" : d === 2 ? "قبل يومين" : d <= 10 ? `قبل ${d} أيام` : `قبل ${d} يوماً`;
  return d === 1 ? "Yesterday" : `${d} days ago`;
}

// Server actions return English error/message strings (the future Laravel
// API contract). Translate the known ones for display; unknown strings
// pass through unchanged.
const SERVER_MESSAGES: Record<string, { fr: string; ar: string }> = {
  "Please log in again to continue.": { fr: "Veuillez vous reconnecter pour continuer.", ar: "سجّل الدخول مرة أخرى للمتابعة." },
  "An account with this email already exists. Try logging in instead.": { fr: "Un compte avec cet e-mail existe déjà. Essayez de vous connecter.", ar: "يوجد حساب بهذا البريد بالفعل. جرّب تسجيل الدخول." },
  "Could not create the account. Please try again.": { fr: "Impossible de créer le compte. Réessayez.", ar: "تعذّر إنشاء الحساب. حاول مرة أخرى." },
  "Email or password is incorrect.": { fr: "E-mail ou mot de passe incorrect.", ar: "البريد الإلكتروني أو كلمة المرور غير صحيحة." },
  "This account is suspended. Contact the FixMe team for help.": { fr: "Ce compte est suspendu. Contactez l'équipe FixMe.", ar: "هذا الحساب موقوف. تواصل مع فريق FixMe للمساعدة." },
  "No account uses that email. Check the spelling, or create an account instead.": { fr: "Aucun compte n'utilise cet e-mail. Vérifiez l'orthographe ou créez un compte.", ar: "لا حساب يستخدم هذا البريد. تحقق من الإملاء أو أنشئ حساباً." },
  "Password reset isn't available for this account here. Contact the FixMe team for help.": { fr: "La réinitialisation du mot de passe n'est pas disponible pour ce compte ici. Contactez l'équipe FixMe.", ar: "إعادة تعيين كلمة المرور غير متاحة لهذا الحساب هنا. تواصل مع فريق FixMe للمساعدة." },
  "Use the reset code shown below to set a new password. It expires in 30 minutes.": { fr: "Utilisez le code ci-dessous pour définir un nouveau mot de passe. Il expire dans 30 minutes.", ar: "استخدم الرمز أدناه لتعيين كلمة مرور جديدة. ينتهي خلال 30 دقيقة." },
  "That reset code is not valid. Request a new code and try again.": { fr: "Ce code n'est pas valide. Demandez-en un nouveau et réessayez.", ar: "رمز إعادة التعيين غير صالح. اطلب رمزاً جديداً وحاول مرة أخرى." },
  "That reset code has expired. Request a new code and try again.": { fr: "Ce code a expiré. Demandez-en un nouveau et réessayez.", ar: "انتهت صلاحية الرمز. اطلب رمزاً جديداً وحاول مرة أخرى." },
  "You can only change your own profile photo.": { fr: "Vous ne pouvez changer que votre propre photo de profil.", ar: "يمكنك تغيير صورة ملفك الشخصي فقط." },
  "Please choose a PNG, JPEG, WebP, or GIF image.": { fr: "Veuillez choisir une image PNG, JPEG, WebP ou GIF.", ar: "اختر صورة PNG أو JPEG أو WebP أو GIF من فضلك." },
  "That photo is too large. Please choose an image under 6 MB.": { fr: "Cette photo est trop grande. Choisissez une image de moins de 6 Mo.", ar: "هذه الصورة كبيرة جداً. اختر صورة أقل من 6 ميغابايت." },
  "You can only edit your own profile.": { fr: "Vous ne pouvez modifier que votre propre profil.", ar: "يمكنك تعديل ملفك الشخصي فقط." },
  "Only the signed-in customer can submit this request.": { fr: "Seul le client connecté peut soumettre cette demande.", ar: "يمكن للعميل المسجل فقط إرسال هذا الطلب." },
  "Could not submit the request. Please try again.": { fr: "Impossible d'envoyer la demande. Réessayez.", ar: "تعذّر إرسال الطلب. حاول مرة أخرى." },
  "You can only cancel your own request.": { fr: "Vous ne pouvez annuler que votre propre demande.", ar: "يمكنك إلغاء طلبك فقط." },
  "Only the signed-in technician can send this quote.": { fr: "Seul le technicien connecté peut envoyer ce devis.", ar: "يمكن للفنّي المسجل فقط إرسال هذا العرض." },
  "That request no longer exists.": { fr: "Cette demande n'existe plus.", ar: "هذا الطلب لم يعد موجوداً." },
  "This request is no longer accepting quotes.": { fr: "Cette demande n'accepte plus de devis.", ar: "لم يعد هذا الطلب يقبل العروض." },
  "You already have a pending quote on this request. Withdraw it before sending a new one.": { fr: "Vous avez déjà un devis en attente sur cette demande. Retirez-le avant d'en envoyer un nouveau.", ar: "لديك عرض قيد الانتظار على هذا الطلب بالفعل. اسحبه قبل إرسال عرض جديد." },
  "Could not send the quote. Please try again.": { fr: "Impossible d'envoyer le devis. Réessayez.", ar: "تعذّر إرسال العرض. حاول مرة أخرى." },
  "You can only withdraw your own quote.": { fr: "Vous ne pouvez retirer que votre propre devis.", ar: "يمكنك سحب عرضك فقط." },
  "That quote is no longer available.": { fr: "Ce devis n'est plus disponible.", ar: "هذا العرض لم يعد متاحاً." },
  "You can only accept quotes on your own request.": { fr: "Vous ne pouvez accepter des devis que sur votre propre demande.", ar: "يمكنك قبول العروض على طلبك فقط." },
  "Only the assigned technician can update this repair.": { fr: "Seul le technicien assigné peut mettre à jour cette réparation.", ar: "يمكن للفنّي المكلّف فقط تحديث هذا الإصلاح." },
  "You can only manage your own services.": { fr: "Vous ne pouvez gérer que vos propres services.", ar: "يمكنك إدارة خدماتك فقط." },
  "That service no longer exists.": { fr: "Ce service n'existe plus.", ar: "هذه الخدمة لم تعد موجودة." },
  "You can only edit your own services.": { fr: "Vous ne pouvez modifier que vos propres services.", ar: "يمكنك تعديل خدماتك فقط." },
  "You can only delete your own services.": { fr: "Vous ne pouvez supprimer que vos propres services.", ar: "يمكنك حذف خدماتك فقط." },
  "You can only review as yourself.": { fr: "Vous ne pouvez évaluer qu'en votre nom.", ar: "يمكنك التقييم باسمك فقط." },
  "You can only review your own completed repair.": { fr: "Vous ne pouvez évaluer que votre propre réparation terminée.", ar: "يمكنك تقييم إصلاحك المكتمل فقط." },
  "You can review this repair once it is completed.": { fr: "Vous pourrez évaluer cette réparation une fois terminée.", ar: "يمكنك تقييم هذا الإصلاح بعد اكتماله." },
  "That technician did not complete this repair.": { fr: "Ce technicien n'a pas effectué cette réparation.", ar: "هذا الفنّي لم يكمل هذا الإصلاح." },
  "You have already reviewed this repair.": { fr: "Vous avez déjà évalué cette réparation.", ar: "لقد قيّمت هذا الإصلاح بالفعل." },
  "Admins only.": { fr: "Administrateurs uniquement.", ar: "للمسؤولين فقط." },
  "You can only report as yourself.": { fr: "Vous ne pouvez signaler qu'en votre nom.", ar: "يمكنك الإبلاغ باسمك فقط." },
};

export function translateServerMessage(msg: string): string {
  if (currentLang === "en") return msg;
  const hit = SERVER_MESSAGES[msg];
  if (hit) return hit[currentLang];
  const cancel = /^This request is already (\w+) and cannot be cancelled\.$/.exec(msg);
  if (cancel) {
    const status = tr(`status.${cancel[1]}`);
    return currentLang === "fr"
      ? `Cette demande est déjà « ${status} » et ne peut pas être annulée.`
      : `هذا الطلب حالته «${status}» بالفعل ولا يمكن إلغاؤه.`;
  }
  const withdraw = /^Only a pending quote can be withdrawn — this quote is (\w+)\.$/.exec(msg);
  if (withdraw) {
    const status = tr(`quoteStatus.${withdraw[1]}`);
    return currentLang === "fr"
      ? `Seul un devis en attente peut être retiré — celui-ci est « ${status} ».`
      : `يمكن سحب العرض قيد الانتظار فقط — هذا العرض حالته «${status}».`;
  }
  return msg;
}

/* ------------------------- preferences context ------------------------ */

type Prefs = {
  lang: Lang;
  setLang: (l: Lang) => void;
  theme: Theme;
  /** Origin (viewport px) the circular theme reveal expands from —
      the centre of the toggle button that was pressed. */
  toggleTheme: (origin?: { x: number; y: number }) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
  tp: (key: string, n: number, params?: Record<string, string | number>) => string;
};

const PrefsContext = createContext<Prefs | null>(null);

export function useI18n(): Prefs {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error("useI18n outside PreferencesProvider");
  return ctx;
}

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem("fixme-lang");
    if (saved === "en" || saved === "fr" || saved === "ar") return saved;
  } catch { /* storage unavailable */ }
  const nav = (navigator.language || "en").toLowerCase();
  if (nav.startsWith("ar")) return "ar";
  if (nav.startsWith("fr")) return "fr";
  return "en";
}
function initialTheme(): Theme {
  try {
    const saved = localStorage.getItem("fixme-theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* storage unavailable */ }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function applyToDocument(lang: Lang, theme: Theme) {
  currentLang = lang;
  const root = document.documentElement;
  root.lang = lang;
  root.dir = lang === "ar" ? "rtl" : "ltr";
  root.dataset.theme = theme;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#101b17" : "#fcfaef");
}

/** Call once before first render so there is no theme/language flash. */
export function applyInitialPreferences() {
  applyToDocument(initialLang(), initialTheme());
}

/* The View Transition API is not in every TS DOM lib / browser yet,
   so it is reached through a narrow structural type. */
type ThemeViewTransition = {
  ready: Promise<void>;
  finished: Promise<void>;
};
type DocumentWithViewTransition = Document & {
  startViewTransition?: (update: () => void) => ThemeViewTransition;
};

/** Matches the reveal duration in theme.css. */
const THEME_TRANSITION_MS = 900;

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const [theme, setThemeState] = useState<Theme>(initialTheme);
  /* One theme animation at a time: extra toggle presses while the
     reveal (or the CSS fallback fade) is running are ignored, so two
     transitions can never fight over the same snapshots/classes. */
  const themeAnimatingRef = useRef(false);
  const themeFallbackTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => { applyToDocument(lang, theme); }, [lang, theme]);

  useEffect(() => () => {
    window.clearTimeout(themeFallbackTimerRef.current);
    document.documentElement.classList.remove("theme-vt-active", "theme-color-transition");
  }, []);

  // Until the user picks a theme (which persists it), follow OS changes.
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!mq) return;
    const onChange = (e: MediaQueryListEvent) => {
      try {
        if (localStorage.getItem("fixme-theme")) return;
      } catch { /* storage unavailable: still follow the OS */ }
      setThemeState(e.matches ? "dark" : "light");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const value: Prefs = {
    lang,
    theme,
    setLang: (l) => {
      try { localStorage.setItem("fixme-lang", l); } catch { /* ignore */ }
      applyToDocument(l, theme);
      setLangState(l);
    },
    toggleTheme: (origin) => {
      if (themeAnimatingRef.current) return;
      const next: Theme = theme === "dark" ? "light" : "dark";
      try { localStorage.setItem("fixme-theme", next); } catch { /* ignore */ }

      const root = document.documentElement;
      const reducedMotion =
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
      const applyNext = () => {
        applyToDocument(lang, next);
        setThemeState(next);
      };

      /* Reduced motion: switch instantly, exactly as before. */
      if (reducedMotion) {
        applyNext();
        return;
      }

      const startViewTransition = (document as DocumentWithViewTransition)
        .startViewTransition;

      if (typeof startViewTransition === "function") {
        /* Circular reveal: the browser snapshots the current theme,
           the new theme is applied inside the update callback, and
           theme.css expands a clip-path circle on the new snapshot
           from the toggle button across the whole viewport. Works
           identically light→dark and dark→light. */
        const x = origin?.x ?? window.innerWidth / 2;
        const y = origin?.y ?? window.innerHeight / 2;
        const radius = Math.hypot(
          Math.max(x, window.innerWidth - x),
          Math.max(y, window.innerHeight - y),
        );
        root.style.setProperty("--theme-reveal-x", `${x}px`);
        root.style.setProperty("--theme-reveal-y", `${y}px`);
        root.style.setProperty("--theme-reveal-r", `${Math.ceil(radius)}px`);
        /* Freeze the ordinary colour transitions while the snapshots
           play, so the live page underneath cannot drift out of sync
           with the reveal and flicker when it ends. */
        root.classList.add("theme-vt-active");
        themeAnimatingRef.current = true;
        const cleanup = () => {
          themeAnimatingRef.current = false;
          root.classList.remove("theme-vt-active");
          root.style.removeProperty("--theme-reveal-x");
          root.style.removeProperty("--theme-reveal-y");
          root.style.removeProperty("--theme-reveal-r");
        };
        try {
          const transition = startViewTransition.call(document, () => {
            /* flushSync so React-rendered theme bits (toggle icon,
               chart colours) are already in the new snapshot. */
            flushSync(applyNext);
          });
          transition.ready.catch(() => { /* skipped: cleanup still runs */ });
          transition.finished.then(cleanup, cleanup);
        } catch {
          cleanup();
          applyNext();
        }
        return;
      }

      /* Fallback for browsers without the View Transition API: a
         gentle site-wide colour fade (theme.css) instead of the
         circular reveal. The class goes on first and a reflow is
         forced so the longer transition is in effect before any
         colour actually changes. */
      themeAnimatingRef.current = true;
      root.classList.add("theme-color-transition");
      void root.offsetWidth;
      applyNext();
      window.clearTimeout(themeFallbackTimerRef.current);
      themeFallbackTimerRef.current = window.setTimeout(() => {
        themeAnimatingRef.current = false;
        root.classList.remove("theme-color-transition");
      }, THEME_TRANSITION_MS);
    },
    t: (key, params) => translate(lang, key, params),
    tp: (key, n, params) =>
      translate(lang, n === 1 ? `${key}One` : `${key}Other`, { n, ...params }),
  };
  return <PrefsContext.Provider value={value}>{children}</PrefsContext.Provider>;
}

/** Language picker + light/dark toggle, used in every header/sidebar.
    The "flat" variant drops the boxed chrome for the editorial auth
    pages, where controls sit on open ground with a hairline rule. */
export function PreferenceControls({ showLabels = false, variant = "boxed" }: { showLabels?: boolean; variant?: "boxed" | "flat" }) {
  const { lang, setLang, theme, toggleTheme, t } = useI18n();
  const flat = variant === "flat";
  return (
    <div className="flex items-center gap-2">
      <label className="relative inline-flex items-center">
        <Globe size={16} aria-hidden className="pointer-events-none absolute start-2.5 text-[var(--dim)]" />
        <span className="sr-only">{t("language")}</span>
        <select
          aria-label={t("language")}
          value={lang}
          onChange={(e) => setLang(e.target.value as Lang)}
          className={flat
            ? "h-11 w-[5.6rem] cursor-pointer appearance-none truncate border-b border-[var(--border)] bg-transparent ps-7 pe-1 text-sm font-extrabold text-[var(--text)] transition hover:border-[var(--accent)] sm:w-auto sm:pe-2.5"
            : "h-11 w-[5.6rem] cursor-pointer appearance-none truncate rounded-full border-[1.5px] border-[var(--border)] bg-[var(--surface)] ps-7 pe-1 text-sm font-extrabold text-[var(--text)] transition duration-200 ease-out hover:border-[var(--accent)] hover:bg-[var(--surface-alt)] sm:w-auto sm:pe-3.5"}
        >
          <option value="en">English</option>
          <option value="fr">Français</option>
          <option value="ar">العربية</option>
        </select>
      </label>
      <button
        type="button"
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          toggleTheme({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
        }}
        aria-label={theme === "dark" ? t("switchToLight") : t("switchToDark")}
        aria-pressed={theme === "dark"}
        title={theme === "dark" ? t("lightMode") : t("darkMode")}
        className={flat
          ? "inline-flex h-11 items-center justify-center gap-2 border-b border-[var(--border)] px-2 text-sm font-extrabold text-[var(--text)] transition hover:border-[var(--accent)] hover:text-[var(--accent)] active:scale-95"
          : "inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-full border-[1.5px] border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-extrabold text-[var(--text)] transition duration-200 ease-out hover:-translate-y-px hover:border-[var(--accent)] hover:bg-[var(--surface-alt)] active:translate-y-0 active:scale-95"}
      >
        {theme === "dark" ? <Sun size={17} aria-hidden /> : <Moon size={17} aria-hidden />}
        {showLabels && <span>{theme === "dark" ? t("lightMode") : t("darkMode")}</span>}
      </button>
    </div>
  );
}
