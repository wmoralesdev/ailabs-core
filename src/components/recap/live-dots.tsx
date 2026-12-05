import { useEffect, useRef } from "react"

/** Event name for an ink wave; detail is a point in viewport pixels. */
const PULSE = "recap:pulse"

/**
 * Sends a wave of ink across every living sheet from a point on screen:
 * the dots swell as the ring passes, then melt back. Used when a number
 * lands or a dot is printed.
 */
export function pulseFrom(element: Element | null) {
  if (!element || typeof window === "undefined") return
  const rect = element.getBoundingClientRect()
  window.dispatchEvent(
    new CustomEvent(PULSE, {
      detail: { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 },
    })
  )
}

/**
 * The living paper under a story: a halftone grid that breathes in a slow
 * wave and swells under the pointer or the finger, then melts back. Dots
 * take the text colour at low opacity so the words stay on top.
 *
 * One 2D canvas, drawn only while the tab is visible. Under reduced motion
 * it prints once and stays still.
 */
export function LiveDots({
  className = "",
  opacity = 0.18,
  pitch = 5.5,
}: {
  className?: string
  opacity?: number
  /** Dot spacing as a share of the width, in percent. */
  pitch?: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext("2d")
    if (!canvas || !ctx) return
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches

    let width = 0
    let height = 0
    let step = 0
    let frame = 0
    let color = "255,255,255"
    // Pointer in canvas pixels; `ink` grows on movement and melts back.
    const pointer = { x: -1e4, y: -1e4, ink: 0 }
    // Waves in canvas pixels, each with the time it started.
    let waves: Array<{ x: number; y: number; t: number }> = []

    const readColor = () => {
      const rgb = getComputedStyle(canvas).color.match(/\d+(\.\d+)?/g)
      if (rgb) color = rgb.slice(0, 3).join(",")
    }

    const resize = () => {
      const rect = canvas.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      width = rect.width
      height = rect.height
      step = Math.max(10, (width * pitch) / 100)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      readColor()
      if (reduced) draw(0)
    }

    const draw = (time: number) => {
      ctx.clearRect(0, 0, width, height)
      ctx.fillStyle = `rgba(${color},${opacity})`
      const t = time / 1000
      const reach = step * 4.5
      waves = waves.filter((w) => time - w.t < 1600)
      for (let y = step / 2; y < height + step; y += step) {
        for (let x = step / 2; x < width + step; x += step) {
          const wave = reduced
            ? 0.5
            : (Math.sin(t * 1.1 + x * 0.018 + y * 0.011) + 1) / 2
          let r = step * (0.07 + 0.07 * wave)
          const d = Math.hypot(x - pointer.x, y - pointer.y)
          if (d < reach) {
            const fall = 1 - d / reach
            r += step * 0.3 * fall * fall * pointer.ink
          }
          for (const w of waves) {
            const age = (time - w.t) / 1600
            const front = age * Math.max(width, height) * 1.1
            const band = Math.abs(Math.hypot(x - w.x, y - w.y) - front)
            if (band < step * 2.2) {
              r += step * 0.32 * (1 - band / (step * 2.2)) * (1 - age)
            }
          }
          if (r < 0.4) continue
          ctx.beginPath()
          ctx.arc(x, y, r, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    const loop = (time: number) => {
      pointer.ink *= 0.94
      draw(time)
      frame = requestAnimationFrame(loop)
    }

    const onMove = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect()
      pointer.x = event.clientX - rect.left
      pointer.y = event.clientY - rect.top
      pointer.ink = Math.min(1, pointer.ink + 0.35)
    }

    const onPulse = (event: Event) => {
      const { x, y } = (event as CustomEvent<{ x: number; y: number }>).detail
      const rect = canvas.getBoundingClientRect()
      waves.push({ x: x - rect.left, y: y - rect.top, t: performance.now() })
    }

    const onVisibility = () => {
      cancelAnimationFrame(frame)
      if (!document.hidden && !reduced) frame = requestAnimationFrame(loop)
    }

    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    resize()
    if (!reduced) {
      window.addEventListener("pointermove", onMove, { passive: true })
      window.addEventListener(PULSE, onPulse)
      document.addEventListener("visibilitychange", onVisibility)
      frame = requestAnimationFrame(loop)
    }
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener(PULSE, onPulse)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [opacity, pitch])

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  )
}
