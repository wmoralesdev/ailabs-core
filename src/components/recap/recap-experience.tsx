import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { CSSProperties, PointerEvent, ReactNode } from "react"
import { Show, SignInButton, useUser } from "@clerk/tanstack-react-start"
import { Link } from "@tanstack/react-router"
import { HugeiconsIcon } from "@hugeicons/react"
import { PauseIcon, PlayIcon } from "@hugeicons/core-free-icons"
import { useGSAP } from "@gsap/react"
import { gsap } from "gsap"

import type { Locale } from "@/content"
import type { RecapContent } from "@/content/types"
import { localizedPath } from "@/lib/locale-path"
import { cn } from "@/lib/utils"
import { getMyRecap, getRecapPreview } from "@/server/recap"
import type { MyRecap, RecapResult, RecapTool } from "@/server/recap"

import { AssemblingLogo } from "./assembling-logo"
import { LiveDots, pulseFrom } from "./live-dots"
import { YearDots } from "./year-dots"

if (typeof window !== "undefined") gsap.registerPlugin(useGSAP)

/**
 * The community recap as stories, with Wrapped-style motion: no hard cuts.
 * A field of halftone dots in the next story's colour grows over the frame,
 * the story changes underneath, and the dots shrink away to reveal it. Some
 * stories play in two beats (a question alone, then the answer). On entry
 * the photo, the plate and the words arrive at different speeds, words rise
 * out of a mask and numbers run up to their value.
 *
 * One GSAP timeline per story owns the clock: entrance, the second beat and
 * the progress bar. Pausing (button, hold, space) pauses that timeline.
 * Reduced motion cuts between stories and never advances on its own.
 */

const STORY_S = 6.5
const TEASE_S = 2.3
const WIPE = { cols: 9, rows: 16, radius: 0.78 }

/** Fixed photos for the frames outside the stories (sign-in, loading). */
const PHOTOS = {
  group: "/events/community/01-group-hall.webp",
  couch: "/events/community/08-green-couch.webp",
} as const

/**
 * Every real event photo a story can draw. Each recap shuffles this list once
 * and gives every story its own photo, so none repeats in one recap. Files
 * that are the same picture (carousel/2 is 14-purple-seats; carousel/9 and
 * carousel/27 are 03-selfie-stick) appear once, and the blue auditorium is
 * left out because the vertical crop shows only its ceiling.
 */
const RECAP_PHOTOS: ReadonlyArray<string> = [
  ...[1, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22]
    .concat([23, 24, 25, 26])
    .map((n) => `/carousel/${n}.webp`),
  ...[
    "01-group-hall",
    "02-canopy-laptops",
    "03-selfie-stick",
    "05-classroom-selfie",
    "06-blue-audience",
    "07-table-cursor-banner",
    "08-green-couch",
    "09-cursor-banner-group",
    "10-classroom-talk",
    "11-screen-atrevete",
    "12-stickers-outside",
    "13-hackathon-laptops",
    "14-purple-seats",
    "15-meetup-card",
    "16-bookstore-laptops",
    "17-window-laptops",
    "18-cursor-banner-hall",
  ].map((name) => `/events/community/${name}.webp`),
]

/** A random order of `RECAP_PHOTOS` (Fisher–Yates). */
function shuffledPhotos(): string[] {
  const deck = [...RECAP_PHOTOS]
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return deck
}

/** Where each photo keeps its subject when cropped to the frame. */
const FOCUS: Partial<Record<string, string>> = {
  "/events/community/01-group-hall.webp": "50% 65%",
  "/events/community/08-green-couch.webp": "50% 60%",
  "/events/community/03-selfie-stick.webp": "45% 40%",
  "/carousel/19.webp": "50% 35%",
}

type Tone = "purple" | "night" | "snow"

const toneClass: Record<Tone, string> = {
  purple: "bg-purple text-snow",
  night: "bg-night text-snow",
  snow: "bg-snow text-[color:var(--brand-graphite)]",
}

const toneFill: Record<Tone, string> = {
  purple: "var(--brand-purple)",
  night: "var(--brand-night)",
  snow: "var(--brand-white)",
}

/**
 * How claimed codes are grouped on the credits story. Codex and OpenAI API
 * credits come from the same program, so they share one row.
 */
const CREDIT_GROUPS: ReadonlyArray<{
  id: string
  pools: ReadonlyArray<string>
  /** `size` is the logo height; each file has its own proportions. */
  logos: ReadonlyArray<{ src: string; alt: string; size?: string }>
}> = [
  {
    id: "openai",
    pools: ["CODEX", "OPENAI"],
    logos: [
      { src: "/brand/codex.svg", alt: "Codex", size: "h-[6.4cqw]" },
      { src: "/brand/openai.svg", alt: "OpenAI" },
    ],
  },
  {
    id: "cursor",
    pools: ["CURSOR"],
    logos: [{ src: "/brand/cursor-light.svg", alt: "Cursor" }],
  },
  {
    id: "grok",
    pools: ["GROK"],
    logos: [{ src: "/brand/spacexai-light.svg", alt: "Grok" }],
  },
]

/** Claimed codes per group, largest first; unknown pools keep their name. */
function creditRows(pools: MyRecap["stats"]["pools"]) {
  const claimed = new Map(pools.map((p) => [p.pool, p.claimed]))
  const known = new Set(CREDIT_GROUPS.flatMap((g) => g.pools))
  const rows = CREDIT_GROUPS.map((g) => ({
    id: g.id,
    logos: g.logos,
    label: null as string | null,
    claimed: g.pools.reduce((sum, p) => sum + (claimed.get(p) ?? 0), 0),
  }))
  for (const p of pools) {
    if (!known.has(p.pool)) {
      rows.push({ id: p.pool, logos: [], label: p.pool, claimed: p.claimed })
    }
  }
  return rows.filter((r) => r.claimed > 0).sort((a, b) => b.claimed - a.claimed)
}

const TOOL_NAMES: Record<RecapTool, string> = {
  cursor: "Cursor",
  codex: "Codex",
  openai: "OpenAI",
  spacexai: "Grok",
  elevenlabs: "ElevenLabs",
  notion: "Notion",
  claude: "Claude",
}

/** The colour of the misregistered copy behind a giant number. */
const toneGhost: Record<Tone, string> = {
  purple: "var(--brand-night)",
  night: "var(--brand-purple)",
  snow: "var(--brand-purple)",
}

const intlLocale = (locale: Locale) => (locale === "es" ? "es-SV" : "en-US")

function fill(template: string, values: Record<string, string>): string {
  const out = template.replace(
    /\{(\w+)\}/g,
    (_, key: string) => values[key] ?? ""
  )
  // A month name can open the sentence ("julio de 2026 fue tu mes").
  return out.charAt(0).toUpperCase() + out.slice(1)
}

/** Splits a template around one token so the value can be set large. */
function around(template: string, token: string): [string, string] {
  const at = template.indexOf(token)
  if (at === -1) return [template, ""]
  return [template.slice(0, at), template.slice(at + token.length)]
}

function monthLabel(iso: string, locale: Locale): string {
  const date = iso.length === 7 ? new Date(`${iso}-15T12:00:00`) : new Date(iso)
  return new Intl.DateTimeFormat(intlLocale(locale), {
    month: "long",
    year: "numeric",
  }).format(date)
}

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false)
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)")
    setReduced(query.matches)
    const onChange = () => setReduced(query.matches)
    query.addEventListener("change", onChange)
    return () => query.removeEventListener("change", onChange)
  }, [])
  return reduced
}

/** Each word sits in a mask so it can rise into view. */
function Words({ text }: { text: string }) {
  const words = text.split(/\s+/).filter(Boolean)
  return (
    <>
      {words.map((word, i) => (
        <span key={i}>
          <span className="-mb-[0.12em] inline-block overflow-hidden pb-[0.12em] align-bottom">
            <span data-word className="inline-block">
              {word}
            </span>
          </span>
          {i < words.length - 1 ? " " : null}
        </span>
      ))}
    </>
  )
}

/** A number the timeline runs up from zero. Renders the final value first. */
function Num({
  value,
  locale,
  duration,
}: {
  value: number
  locale: Locale
  /** Seconds to run up; defaults to the deck's count. */
  duration?: number
}) {
  return (
    <span
      data-num={value}
      data-locale={intlLocale(locale)}
      data-duration={duration}
    >
      {new Intl.NumberFormat(intlLocale(locale)).format(value)}
    </span>
  )
}

type Story = {
  id: string
  photo: string
  /** Photo fills the frame and the plate floats over it. */
  overlay?: boolean
  /** Extra seconds for stories with more to watch. */
  hold?: number
  tone: Tone
  /** First beat: a question alone on a drenched field. */
  tease?: { text: string; tone: Tone }
  body: ReactNode
}

type Props = {
  locale: Locale
  copy: RecapContent
}

export function RecapExperience({ locale, copy }: Props) {
  const { isLoaded, isSignedIn } = useUser()
  const [result, setResult] = useState<RecapResult | null>(null)

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return
    let cancelled = false
    void getMyRecap().then((next) => {
      if (!cancelled) setResult(next)
    })
    return () => {
      cancelled = true
    }
  }, [isLoaded, isSignedIn])

  const recap = result?.status === "ok" ? result.recap : null

  return (
    <>
      <Show when="signed-out">
        <SignedOutFrame copy={copy} />
      </Show>
      <Show when="signed-in">
        {!isLoaded || result === null ? (
          <MessageFrame photo={PHOTOS.couch} title={copy.loading} pending />
        ) : recap ? (
          <RecapStories recap={recap} copy={copy} locale={locale} />
        ) : (
          <MessageFrame
            photo={PHOTOS.couch}
            title={copy.notFoundTitle}
            body={copy.notFoundBody}
          />
        )}
      </Show>
    </>
  )
}

/**
 * Dev-only preview: the stories for a canned community member, so the design
 * can be reviewed without Clerk keys. `getRecapPreview` refuses outside dev.
 */
export function RecapPreview({ locale, copy }: Props) {
  const [recap, setRecap] = useState<MyRecap | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    void getRecapPreview().then((next) => {
      if (cancelled) return
      if (next.status === "ok") setRecap(next.recap)
      else setFailed(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (recap) return <RecapStories recap={recap} copy={copy} locale={locale} />
  return failed ? (
    <MessageFrame
      photo={PHOTOS.couch}
      title={copy.notFoundTitle}
      body={copy.notFoundBody}
    />
  ) : (
    <MessageFrame photo={PHOTOS.couch} title={copy.loading} pending />
  )
}

/** The stage: night room, the current photo blurred behind a 9:16 frame. */
function Stage({
  backdrop,
  children,
}: {
  backdrop: string
  children: ReactNode
}) {
  return (
    <div className="fixed inset-0 flex items-center justify-center overflow-hidden bg-night text-snow">
      <img
        key={backdrop}
        src={backdrop}
        alt=""
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden h-full w-full scale-110 object-cover opacity-35 blur-3xl sm:block"
      />
      <div className="recap-grain @container relative h-dvh w-full overflow-hidden bg-night sm:aspect-[9/16] sm:h-[min(calc(100dvh-3rem),880px)] sm:w-auto sm:rounded-[2rem] sm:shadow-[0_40px_120px_-20px_rgb(0_0_0/0.7)]">
        {children}
      </div>
    </div>
  )
}

/**
 * Photo on top, solid plate below. The plate is as tall as its words and
 * overlaps the photo edge; the photo takes whatever is left. With
 * `overlay`, the photo fills the frame and the plate floats over its foot.
 * Every plate is living paper: a dot field breathes under the words.
 */
function Composition({
  photo,
  overlay = false,
  tone,
  children,
}: {
  photo: string
  overlay?: boolean
  tone: Tone
  children: ReactNode
}) {
  return (
    <div className="absolute inset-0 flex flex-col">
      <div
        className={cn(
          "overflow-hidden",
          overlay ? "absolute inset-0" : "relative min-h-[26%] flex-1"
        )}
      >
        <Parallax>
          <img
            data-photo
            src={photo}
            alt=""
            aria-hidden
            className="h-full w-full object-cover"
            style={{ objectPosition: FOCUS[photo] ?? "50% 50%" }}
          />
        </Parallax>
      </div>
      <div
        data-plate
        className={cn(
          "z-10 flex flex-col overflow-hidden",
          toneClass[tone],
          overlay
            ? "absolute inset-x-[4cqw] bottom-[4cqw] rounded-[6cqw] px-[6cqw] pt-[6cqw] pb-[7cqw]"
            : "relative -mt-[6cqw] shrink-0 rounded-t-[6cqw] px-[7cqw] pt-[8cqw] pb-[11cqw]"
        )}
        style={{ "--ghost": toneGhost[tone] } as CSSProperties}
      >
        <LiveDots opacity={tone === "snow" ? 0.1 : 0.16} />
        <div className="relative flex flex-col">{children}</div>
      </div>
    </div>
  )
}

/**
 * Leans the photo away from the pointer, a few pixels, so the frame reads as
 * a window onto the room. It moves a wrapper, never the photo GSAP animates;
 * `--px` and `--py` are set on the frame by `RecapStories`.
 */
function Parallax({ children }: { children: ReactNode }) {
  return (
    <div
      className="h-full w-full transition-transform duration-500 ease-out"
      style={{
        transform:
          "translate3d(calc(var(--px, 0) * -1.6cqw), calc(var(--py, 0) * -1.2cqw), 0) scale(1.06)",
      }}
    >
      {children}
    </div>
  )
}

function Lead({ text }: { text: string }) {
  return (
    <p className="font-display text-[6.4cqw] leading-[1.1] font-semibold tracking-tight">
      <Words text={text} />
    </p>
  )
}

function Title({ text, size }: { text: string; size: string }) {
  return (
    <p
      className={cn(
        "font-display leading-[0.95] font-semibold tracking-[-0.04em] text-balance",
        size
      )}
    >
      <Words text={text} />
    </p>
  )
}

/**
 * A number set huge, printed twice: a second ink sits off register behind
 * it and slides almost into place as the number lands, like a press run.
 */
function Giant({ children }: { children: ReactNode }) {
  return (
    <p className="relative -ml-[1cqw] overflow-hidden pb-[3cqw] font-display text-[31cqw] leading-[0.8] font-semibold tracking-[-0.06em] tabular-nums">
      <span
        data-ghost
        aria-hidden
        className="absolute top-0 left-0 inline-block text-[color:var(--ghost)] opacity-70"
      >
        {children}
      </span>
      <span data-giant className="relative inline-block">
        {children}
      </span>
    </p>
  )
}

function Note({ text }: { text: string }) {
  return (
    <p
      data-fade
      className="mt-[4cqw] max-w-[34ch] text-[3.9cqw] leading-snug opacity-90"
    >
      {text}
    </p>
  )
}

/** The stories without photos; `RecapStories` deals those from the deck. */
function buildStories(
  recap: MyRecap,
  copy: RecapContent,
  locale: Locale
): Array<Omit<Story, "photo">> {
  const s = recap.stats
  const number = new Intl.NumberFormat(intlLocale(locale))
  const firstName = recap.name?.trim().split(/\s+/)[0]
  const stories: Array<Omit<Story, "photo">> = []
  const one = s.eventsAttended === 1

  stories.push({
    id: "intro",
    tone: "purple",
    body: (
      <>
        <Lead
          text={
            firstName
              ? fill(copy.introHello, { name: firstName })
              : copy.introHelloAnon
          }
        />
        <div className="mt-[2cqw]">
          <Title text={copy.introTitle} size="text-[12.5cqw] leading-[0.92]" />
        </div>
        <Note text={copy.introHint} />
      </>
    ),
  })

  // The signature story: the community's year as dots, theirs lit purple.
  const mineOnTimeline = s.timeline.filter((t) => t.mine).length
  if (mineOnTimeline > 0) {
    stories.push({
      id: "year",
      tone: "night",
      hold: 1.5,
      body: (
        <>
          <Lead text={one ? copy.yearTitleOne : copy.yearTitle} />
          <div data-year className="mt-[5cqw] mb-[4cqw]">
            <YearDots timeline={s.timeline} locale={locale} />
          </div>
          <p className="font-display text-[13cqw] leading-none font-semibold tracking-[-0.05em] tabular-nums">
            <Num value={s.eventsAttended} locale={locale} duration={1.9} />
            <span className="text-[6cqw] tracking-tight opacity-60">
              {fill(around(copy.yearCount, "{n}")[1], {
                total: number.format(s.communityEvents),
              })}
            </span>
          </p>
          <Note text={copy.yearNote} />
          {s.streakMonths >= 3 ? (
            <Note
              text={fill(copy.streakNote, {
                n: number.format(s.streakMonths),
              })}
            />
          ) : null}
        </>
      ),
    })
  } else {
    stories.push({
      id: "events",
      tone: "night",
      body: (
        <>
          <Lead text={copy.eventsBefore} />
          <Giant>
            <Num value={s.eventsAttended} locale={locale} />
          </Giant>
          <Lead text={one ? copy.eventsAfterOne : copy.eventsAfter} />
        </>
      ),
    })
  }

  if (s.peopleMet > 0) {
    stories.push({
      id: "met",
      tone: "snow",
      tease: { text: copy.metTease, tone: "purple" },
      body: (
        <>
          <Lead text={copy.metBefore} />
          <Giant>
            <Num value={s.peopleMet} locale={locale} />
          </Giant>
          <Lead text={copy.metAfter} />
          <Note text={copy.metNote} />
        </>
      ),
    })
  }

  // A small share would read as a reproach, so it becomes belonging.
  const personal = s.participationPercent >= 10
  const [partBefore, partAfter] = around(copy.participationTitle, "{pct}%")
  const [belongBefore, belongAfter] = around(copy.belongTitle, "{total}")
  stories.push({
    id: "place",
    tone: "purple",
    tease: personal ? { text: copy.placeTease, tone: "night" } : undefined,
    body: personal ? (
      <>
        <Lead text={partBefore.trim()} />
        <Giant>
          <Num value={s.participationPercent} locale={locale} />%
        </Giant>
        <Lead text={partAfter.trim()} />
        <Note
          text={fill(copy.participationNote, {
            n: number.format(s.eventsAttended),
            total: number.format(s.communityEvents),
          })}
        />
      </>
    ) : (
      <>
        <Lead text={belongBefore.trim()} />
        <Giant>
          <Num value={s.communitySize} locale={locale} />
        </Giant>
        <Lead text={belongAfter.trim()} />
        <Note text={copy.belongNote} />
      </>
    ),
  })

  if (s.topTool) {
    const tool = TOOL_NAMES[s.topTool.id]
    stories.push({
      id: "tool",
      tone: "night",
      body: (
        <>
          <Lead text={copy.toolBefore} />
          <div className="mt-[3cqw] flex items-center gap-[5cqw]">
            <AssemblingLogo
              name={s.topTool.id}
              className="w-[24cqw] shrink-0 text-snow"
            />
            <Title text={tool} size="text-[15cqw]" />
          </div>
          <Note
            text={
              s.topTool.events === 1
                ? fill(copy.toolNoteOne, { tool })
                : fill(copy.toolNote, {
                    n: number.format(s.topTool.events),
                    tool,
                  })
            }
          />
        </>
      ),
    })
  }

  if (s.biggestEvent && s.biggestEvent.attendees > 1) {
    stories.push({
      id: "biggest",
      overlay: true,
      tone: "snow",
      body: (
        <>
          <Lead text={copy.biggestBefore} />
          <div className="mt-[2cqw]">
            <Title text={s.biggestEvent.name} size="text-[9.5cqw]" />
          </div>
          <Note
            text={fill(copy.biggestAfter, {
              n: number.format(s.biggestEvent.attendees - 1),
            })}
          />
        </>
      ),
    })
  }

  // With a single event the first one is the biggest one: say it once.
  if (s.firstEvent?.start && s.firstEvent.name !== s.biggestEvent?.name) {
    stories.push({
      id: "first",
      tone: "purple",
      body: (
        <>
          <Title
            text={fill(copy.firstTitle, {
              month: monthLabel(s.firstEvent.start, locale),
            })}
            size="text-[11cqw]"
          />
          <Note text={fill(copy.firstNote, { event: s.firstEvent.name })} />
          {s.busiestMonth && s.busiestMonth.events > 1 ? (
            <Note
              text={fill(copy.busiestNote, {
                month: monthLabel(s.busiestMonth.month, locale),
                n: number.format(s.busiestMonth.events),
              })}
            />
          ) : null}
        </>
      ),
    })
  }

  if (s.creditsClaimed > 0) {
    stories.push({
      id: "credits",
      tone: "night",
      body: (
        <>
          <Lead text={copy.creditsBefore} />
          <Giant>
            <Num value={s.creditsClaimed} locale={locale} />
          </Giant>
          <Lead
            text={
              s.creditsClaimed === 1 ? copy.creditsAfterOne : copy.creditsAfter
            }
          />
          <ul className="mt-[5cqw] flex flex-col gap-[2.4cqw]">
            {creditRows(s.pools).map((row) => (
              <li
                key={row.id}
                data-row
                className="flex items-center justify-between gap-[3cqw] border-t border-snow/15 pt-[2.4cqw] text-[4.2cqw]"
              >
                <span className="flex items-center gap-[2cqw]">
                  {row.logos.length > 0
                    ? row.logos.map((logo, i) => (
                        <span
                          key={logo.src}
                          className="flex items-center gap-[2cqw]"
                        >
                          {i > 0 ? (
                            <span aria-hidden className="opacity-60">
                              +
                            </span>
                          ) : null}
                          <img
                            src={logo.src}
                            alt={logo.alt}
                            className={cn(logo.size ?? "h-[4.8cqw]", "w-auto")}
                          />
                        </span>
                      ))
                    : row.label}
                </span>
                <span className="font-display font-semibold tabular-nums">
                  {number.format(row.claimed)}
                </span>
              </li>
            ))}
          </ul>
        </>
      ),
    })
  }

  return stories
}

/** Runs every [data-num] in `root` up from zero inside `tl` at `at`. */
function countUp(tl: gsap.core.Timeline, root: Element, at: number) {
  root.querySelectorAll<HTMLElement>("[data-num]").forEach((el) => {
    const value = Number(el.dataset.num)
    const duration = Number(el.dataset.duration) || 1.3
    const format = new Intl.NumberFormat(el.dataset.locale)
    const state = { v: 0 }
    el.textContent = format.format(0)
    tl.to(
      state,
      {
        v: value,
        duration,
        ease: "power3.out",
        onUpdate: () => {
          el.textContent = format.format(Math.round(state.v))
        },
      },
      at
    )
    // The number lands: phones buzz and a wave of ink runs across the paper.
    tl.call(
      () => {
        if ("vibrate" in navigator) navigator.vibrate(12)
        pulseFrom(el)
      },
      [],
      at + duration - 0.05
    )
  })
}

/** Photo, plate and words arrive at different speeds: depth, not a cut. */
function entrance(tl: gsap.core.Timeline, root: Element, at: number) {
  const photo = root.querySelector("[data-photo]")
  const plate = root.querySelector("[data-plate]")
  const words = root.querySelectorAll("[data-word]")
  const giant = root.querySelectorAll("[data-giant]")
  const fades = root.querySelectorAll("[data-fade], [data-row]")
  if (photo) {
    tl.fromTo(
      photo,
      { scale: 1.22, yPercent: 6 },
      { scale: 1.04, yPercent: 0, duration: 1.4, ease: "expo.out" },
      at
    )
    tl.to(photo, { scale: 1, duration: STORY_S - 1.4, ease: "none" }, at + 1.4)
  }
  if (plate) {
    tl.fromTo(
      plate,
      { yPercent: 70 },
      { yPercent: 0, duration: 0.9, ease: "expo.out" },
      at + 0.08
    )
  }
  tl.fromTo(
    words,
    { yPercent: 115 },
    { yPercent: 0, duration: 0.8, ease: "power4.out", stagger: 0.035 },
    at + 0.22
  )
  if (giant.length) {
    tl.fromTo(
      giant,
      { yPercent: 100, scale: 0.9, transformOrigin: "0% 100%" },
      { yPercent: 0, scale: 1, duration: 0.9, ease: "expo.out" },
      at + 0.32
    )
  }
  const ghosts = root.querySelectorAll("[data-ghost]")
  if (ghosts.length) {
    tl.fromTo(
      ghosts,
      { xPercent: 9, yPercent: -12, opacity: 0 },
      {
        xPercent: 1.6,
        yPercent: 1.8,
        opacity: 0.7,
        duration: 1.2,
        ease: "expo.out",
      },
      at + 0.4
    )
  }

  // The year: rings print in column by column, then theirs fill one by one
  // while the count runs alongside.
  const year = root.querySelector("[data-year]")
  if (year) {
    const all = year.querySelectorAll("[data-year-dot]")
    const mine = year.querySelectorAll("[data-mine]")
    tl.fromTo(
      all,
      { scale: 0, transformOrigin: "50% 50%" },
      {
        scale: 1,
        duration: 0.4,
        ease: "back.out(2.5)",
        stagger: { each: 0.012 },
      },
      at + 0.3
    )
    const fillAt = at + 0.3 + all.length * 0.012
    if (mine.length) {
      tl.fromTo(
        mine,
        { scale: 0, transformOrigin: "50% 50%" },
        {
          scale: 1,
          duration: 0.45,
          ease: "back.out(4)",
          stagger: { each: Math.min(0.09, 1.8 / mine.length) },
        },
        fillAt
      )
      // Every fifth dot printed sends a small wave from where it lands.
      mine.forEach((dot, i) => {
        if (i % 5 !== 4) return
        tl.call(
          () => pulseFrom(dot),
          [],
          fillAt + i * Math.min(0.09, 1.8 / mine.length)
        )
      })
    }
    countUp(tl, root, fillAt)
  } else {
    countUp(tl, root, at + 0.32)
  }

  // A tool's mark: scattered dots settle into it.
  const assemble = root.querySelectorAll("[data-assemble]")
  if (assemble.length) {
    tl.fromTo(
      assemble,
      {
        x: () => gsap.utils.random(-14, 14),
        y: () => gsap.utils.random(-18, 18),
        scale: 0,
        transformOrigin: "50% 50%",
      },
      {
        x: 0,
        y: 0,
        scale: 1,
        duration: 1.6,
        ease: "expo.out",
        stagger: { each: 0.006, from: "random" },
      },
      at + 0.1
    )
  }

  tl.fromTo(
    fades,
    { opacity: 0, y: 14 },
    { opacity: 1, y: 0, duration: 0.6, ease: "power3.out", stagger: 0.08 },
    at + 0.6
  )
}

function RecapStories({
  recap,
  copy,
  locale,
}: {
  recap: MyRecap
  copy: RecapContent
  locale: Locale
}) {
  // Drawn once per recap: a replay keeps the same photos.
  const [deck] = useState(shuffledPhotos)
  const stories = useMemo(
    () =>
      buildStories(recap, copy, locale).map((story, i) => ({
        ...story,
        photo: deck[i % deck.length],
      })),
    [recap, copy, locale, deck]
  )
  const sharePhoto = deck[stories.length % deck.length]
  const total = stories.length + 1
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(false)
  const [held, setHeld] = useState(false)
  const reduced = useReducedMotion()
  const frame = useRef<HTMLDivElement>(null)
  const timeline = useRef<gsap.core.Timeline | null>(null)
  const busy = useRef(false)
  const wipe = useRef<gsap.core.Tween | null>(null)
  const indexRef = useRef(index)
  indexRef.current = index
  const holdTimer = useRef<number | null>(null)
  const heldRef = useRef(false)
  const onShare = index === stories.length
  const running = !paused && !held

  const toneAt = useCallback(
    (i: number): Tone => {
      const story = stories[i] as Story | undefined
      return story ? (story.tease?.tone ?? story.tone) : "night"
    },
    [stories]
  )

  // The story's own timeline: wipe out, entrance, second beat, progress.
  useGSAP(
    () => {
      const root = frame.current
      if (!root) return
      const scene = root.querySelector("[data-scene]")
      const dots = root.querySelectorAll("[data-dot]")
      const bar = root.querySelector(`[data-bar="${index}"]`)
      if (!scene) return
      busy.current = false
      root.querySelectorAll<HTMLElement>("[data-bar]").forEach((el) => {
        gsap.set(el, { scaleX: Number(el.dataset.bar) < index ? 1 : 0 })
      })

      if (reduced) {
        gsap.set(dots, { attr: { r: 0 } })
        root
          .querySelectorAll("[data-tease]")
          .forEach((el) => gsap.set(el, { autoAlpha: 0 }))
        if (bar) gsap.set(bar, { scaleX: 1 })
        timeline.current = null
        return
      }

      const story = stories[index] as Story | undefined
      const tl = gsap.timeline({
        paused: !running,
        onComplete: () => {
          if (index < stories.length) go(1)
        },
      })
      tl.to(dots, {
        attr: { r: 0 },
        duration: 0.5,
        ease: "power2.out",
        stagger: { grid: [WIPE.rows, WIPE.cols], from: "end", amount: 0.35 },
      })

      const tease = scene.querySelector("[data-tease]")
      let revealAt = 0.05
      if (story?.tease && tease) {
        const teaseWords = tease.querySelectorAll("[data-tease-word]")
        tl.fromTo(
          teaseWords,
          { yPercent: 115 },
          { yPercent: 0, duration: 0.8, ease: "power4.out", stagger: 0.05 },
          0.15
        )
        revealAt = TEASE_S
        tl.to(
          teaseWords,
          {
            yPercent: -115,
            duration: 0.45,
            ease: "power3.in",
            stagger: 0.02,
          },
          revealAt - 0.35
        )
        tl.to(
          tease,
          { yPercent: -100, duration: 0.8, ease: "expo.inOut" },
          revealAt
        )
        revealAt += 0.25
      }
      entrance(tl, scene, revealAt)

      if (bar && index < stories.length) {
        const duration = Math.max(
          tl.duration(),
          revealAt + STORY_S + (story?.hold ?? 0)
        )
        tl.fromTo(bar, { scaleX: 0 }, { scaleX: 1, duration, ease: "none" }, 0)
      } else if (bar) {
        gsap.set(bar, { scaleX: 1 })
      }

      timeline.current = tl
    },
    { scope: frame, dependencies: [index, reduced], revertOnUpdate: true }
  )

  useEffect(() => {
    const tl = timeline.current
    if (!tl) return
    if (running) tl.play()
    else tl.pause()
  }, [running])

  // Dots grow over the frame in the next story's colour, then the story
  // changes underneath them; the next timeline shrinks them away. These
  // tweens live outside the story's context so the change cannot revert them.
  const go = useCallback(
    (delta: number) => {
      const next = indexRef.current + delta
      if (busy.current || next < 0 || next >= total) return
      if (reduced) {
        setIndex(next)
        return
      }
      const root = frame.current
      if (!root) return
      busy.current = true
      timeline.current?.pause()
      const dots = root.querySelectorAll("[data-dot]")
      const words = root.querySelectorAll(
        "[data-scene] [data-word], [data-scene] [data-giant]"
      )
      root
        .querySelector<SVGElement>("[data-wipe]")
        ?.style.setProperty("fill", toneFill[toneAt(next)])
      gsap.to(words, {
        yPercent: -60,
        opacity: 0,
        duration: 0.3,
        ease: "power2.in",
        stagger: 0.01,
      })
      wipe.current = gsap.fromTo(
        dots,
        { attr: { r: 0 } },
        {
          attr: { r: WIPE.radius },
          duration: 0.42,
          ease: "power2.in",
          stagger: {
            grid: [WIPE.rows, WIPE.cols],
            from: delta > 0 ? "end" : "start",
            amount: 0.3,
          },
          onComplete: () => setIndex(next),
        }
      )
    },
    [reduced, total, toneAt]
  )

  useEffect(() => () => void wipe.current?.kill(), [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") go(1)
      else if (event.key === "ArrowLeft") go(-1)
      else if (event.key === " " && event.target === document.body) {
        event.preventDefault()
        setPaused((p) => !p)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [go])

  // Warm the next photo so the reveal lands on a loaded image.
  useEffect(() => {
    const next = stories[index + 1] as Story | undefined
    if (next) new Image().src = next.photo
  }, [index, stories])

  const onPointerDown = () => {
    heldRef.current = false
    holdTimer.current = window.setTimeout(() => {
      heldRef.current = true
      setHeld(true)
    }, 220)
  }
  const onPointerUp = (delta: number) => (event: PointerEvent) => {
    if (holdTimer.current) window.clearTimeout(holdTimer.current)
    setHeld(false)
    if (heldRef.current) {
      event.preventDefault()
      return
    }
    go(delta)
  }

  const story = stories[index] as Story | undefined
  const backdrop = story?.photo ?? sharePhoto

  // Photos lean away from the pointer: the frame carries `--px`/`--py`.
  useEffect(() => {
    const root = frame.current
    if (!root || reduced) return
    const onMove = (event: globalThis.PointerEvent) => {
      const rect = root.getBoundingClientRect()
      const x = ((event.clientX - rect.left) / rect.width) * 2 - 1
      const y = ((event.clientY - rect.top) / rect.height) * 2 - 1
      root.style.setProperty("--px", String(Math.max(-1, Math.min(1, x))))
      root.style.setProperty("--py", String(Math.max(-1, Math.min(1, y))))
    }
    window.addEventListener("pointermove", onMove, { passive: true })
    return () => window.removeEventListener("pointermove", onMove)
  }, [reduced])

  const dots = useMemo(() => {
    const out: Array<{ x: number; y: number }> = []
    for (let row = 0; row < WIPE.rows; row++) {
      for (let col = 0; col < WIPE.cols; col++) {
        out.push({ x: col + 0.5, y: row + 0.5 })
      }
    }
    return out
  }, [])

  return (
    <Stage backdrop={backdrop}>
      <div
        ref={frame}
        className="absolute inset-0"
        aria-roledescription="stories"
        aria-label={copy.metaTitle}
      >
        <div
          key={index}
          data-scene
          className="absolute inset-0"
          aria-live="polite"
        >
          {story ? (
            <>
              <Composition
                photo={story.photo}
                overlay={story.overlay}
                tone={story.tone}
              >
                {story.body}
              </Composition>
              {story.tease && !reduced ? (
                <div
                  data-tease
                  aria-hidden
                  className={cn(
                    "absolute inset-0 z-20 flex items-center overflow-hidden px-[8cqw]",
                    toneClass[story.tease.tone]
                  )}
                >
                  <LiveDots opacity={0.2} pitch={4.5} />
                  <p className="relative font-display text-[11.5cqw] leading-[0.98] font-semibold tracking-[-0.04em] text-balance">
                    {story.tease.text
                      .split(/\s+/)
                      .filter(Boolean)
                      .map((word, i, all) => (
                        <span key={i}>
                          <span className="-mb-[0.12em] inline-block overflow-hidden pb-[0.12em] align-bottom">
                            <span data-tease-word className="inline-block">
                              {word}
                            </span>
                          </span>
                          {i < all.length - 1 ? " " : null}
                        </span>
                      ))}
                  </p>
                </div>
              ) : null}
            </>
          ) : (
            <ShareCard
              photo={sharePhoto}
              recap={recap}
              copy={copy}
              locale={locale}
              onReplay={() => go(-index)}
            />
          )}
        </div>

        <svg
          data-wipe
          aria-hidden
          viewBox={`0 0 ${WIPE.cols} ${WIPE.rows}`}
          preserveAspectRatio="xMidYMid slice"
          className="pointer-events-none absolute inset-0 z-40 h-full w-full"
          style={{ fill: toneFill[toneAt(0)] }}
        >
          {dots.map((d, i) => (
            <circle key={i} data-dot cx={d.x} cy={d.y} r={0} />
          ))}
        </svg>

        {onShare ? null : (
          <div className="absolute inset-0 z-30 flex">
            <button
              type="button"
              aria-label={copy.previous}
              className="h-full w-1/3 cursor-w-resize focus-visible:ring-4 focus-visible:ring-snow/60 focus-visible:outline-none focus-visible:ring-inset"
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp(-1)}
              onClick={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") go(-1)
              }}
            />
            <button
              type="button"
              aria-label={copy.next}
              className="h-full w-2/3 cursor-e-resize focus-visible:ring-4 focus-visible:ring-snow/60 focus-visible:outline-none focus-visible:ring-inset"
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp(1)}
              onClick={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") go(1)
              }}
            />
          </div>
        )}

        <div className="pointer-events-none absolute inset-x-0 top-0 z-50 bg-gradient-to-b from-night/60 to-transparent px-[4cqw] pt-[4cqw] pb-[8cqw] text-snow">
          <div className="flex gap-[1.2cqw]" aria-hidden>
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className="h-[0.8cqw] min-h-[3px] flex-1 overflow-hidden rounded-full bg-current/25"
              >
                <span
                  data-bar={i}
                  className="block h-full origin-left rounded-full bg-current"
                  style={{
                    transform: `scaleX(${i < index ? 1 : 0})`,
                  }}
                />
              </span>
            ))}
          </div>
          <div className="mt-[3cqw] flex items-center justify-between">
            {/* One ink, the bar's colour: the two-tone lockup would lose its
                purple "Ai" on the purple sheets. */}
            <span
              role="img"
              aria-label="Ai Labs"
              className="block aspect-[1284/324] h-[5cqw] bg-current"
              style={{
                mask: "url(/brand/ailabs-light.svg) center / contain no-repeat",
                WebkitMask:
                  "url(/brand/ailabs-light.svg) center / contain no-repeat",
              }}
            />
            <div className="flex items-center gap-[2cqw]">
              <span className="sr-only">
                {fill(copy.storyOf, {
                  current: String(index + 1),
                  total: String(total),
                })}
              </span>
              {onShare || reduced ? null : (
                <button
                  type="button"
                  onClick={() => setPaused((p) => !p)}
                  aria-label={paused ? copy.play : copy.pause}
                  aria-pressed={paused}
                  className="pointer-events-auto grid size-11 place-items-center rounded-full transition-colors hover:bg-current/15"
                >
                  <HugeiconsIcon
                    icon={paused ? PlayIcon : PauseIcon}
                    strokeWidth={2}
                    className="size-5"
                  />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </Stage>
  )
}

/**
 * The last sheet, a poster made to be posted: a real photo melting into
 * night, the name, one giant number printed off register, the rest in one
 * line, the year as a strip of dots and where it comes from.
 */
function ShareCard({
  photo,
  recap,
  copy,
  locale,
  onReplay,
}: {
  photo: string
  recap: MyRecap
  copy: RecapContent
  locale: Locale
  onReplay: () => void
}) {
  const s = recap.stats
  const number = new Intl.NumberFormat(intlLocale(locale))
  const extras = [`${number.format(s.peopleMet)} ${copy.sharePeople}`]
  // Same rule as the stories: a small share is left out, never shown.
  if (s.participationPercent >= 10) {
    extras.push(
      `${number.format(s.participationPercent)}% ${copy.shareParticipation}`
    )
  }
  if (s.creditsClaimed > 0) {
    extras.push(`${number.format(s.creditsClaimed)} ${copy.shareCredits}`)
  }

  return (
    <div
      className="absolute inset-0 flex flex-col bg-night text-snow"
      style={{ "--ghost": "var(--brand-purple)" } as CSSProperties}
    >
      <div className="relative min-h-[18%] flex-1 overflow-hidden">
        <Parallax>
          <img
            data-photo
            src={photo}
            alt=""
            aria-hidden
            className="h-full w-full object-cover"
            style={{ objectPosition: FOCUS[photo] ?? "50% 50%" }}
          />
        </Parallax>
        <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-night to-transparent" />
      </div>
      <div
        data-plate
        className="relative z-10 -mt-[10cqw] flex shrink-0 flex-col overflow-hidden px-[7cqw] pb-[6cqw]"
      >
        <LiveDots opacity={0.14} />
        <div className="relative flex flex-col">
          <p className="font-display text-[4.4cqw] leading-tight font-semibold tracking-tight text-snow/75">
            <Words text={copy.shareTitle} />
          </p>
          {recap.name ? (
            <div className="mt-[1cqw]">
              <Title text={recap.name} size="text-[9cqw]" />
            </div>
          ) : null}
          <div className="mt-[2cqw] flex items-end gap-[3cqw]">
            <Giant>
              <Num value={s.eventsAttended} locale={locale} />
            </Giant>
            <p className="pb-[5cqw] font-display text-[6cqw] leading-none font-semibold tracking-tight">
              {s.eventsAttended === 1 ? copy.shareEventsOne : copy.shareEvents}
            </p>
          </div>
          <ul className="flex flex-col gap-[1.2cqw] text-[3.6cqw] leading-snug text-snow/85">
            {extras.map((line) => (
              <li key={line} data-row className="flex gap-[2cqw]">
                <span aria-hidden className="text-purple-soft">
                  ●
                </span>
                {line}
              </li>
            ))}
          </ul>
          {s.timeline.some((t) => t.mine) ? (
            <div data-year className="mt-[5cqw] h-[14cqw] text-snow">
              <YearDots timeline={s.timeline} locale={locale} compact />
            </div>
          ) : null}
          <div className="mt-[4cqw] flex items-center justify-between border-t border-snow/15 pt-[3cqw] text-[3.2cqw] text-snow/70">
            <span
              role="img"
              aria-label="Ai Labs"
              className="block aspect-[1284/324] h-[4.2cqw] bg-current"
              style={{
                mask: "url(/brand/ailabs-light.svg) center / contain no-repeat",
                WebkitMask:
                  "url(/brand/ailabs-light.svg) center / contain no-repeat",
              }}
            />
            <span>ailabs.sv/recap</span>
          </div>
          <div
            data-fade
            className="mt-[5cqw] flex flex-wrap items-center gap-x-[5cqw] gap-y-[2cqw]"
          >
            <Link
              to={localizedPath(locale, "/events") as never}
              className="btn"
            >
              {copy.eventsCta}
            </Link>
            <button
              type="button"
              onClick={onReplay}
              className="text-[3.8cqw] font-semibold underline decoration-snow/30 underline-offset-4 hover:decoration-snow"
            >
              {copy.replayCta}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function SignedOutFrame({ copy }: { copy: RecapContent }) {
  return (
    <Stage backdrop={PHOTOS.group}>
      <Composition photo={PHOTOS.group} tone="purple">
        <Title text={copy.signedOutTitle} size="text-[12cqw] leading-[0.92]" />
        <Note text={copy.signedOutLead} />
        <div className="mt-[6cqw] flex flex-col items-start gap-[3cqw]">
          <SignInButton
            mode="modal"
            fallbackRedirectUrl="/recap"
            signUpFallbackRedirectUrl="/recap"
          >
            <button type="button" className="btn btn-ink">
              {copy.signInCta}
            </button>
          </SignInButton>
          <p className="text-[3.4cqw] opacity-85">{copy.signedOutHint}</p>
        </div>
      </Composition>
    </Stage>
  )
}

function MessageFrame({
  photo,
  title,
  body,
  pending = false,
}: {
  photo: string
  title: string
  body?: string
  pending?: boolean
}) {
  return (
    <Stage backdrop={photo}>
      <Composition photo={photo} tone="night">
        <p
          className={cn(
            "font-display text-[10cqw] leading-[0.95] font-semibold tracking-[-0.04em] text-balance",
            pending && "recap-pending"
          )}
          role={pending ? "status" : undefined}
        >
          {title}
        </p>
        {body ? <Note text={body} /> : null}
      </Composition>
    </Stage>
  )
}
