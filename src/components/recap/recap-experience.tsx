import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type { PointerEvent, ReactNode } from "react"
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
import type { MyRecap, RecapResult } from "@/server/recap"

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

type Tone = "purple" | "print" | "night" | "snow"

const toneClass: Record<Tone, string> = {
  purple: "bg-purple text-snow",
  print: "bg-print text-graphite",
  night: "bg-night text-snow",
  snow: "bg-snow text-graphite",
}

const toneFill: Record<Tone, string> = {
  purple: "var(--brand-purple)",
  print: "var(--color-print)",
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

const intlLocale = (locale: Locale) => (locale === "es" ? "es-SV" : "en-US")

function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "")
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
function Num({ value, locale }: { value: number; locale: Locale }) {
  return (
    <span data-num={value} data-locale={intlLocale(locale)}>
      {new Intl.NumberFormat(intlLocale(locale)).format(value)}
    </span>
  )
}

type Story = {
  id: string
  photo: string
  /** Photo fills the frame and the plate floats over it. */
  overlay?: boolean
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
    <div className="fixed inset-0 flex items-center justify-center overflow-hidden bg-night">
      <img
        key={backdrop}
        src={backdrop}
        alt=""
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden h-full w-full scale-110 object-cover opacity-35 blur-3xl sm:block"
      />
      <div className="@container relative h-dvh w-full overflow-hidden bg-night sm:aspect-[9/16] sm:h-[min(calc(100dvh-3rem),880px)] sm:w-auto sm:rounded-[2rem] sm:shadow-[0_40px_120px_-20px_rgb(0_0_0/0.7)]">
        {children}
      </div>
    </div>
  )
}

/**
 * Photo on top, solid plate below. The plate is as tall as its words and
 * overlaps the photo edge; the photo takes whatever is left. With
 * `overlay`, the photo fills the frame and the plate floats over its foot.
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
          overlay ? "absolute inset-0" : "relative min-h-[30%] flex-1"
        )}
      >
        <img
          data-photo
          src={photo}
          alt=""
          aria-hidden
          className="h-full w-full object-cover"
          style={{ objectPosition: FOCUS[photo] ?? "50% 50%" }}
        />
      </div>
      <div
        data-plate
        className={cn(
          "z-10 flex flex-col",
          toneClass[tone],
          overlay
            ? "absolute inset-x-[4cqw] bottom-[4cqw] rounded-[6cqw] px-[6cqw] pt-[6cqw] pb-[7cqw]"
            : "relative -mt-[6cqw] shrink-0 rounded-t-[6cqw] px-[7cqw] pt-[8cqw] pb-[11cqw]"
        )}
      >
        {children}
      </div>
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

function Giant({ children }: { children: ReactNode }) {
  return (
    <p className="-ml-[1cqw] overflow-hidden pb-[3cqw] font-display text-[31cqw] leading-[0.8] font-semibold tracking-[-0.06em] tabular-nums">
      <span data-giant className="inline-block">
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

  if (s.peopleMet > 0) {
    stories.push({
      id: "met",
      tone: "print",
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

  stories.push({
    id: "events",
    tone: "night",
    body: (
      <>
        <Lead text={copy.eventsBefore} />
        <Giant>
          <Num value={s.eventsAttended} locale={locale} />
        </Giant>
        <Lead
          text={s.eventsAttended === 1 ? copy.eventsAfterOne : copy.eventsAfter}
        />
        {s.firstEventStart ? (
          <Note
            text={fill(copy.eventsNote, {
              month: monthLabel(s.firstEventStart, locale),
            })}
          />
        ) : null}
      </>
    ),
  })

  // A small share would read as a reproach, so it becomes belonging.
  const personal = s.participationPercent >= 10
  const [partBefore, partAfter] = around(copy.participationTitle, "{pct}%")
  const [belongBefore, belongAfter] = around(copy.belongTitle, "{total}")
  stories.push({
    id: "place",
    tone: "purple",
    tease: { text: copy.placeTease, tone: "night" },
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

  if (s.firstEvent?.start) {
    stories.push({
      id: "first",
      tone: "print",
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
    const format = new Intl.NumberFormat(el.dataset.locale)
    const state = { v: 0 }
    el.textContent = format.format(0)
    tl.to(
      state,
      {
        v: value,
        duration: 1.3,
        ease: "power3.out",
        onUpdate: () => {
          el.textContent = format.format(Math.round(state.v))
        },
      },
      at
    )
    // Phones that can buzz mark the moment the number lands.
    tl.call(
      () => {
        if ("vibrate" in navigator) navigator.vibrate(12)
      },
      [],
      at + 1.25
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
  countUp(tl, root, at + 0.32)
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
      return story ? (story.tease?.tone ?? story.tone) : "print"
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
        const duration = Math.max(tl.duration(), revealAt + STORY_S)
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
                    "absolute inset-0 z-20 flex items-center px-[8cqw]",
                    toneClass[story.tease.tone]
                  )}
                >
                  <p className="font-display text-[11.5cqw] leading-[0.98] font-semibold tracking-[-0.04em] text-balance">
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

        <div className="pointer-events-none absolute inset-x-0 top-0 z-50 bg-gradient-to-b from-night/60 to-transparent px-[4cqw] pt-[4cqw] pb-[8cqw]">
          <div className="flex gap-[1.2cqw]" aria-hidden>
            {Array.from({ length: total }, (_, i) => (
              <span
                key={i}
                className="h-[0.8cqw] min-h-[3px] flex-1 overflow-hidden rounded-full bg-snow/30"
              >
                <span
                  data-bar={i}
                  className="block h-full origin-left rounded-full bg-snow"
                  style={{
                    transform: `scaleX(${i < index ? 1 : 0})`,
                  }}
                />
              </span>
            ))}
          </div>
          <div className="mt-[3cqw] flex items-center justify-between">
            <img
              src="/brand/ailabs-light.svg"
              alt="Ai Labs"
              className="h-[5cqw] w-auto"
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
                  className="pointer-events-auto grid size-11 place-items-center rounded-full text-snow transition-colors hover:bg-snow/15"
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
  const cells: Array<{ value: number; suffix?: string; label: string }> = [
    { value: s.eventsAttended, label: copy.shareEvents },
    { value: s.peopleMet, label: copy.sharePeople },
  ]
  if (s.participationPercent > 0) {
    cells.push({
      value: s.participationPercent,
      suffix: "%",
      label: copy.shareParticipation,
    })
  }
  if (s.creditsClaimed > 0) {
    cells.push({ value: s.creditsClaimed, label: copy.shareCredits })
  }

  return (
    <div className="absolute inset-0 flex flex-col bg-print text-graphite">
      <div className="relative min-h-[24%] flex-1 overflow-hidden">
        <img
          data-photo
          src={photo}
          alt=""
          aria-hidden
          className="h-full w-full object-cover"
          style={{ objectPosition: FOCUS[photo] ?? "50% 50%" }}
        />
      </div>
      <div
        data-plate
        className="relative z-10 -mt-[6cqw] flex shrink-0 flex-col rounded-t-[6cqw] bg-print px-[7cqw] pt-[8cqw] pb-[7cqw]"
      >
        <p className="font-display text-[5cqw] leading-tight font-semibold tracking-tight">
          <Words text={copy.shareTitle} />
        </p>
        {recap.name ? (
          <div className="mt-[1cqw]">
            <Title text={recap.name} size="text-[10cqw]" />
          </div>
        ) : null}
        <dl className="mt-[6cqw] grid grid-cols-2 gap-x-[5cqw] gap-y-[5cqw]">
          {cells.map((cell) => (
            <div
              key={cell.label}
              data-row
              className="border-t border-graphite/20 pt-[2cqw]"
            >
              <dt className="sr-only">{cell.label}</dt>
              <dd className="font-display text-[13cqw] leading-none font-semibold tracking-[-0.05em] tabular-nums">
                <Num value={cell.value} locale={locale} />
                {cell.suffix}
              </dd>
              <dd className="mt-[1cqw] text-[3.6cqw] leading-snug opacity-85">
                {cell.label}
              </dd>
            </div>
          ))}
        </dl>
        <div data-fade className="mt-[7cqw] flex flex-col gap-[3cqw]">
          <p className="text-[3.4cqw] opacity-85">{copy.shareHint}</p>
          <div className="flex flex-wrap items-center gap-x-[5cqw] gap-y-[2cqw]">
            <Link
              to={localizedPath(locale, "/events") as never}
              className="btn"
            >
              {copy.eventsCta}
            </Link>
            <button
              type="button"
              onClick={onReplay}
              className="text-[3.8cqw] font-semibold underline decoration-graphite/30 underline-offset-4 hover:decoration-graphite"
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
