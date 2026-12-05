import { useClerk, useUser } from "@clerk/tanstack-react-start"
import { useCallback, useEffect, useRef, useState } from "react"

import { getJourneyPreview, getMyJourney } from "@/server/recap"
import type { RecapJourney, RecapJourneyResult } from "@/server/recap"

/**
 * "Tu recorrido": the zoom story. The story itself is a 2D canvas page in
 * `public/recap-viaje`, framed here at 9:16 (full screen on phones). This
 * component owns what the frame cannot: signing the person in and fetching
 * only their figures. The frame opens on the way in; once the figures are
 * here a second frame with the story loads under it and replaces it when
 * ready, so the person never sees a blank screen.
 */

const DECK = "/recap-viaje/deck.html"

type Bridge = "preview" | "clerk"
type Gate = "look" | "none" | "new"
/** What the frame says: a sign-in step, or `ready` (with no gate once it is the story). */
type JourneyMessage = { recap?: string; value?: string; gate?: string | null }
type JourneyWindow = Window & {
  __recapBridge?: Bridge
  __recapData?: RecapJourney
}

function useJourneyStage(bridge: Bridge) {
  const gateRef = useRef<HTMLIFrameElement>(null)
  const [journey, setJourney] = useState<RecapJourney | null>(null)
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const w = window as JourneyWindow
    w.__recapBridge = bridge
    return () => {
      delete w.__recapBridge
      delete w.__recapData
    }
  }, [bridge])

  const tell = useCallback((gate: Gate, who?: string) => {
    gateRef.current?.contentWindow?.postMessage(
      { gate, who },
      window.location.origin
    )
  }, [])

  const deliver = useCallback(
    (result: RecapJourneyResult, who?: string) => {
      if (result.status === "ok") {
        ;(window as JourneyWindow).__recapData = result.journey
        setJourney(result.journey)
      } else tell(result.status === "no_events" ? "new" : "none", who)
    },
    [tell]
  )

  return { gateRef, journey, shown, setShown, tell, deliver }
}

function Stage({
  gateRef,
  gateSrc,
  journey,
  shown,
  onMessage,
}: {
  gateRef: React.RefObject<HTMLIFrameElement | null>
  gateSrc: string
  journey: RecapJourney | null
  shown: boolean
  onMessage: (data: JourneyMessage) => void
}) {
  const handler = useRef(onMessage)
  handler.current = onMessage
  useEffect(() => {
    const listen = (e: MessageEvent) => {
      if (e.origin !== window.location.origin) return
      const data = e.data as JourneyMessage | null
      if (data?.recap) handler.current(data)
    }
    window.addEventListener("message", listen)
    return () => window.removeEventListener("message", listen)
  }, [])

  const frame =
    "absolute inset-0 h-full w-full border-0 transition-opacity duration-500 motion-reduce:transition-none"
  return (
    <main className="fixed inset-0 grid place-items-center bg-night min-[600px]:bg-[#07060c]">
      <div className="relative h-dvh w-screen overflow-hidden min-[600px]:aspect-[9/16] min-[600px]:h-[min(100dvh-48px,880px)] min-[600px]:w-auto min-[600px]:rounded-[32px] min-[600px]:shadow-[0_0_0_1px_rgb(245_244_248/0.12)]">
        {journey ? (
          <iframe
            src={DECK}
            title="Tu recorrido en Ai Labs"
            allow="autoplay; web-share; clipboard-write"
            className={`${frame} ${shown ? "opacity-100" : "opacity-0"}`}
          />
        ) : null}
        {shown ? null : (
          <iframe
            ref={gateRef}
            src={gateSrc}
            title="Entrá a tu recorrido en Ai Labs"
            className={frame}
          />
        )}
      </div>
    </main>
  )
}

/**
 * Dev without Clerk keys: the way in is played out (any address, any six
 * digits) and the figures are those of the preview member. Addresses that
 * start with "nadie@" or "nuevo@" show the two dead ends.
 */
export function RecapJourneyPreview() {
  const { gateRef, journey, shown, setShown, tell, deliver } =
    useJourneyStage("preview")
  const who = useRef("")

  const lookup = useCallback(async () => {
    const name = who.current.split("@")[0]
    if (name.startsWith("nadie")) return tell("none", who.current)
    if (name.startsWith("nuevo")) return tell("new", who.current)
    deliver(await getJourneyPreview(), who.current)
  }, [deliver, tell])

  return (
    <Stage
      gateRef={gateRef}
      gateSrc={`${DECK}?entrar=1`}
      journey={journey}
      shown={shown}
      onMessage={({ recap, value, gate }) => {
        if (recap === "email") who.current = value ?? ""
        if (recap === "code" || recap === "signin") void lookup()
        if (recap === "ready" && !gate && journey) setShown(true)
      }}
    />
  )
}

/** With Clerk: its own sign-in opens over the frame; the lookup uses the verified addresses. */
export function RecapJourneySignedIn() {
  const { gateRef, journey, shown, setShown, deliver } =
    useJourneyStage("clerk")
  const clerk = useClerk()
  const { isLoaded, isSignedIn } = useUser()

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return
    let cancelled = false
    void getMyJourney().then((result) => {
      if (!cancelled) deliver(result)
    })
    return () => {
      cancelled = true
    }
  }, [isLoaded, isSignedIn, deliver])

  return (
    <Stage
      gateRef={gateRef}
      gateSrc={`${DECK}?entrar=${isSignedIn ? "look" : "1"}`}
      journey={journey}
      shown={shown}
      onMessage={({ recap, gate }) => {
        if (recap === "signin") {
          const back = window.location.pathname
          clerk.openSignIn({
            forceRedirectUrl: back,
            signUpForceRedirectUrl: back,
          })
        }
        if (recap === "ready" && !gate && journey) setShown(true)
      }}
    />
  )
}
