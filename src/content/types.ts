import type { EventPhoto } from "./event-photos"

export const LOCALES = ["en", "es"] as const

export type Locale = (typeof LOCALES)[number]

export type PageMeta = {
  title: string
  description: string
}

export type NavItem = {
  label: string
  href: string
}

/** The three service pages, listed under one "Services" menu. */
export type NavServicesMenu = {
  label: string
  items: ReadonlyArray<NavItem>
}

export type NavContent = {
  services: NavServicesMenu
  events: NavItem
  /** The booking CTA. */
  contact: NavItem
}

export type FooterColumn = {
  id?: string
  title: string
  links: ReadonlyArray<NavItem>
}

export type FooterSocial = NavItem & {
  icon: "linkedin" | "instagram" | "tiktok" | "x"
}

export type FooterContent = {
  brandLine: string
  socials: ReadonlyArray<FooterSocial>
  columns: ReadonlyArray<FooterColumn>
  /** Terms and Privacy links; the footer hides them while the text is a draft. */
  legalLinks: ReadonlyArray<NavItem>
  copyright: string
  locationLine: string
  /** Heading above the social links. */
  socialTitle: string
}

export type ChromeContent = {
  nav: NavContent
  footer: FooterContent
}

export type MicrocopyContent = {
  primaryNavigation: string
  loading: string
  notFoundTitle: string
  notFoundBody: string
  notFoundCtaHome: string
  notFoundCtaBooking: string
  languageSwitch: string
  skipToContent: string
  menuOpen: string
  menuClose: string
  themeCycle: string
  themeToLight: string
  themeToDark: string
  themeToSystem: string
}

export type HomeStat = {
  value: string
  label: string
}

export type HomeHeroContent = {
  label: string
  headline: string
  lead: string
  primaryCta: NavItem
  secondaryCta: NavItem
}

/** Technology marks printed as halftone dots (`src/lib/logo-dots.ts`). */
export type TrustLogoId =
  | "spacexai"
  | "codex"
  | "openai"
  | "claude"
  | "mistral"
  | "elevenlabs"
  | "notion"

export type HomeTrustLogo = {
  id: TrustLogoId
  name: string
}

/**
 * The proof strip under the hero: the ambassador programs, then the tools we
 * work with but are not ambassadors of, one sentence on what that gives us,
 * and the single number we publish.
 */
export type HomeAmbassadorsContent = {
  label: string
  logos: ReadonlyArray<HomeTrustLogo>
  partnersLabel: string
  partners: ReadonlyArray<HomeTrustLogo>
  body: string
  stat: HomeStat
}

export type HomeOfferId = "automation" | "consulting" | "training"

export type HomeOfferItem = {
  id: HomeOfferId
  title: string
  body: string
  /** Process examples. Only the automation card carries one. */
  examples?: string
  /** Text link to the service page; the path comes from the id. */
  link: string
}

export type HomeOffersContent = {
  label: string
  title: string
  intro: string
  items: readonly [HomeOfferItem, HomeOfferItem, HomeOfferItem]
}

export type HomeMethodStep = {
  title: string
  body: string
}

export type HomeMethodContent = {
  label: string
  title: string
  body: string
  steps: readonly [HomeMethodStep, HomeMethodStep, HomeMethodStep]
}

export type HomeFaqItem = {
  question: string
  /** Opens with the full subject so the answer reads correctly when quoted alone. */
  answer: string
}

export type HomeFaqContent = {
  title: string
  items: ReadonlyArray<HomeFaqItem>
}

/** Closing home tile. The whole tile links to the booking page. */
export type HomeBookingContent = {
  title: string
  body: string
  /** The one big word printed on the tile. */
  display: string
  cta: string
  /** Shown only when a WhatsApp business number exists. */
  whatsappCta: string
}

export type HomeContent = {
  hero: HomeHeroContent
  ambassadors: HomeAmbassadorsContent
  offers: HomeOffersContent
  method: HomeMethodContent
  faq: HomeFaqContent
  booking: HomeBookingContent
}

export type ServicePageCard = {
  title: string
  body: string
  /** Optional text link under the card (training formats link to events). */
  link?: NavItem
}

export type ServicePageExample = {
  heading: string
  body: string
}

/**
 * One indexable service page. Consulting, automation and training share the
 * template: opening, who it is for, what it includes, how it works, FAQ,
 * booking. The first FAQ answer is the page's definition sentence.
 */
export type ServicePageContent = {
  /** Real event photo beside the opening. Omit to print the mark instead. */
  photo?: EventPhoto
  metaTitle: string
  /** 110–160 characters. */
  metaDescription: string
  /** Service name in JSON-LD (breadcrumb included) and related links. */
  serviceName: string
  eyebrow: string
  title: string
  lead: string
  cta: string
  fitHeading: string
  fit: ReadonlyArray<string>
  notFitHeading: string
  notFit: ReadonlyArray<string>
  includesHeading: string
  includes: ReadonlyArray<ServicePageCard>
  stepsHeading: string
  steps: readonly [ServicePageCard, ServicePageCard, ServicePageCard]
  /** A real before-and-after. Omitted until one exists. */
  example?: ServicePageExample
  faqHeading: string
  faq: ReadonlyArray<HomeFaqItem>
  ctaHeading: string
  ctaBody: string
  ctaLabel: string
}

export type ServicePagesContent = {
  /** First crumb in the JSON-LD breadcrumb. Not rendered on the page. */
  homeLabel: string
  relatedLabel: string
  eventsLink: string
  consulting: ServicePageContent
  automation: ServicePageContent
  training: ServicePageContent
}

export type LegalSection = {
  /** Anchor id, identical in every locale. */
  id: string
  heading: string
  paragraphs: ReadonlyArray<string>
}

export type LegalDocument = {
  title: string
  metaDescription: string
  intro: string
  sections: ReadonlyArray<LegalSection>
}

export type LegalStatus = "draft" | "published"

export type LegalContent = {
  /** Consents record `version`; join stays closed in production while this is a draft. */
  status: LegalStatus
  version: string
  /** `YYYY-MM-DD`, formatted per locale in UTC. */
  updatedOn: string
  draftNotice: string
  /** `{version}` is replaced. */
  versionLabel: string
  /** `{date}` is replaced. */
  updatedLabel: string
  contentsLabel: string
  terms: LegalDocument
  privacy: LegalDocument
}

export type EventsIndexPhoto = {
  src: string
  alt: string
  width: number
  height: number
}

export type EventsTrack = {
  title: string
  body: string
}

export type EventsIndexContent = {
  metaTitle: string
  metaDescription: string
  /** First crumb in the events JSON-LD breadcrumb. Not rendered on the page. */
  breadcrumbHome: string
  label: string
  headline: string
  intro: string
  calendarLabel: string
  /** Who each kind of event is for: leaders first, builders second. */
  tracks: readonly [EventsTrack, EventsTrack]
  upcomingLabel: string
  pastLabel: string
  lumaLabel: string
  newTabLabel: string
  upcomingEmpty: string
  monthEmpty: string
  photosLabel: string
  photosCaption: string
  pausePhotos: string
  playPhotos: string
  photos: ReadonlyArray<EventsIndexPhoto>
  communityTitle: string
  communityBody: string
  communityCta: string
  communityHint: string
  bridgeTitle: string
  bridgeCta: string
}

/**
 * WhatsApp community page (`/community`): the home hero with its own copy, the
 * group invite as the primary action, the announcements channel beside it and
 * a QR of the page. The URLs live in `src/content/booking.ts`.
 */
export type CommunityContent = {
  metaTitle: string
  metaDescription: string
  label: string
  headline: string
  lead: string
  joinCta: string
  /** The WhatsApp announcements channel (`COMMUNITY_CHANNEL_URL`). */
  channelCta: string
  /** Under the actions: what happens when the invite opens. */
  joinHint: string
  eventsCta: string
  /** Opens a dialog with a QR code of this page. */
  qrCta: string
  /** Accessible name of the QR dialog; not shown. */
  qrTitle: string
}

export type BookingStep = {
  title: string
  body: string
}

/** Labels of the booker: calendar, times, the short form and its outcomes. */
export type BookerContent = {
  previousMonth: string
  nextMonth: string
  /** Event name on the info column. */
  eventTitle: string
  durationLabel: string
  locationLabel: string
  /** Heading of the times column before a day is picked. */
  timesTitle: string
  /** Accessible name of the 12 h / 24 h switch. */
  hourFormatLabel: string
  hour12Label: string
  hour24Label: string
  loading: string
  /** The visitor has not picked a day yet. */
  pickDay: string
  noTimes: string
  /** Label before the visitor's time zone, e.g. "Horarios en". */
  timeZoneLabel: string
  loadError: string
  retry: string
  /** Back from the form to the calendar. */
  changeTime: string
  nameLabel: string
  namePlaceholder: string
  emailLabel: string
  emailPlaceholder: string
  companyLabel: string
  companyPlaceholder: string
  topicLabel: string
  /** Display labels; the values sent are the event's own option labels. */
  topics: {
    automatizacion: string
    consultoria: string
    capacitacion: string
    indeciso: string
  }
  notesLabel: string
  notesPlaceholder: string
  submit: string
  submitting: string
  /** The slot was taken or the request was refused. */
  rejected: string
  /** Network or server failure. */
  failed: string
  confirmedTitle: string
  confirmedBody: string
  manage: string
}

/**
 * Booking page (`/agendar`). The scheduler URL and WhatsApp links live in
 * `src/content/booking.ts`.
 */
export type BookingContent = {
  metaTitle: string
  metaDescription: string
  label: string
  headline: string
  body: string
  stepsLabel: string
  steps: readonly [BookingStep, BookingStep, BookingStep]
  /** Accessible name of the booker region. */
  embedTitle: string
  booker: BookerContent
  /** Shown while `BOOKING_URL` is empty. */
  embedPending: string
  altTitle: string
  whatsappCta: string
  whatsappHint: string
}

export type BrandAsset = {
  name: string
  body: string
}

export type BrandSwatch = {
  name: string
  hex: string
  role: string
}

export type BrandFont = {
  name: string
  role: string
  sample: string
  href: string
}

export type BrandVoiceRow = {
  write: string
  avoid: string
}

/**
 * Brand guidelines page (`/brand`). The files it offers live in
 * `public/brand`; the kit is rebuilt with `pnpm brand:kit`.
 */
export type BrandContent = {
  metaTitle: string
  metaDescription: string
  label: string
  headline: string
  lead: string
  kitCta: string
  /** What the zip holds, under the hero actions. */
  kitNote: string
  logoCta: string
  logo: {
    title: string
    body: string
    lockup: BrandAsset
    mark: BrandAsset
    icon: BrandAsset
    /** Accessible name of the background switch on each tile. */
    backgroundLabel: string
    onLight: string
    onDark: string
    download: string
    copy: string
    copied: string
    /** The clipboard refused or the file did not load. */
    copyFailed: string
  }
  misuse: {
    title: string
    body: string
    items: readonly [string, string, string, string, string, string]
  }
  color: {
    title: string
    body: string
    swatches: ReadonlyArray<BrandSwatch>
    logoTitle: string
    logoBody: string
    logoInks: ReadonlyArray<BrandSwatch>
    copy: string
    copied: string
    copyFailed: string
  }
  type: {
    title: string
    body: string
    fonts: readonly [BrandFont, BrandFont]
    linkLabel: string
  }
  halftone: {
    title: string
    body: string
    rules: readonly [string, string, string]
  }
  imagery: {
    title: string
    body: string
    use: ReadonlyArray<string>
    avoid: ReadonlyArray<string>
    useLabel: string
    avoidLabel: string
  }
  voice: {
    title: string
    body: string
    writeLabel: string
    avoidLabel: string
    rows: ReadonlyArray<BrandVoiceRow>
  }
  usage: {
    title: string
    items: ReadonlyArray<string>
  }
}

/**
 * Community recap (`/recap`): signed-in stories built from the offline Luma
 * + credits snapshot. The numbers come from `src/server/recap.ts`; braces
 * mark the values each line receives.
 */
export type RecapContent = {
  metaTitle: string
  metaDescription: string
  signedOutTitle: string
  signedOutLead: string
  signInCta: string
  signedOutHint: string
  notFoundTitle: string
  notFoundBody: string
  loading: string
  /** {name}; falls back to `introHelloAnon` without a name. */
  introHello: string
  introHelloAnon: string
  introTitle: string
  introHint: string
  /** First beat, a question shown alone before the number. */
  metTease: string
  metBefore: string
  metAfter: string
  metNote: string
  eventsBefore: string
  /** Singular and plural after the number. */
  eventsAfterOne: string
  eventsAfter: string
  /** {month} of the first event. */
  eventsNote: string
  placeTease: string
  /** Share of community events this person attended. {pct} */
  participationTitle: string
  /** {n} {total} */
  participationNote: string
  /** Shown instead of `participationTitle` when the share is small. {total} */
  belongTitle: string
  belongNote: string
  biggestBefore: string
  /** {n} */
  biggestAfter: string
  /** {month} */
  firstTitle: string
  /** {event} */
  firstNote: string
  /** {month} {n} */
  busiestNote: string
  /** The year as dots: every community event, this member's in purple. */
  yearTitle: string
  yearTitleOne: string
  yearNote: string
  /** {n} {total} */
  yearCount: string
  /** {n} */
  streakNote: string
  toolBefore: string
  /** {n} {tool} */
  toolNote: string
  /** {tool} */
  toolNoteOne: string
  creditsBefore: string
  creditsAfterOne: string
  creditsAfter: string
  creditsNote: string
  shareTitle: string
  shareEvents: string
  shareEventsOne: string
  sharePeople: string
  /** Label under the share of community events this person attended. */
  shareParticipation: string
  shareCredits: string
  eventsCta: string
  replayCta: string
  /** Story controls. {current} {total} */
  storyOf: string
  next: string
  previous: string
  pause: string
  play: string
}

export type SiteContent = {
  locale: Locale
  meta: PageMeta
  chrome: ChromeContent
  microcopy: MicrocopyContent
  home: HomeContent
  servicePages: ServicePagesContent
  booking: BookingContent
  legal: LegalContent
  events: EventsIndexContent
  community: CommunityContent
  brand: BrandContent
  recap: RecapContent
}
