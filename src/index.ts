// Frustration signals from raw DOM events: rage clicks, dead clicks, error
// clicks, thrashed cursors, exit intent, rage scrolling, U-turns and
// abandoned forms. No network, no recording, no framework. `watch()` hands
// each signal to your callback and you decide where it goes.

export interface FrustrationSignal {
  /** Which detector fired, e.g. "rage-click". */
  type: string
  /** The element it happened on, or null for page-level signals (U-turn). */
  element: Element | null
  /** A short CSS path for `element`, safe to send to analytics. Never includes text content. */
  selector: string | null
  /** Viewport coordinates, when the event had them. */
  x: number | null
  y: number | null
  /** `Date.now()` when the signal fired. */
  time: number
  /** `location.href` when the signal fired. */
  url: string
}

export interface DetectorContext {
  now(): number
  /** True for elements inside your `ignore` selector (your own widgets, say). */
  isIgnored(el: Element): boolean
  /** Fire the signal. */
  emit(): void
}

export interface Detector {
  /** Becomes `signal.type`. Detectors with the same type replace each other. */
  type: string
  /** DOM event names to listen to (window-level for navigation events). */
  events: string[]
  handleEvent(event: Event, ctx: DetectorContext): void
  /** Clear pending timers and observers. Called by the watcher's `stop()`. */
  stop?(): void
}

export interface WatchOptions {
  /** Defaults to rage click, dead click and error click. */
  detectors?: Detector[]
  onSignal: (signal: FrustrationSignal) => void
  /** Elements matching this (or inside one) are never reported. Default `[data-signals-ignore]`. */
  ignore?: string
}

const NAVIGATION_EVENT = 'frustration-signals:navigation'
const WINDOW_EVENTS = new Set(['popstate', 'hashchange', NAVIGATION_EVENT])
const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined'

function escapeIdent(value: string): string {
  if (typeof CSS !== 'undefined' && CSS.escape) return CSS.escape(value)
  return value.replace(/[^a-zA-Z0-9_-]/g, (c) => `\\${c}`)
}

/**
 * A short, readable CSS path for an element: stops at the nearest `id` or
 * `data-testid`, at most four levels deep. Classes that look generated
 * (anything with a digit, like `css-1x2y3z`) are left out so the same
 * element gives the same path across builds.
 */
export function describe(el: Element | null): string | null {
  if (!el) return null
  const parts: string[] = []
  for (let node: Element | null = el; node && parts.length < 4 && node !== document.documentElement; node = node.parentElement) {
    const id = node.getAttribute('id')
    if (id) {
      parts.unshift(`#${escapeIdent(id)}`)
      break
    }
    const testId = node.getAttribute('data-testid')
    if (testId) {
      parts.unshift(`[data-testid="${testId.replace(/["\\]/g, '\\$&')}"]`)
      break
    }
    const classes = [...node.classList].filter((c) => !/\d/.test(c)).slice(0, 2)
    parts.unshift(node.tagName.toLowerCase() + classes.map((c) => `.${escapeIdent(c)}`).join(''))
  }
  return parts.join(' > ')
}

/** Start watching. Returns a function that stops everything. Safe to call during server rendering (does nothing). */
export function watch({ detectors = [rageClick(), deadClick(), errorClick()], onSignal, ignore = '[data-signals-ignore]' }: WatchOptions): () => void {
  if (!isBrowser) return () => {}
  const registered = new Map<string, Detector>()
  detectors.forEach((d) => registered.set(d.type, d))
  const listeners: Array<[EventTarget, string, EventListener]> = []
  const options = { capture: true, passive: true }

  const isIgnored = (el: Element) => Boolean(el.closest && el.closest(ignore))

  function run(eventName: string, e: Event, el: Element | null) {
    const pointer = e as MouseEvent
    let x: number | null = typeof pointer.clientX === 'number' ? pointer.clientX : null
    let y: number | null = typeof pointer.clientY === 'number' ? pointer.clientY : null
    if (x === null && el) {
      const r = el.getBoundingClientRect()
      x = r.left + r.width / 2
      y = r.top + r.height / 2
    }
    for (const detector of registered.values()) {
      if (!detector.events.includes(eventName)) continue
      try {
        detector.handleEvent(e, {
          now: () => Date.now(),
          isIgnored,
          emit: () => {
            try {
              onSignal({ type: detector.type, element: el, selector: describe(el), x, y, time: Date.now(), url: location.href })
            } catch (err) {
              console.error('[frustration-signals] onSignal threw', err)
            }
          },
        })
      } catch (err) {
        // One broken detector must never take the others, or the page, down.
        console.error(`[frustration-signals] detector "${detector.type}" threw`, err)
      }
    }
  }

  const eventNames = new Set([...registered.values()].flatMap((d) => d.events))
  for (const name of eventNames) {
    const target: EventTarget = WINDOW_EVENTS.has(name) ? window : document
    const handler: EventListener = (e) => {
      if (WINDOW_EVENTS.has(name)) return run(name, e, null)
      const el = e.target
      if (!(el instanceof Element) || isIgnored(el)) return
      run(name, e, el)
    }
    // Capture phase, so an app's stopPropagation() can't hide events; passive,
    // since nothing here ever calls preventDefault().
    target.addEventListener(name, handler, options)
    listeners.push([target, name, handler])
  }

  return () => {
    listeners.forEach(([target, name, handler]) => target.removeEventListener(name, handler, options))
    listeners.length = 0
    registered.forEach((d) => d.stop?.())
    registered.clear()
  }
}

// Tracks timers so stop() can clear them.
function timers() {
  const pending = new Set<ReturnType<typeof setTimeout>>()
  return {
    set(fn: () => void, ms: number) {
      const id = setTimeout(() => {
        pending.delete(id)
        fn()
      }, ms)
      pending.add(id)
      return id
    },
    clear(id: ReturnType<typeof setTimeout> | undefined) {
      if (id === undefined) return
      clearTimeout(id)
      pending.delete(id)
    },
    clearAll() {
      pending.forEach(clearTimeout)
      pending.clear()
    },
  }
}

/** Several fast clicks on the same spot. Keyboard activation (Enter/Space) doesn't count. */
export function rageClick({ count = 3, windowMs = 900, radius = 24, cooldownMs = 4000 } = {}): Detector {
  let recent: Array<{ t: number; x: number; y: number }> = []
  let lastFireAt = -Infinity
  return {
    type: 'rage-click',
    events: ['click'],
    handleEvent(e, { emit, now }) {
      const click = e as MouseEvent
      if (click.detail === 0) return
      const t = now()
      recent = recent.filter((c) => t - c.t < windowMs)
      recent.push({ t, x: click.clientX, y: click.clientY })
      if (recent.length < count || t - lastFireAt <= cooldownMs) return
      const cluster = recent.slice(-count)
      const origin = cluster[0]
      if (cluster.every((c) => Math.hypot(c.x - origin.x, c.y - origin.y) < radius)) {
        lastFireAt = t
        recent = []
        emit()
      }
    },
  }
}

const INTERACTIVE =
  'a,button,input,select,textarea,label,summary,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="switch"],[contenteditable="true"],[onclick],[tabindex]:not([tabindex="-1"])'

/**
 * A click on something that isn't clickable, after which nothing happens:
 * no DOM change, no navigation, no focus change. Elements with a pointer
 * cursor (or inside one) count as clickable, as do clicks that select text.
 */
export function deadClick({ checkDelayMs = 350, cooldownMs = 4000, interactiveSelector = INTERACTIVE } = {}): Detector {
  let lastFireAt = -Infinity
  let inFlight = false
  let observer: MutationObserver | null = null
  const t = timers()

  function looksClickable(el: Element) {
    for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
      if (getComputedStyle(node).cursor === 'pointer') return true
    }
    return false
  }

  return {
    type: 'dead-click',
    events: ['click'],
    handleEvent(e, { emit, now, isIgnored }) {
      const el = e.target as Element
      if (inFlight || el.closest(interactiveSelector) || looksClickable(el)) return
      const selection = window.getSelection?.()
      if (selection && !selection.isCollapsed && selection.toString().trim()) return

      inFlight = true
      const startPath = location.pathname
      const startFocus = document.activeElement
      let changed = false
      const note = (records: MutationRecord[]) => {
        if (records.some((r) => {
          const node = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement
          return node && !isIgnored(node)
        })) changed = true
      }
      observer = new MutationObserver(note)
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true })

      t.set(() => {
        // Changes not yet delivered to the callback still count.
        if (observer) note(observer.takeRecords())
        observer?.disconnect()
        observer = null
        inFlight = false
        const quiet = !changed && location.pathname === startPath && document.activeElement === startFocus
        if (quiet && now() - lastFireAt > cooldownMs) {
          lastFireAt = now()
          emit()
        }
      }, checkDelayMs)
    },
    stop() {
      t.clearAll()
      observer?.disconnect()
      inFlight = false
    },
  }
}

/** A click followed shortly by a new error on the page (anything matching `errorSelector` that wasn't there before). */
export function errorClick({
  errorSelector = '[aria-invalid="true"], [role="alert"], .error, .invalid',
  checkDelayMs = 400,
  cooldownMs = 5000,
} = {}): Detector {
  let lastFireAt = -Infinity
  const t = timers()
  return {
    type: 'error-click',
    events: ['click'],
    handleEvent(_e, { emit, now, isIgnored }) {
      const count = () => [...document.querySelectorAll(errorSelector)].filter((el) => !isIgnored(el)).length
      const before = count()
      t.set(() => {
        if (now() - lastFireAt > cooldownMs && count() > before) {
          lastFireAt = now()
          emit()
        }
      }, checkDelayMs)
    },
    stop: () => t.clearAll(),
  }
}

/** The mouse scribbling or circling: lots of travel, little net movement. */
export function thrashedCursor({ windowMs = 800, minPathLength = 400, ratioThreshold = 4, sampleEveryMs = 40, cooldownMs = 6000 } = {}): Detector {
  let points: Array<{ t: number; x: number; y: number }> = []
  let lastSampleAt = -Infinity
  let lastFireAt = -Infinity
  return {
    type: 'thrashed-cursor',
    events: ['mousemove'],
    handleEvent(e, { emit, now }) {
      const move = e as MouseEvent
      const t = now()
      if (t - lastSampleAt < sampleEveryMs) return
      lastSampleAt = t
      points = points.filter((p) => t - p.t < windowMs)
      points.push({ t, x: move.clientX, y: move.clientY })
      if (points.length < 6 || t - lastFireAt <= cooldownMs) return
      let path = 0
      for (let i = 1; i < points.length; i++) path += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)
      const first = points[0]
      const last = points[points.length - 1]
      const net = Math.hypot(last.x - first.x, last.y - first.y)
      if (path > minPathLength && path > net * ratioThreshold) {
        lastFireAt = t
        points = []
        emit()
      }
    },
  }
}

/** The cursor leaves the window through the top edge, toward the tabs or address bar. Desktop only. */
export function exitIntent({ edgeThreshold = 20, cooldownMs = 30000 } = {}): Detector {
  let lastFireAt = -Infinity
  let lastY: number | null = null
  return {
    type: 'exit-intent',
    events: ['mousemove', 'mouseout'],
    handleEvent(e, { emit, now }) {
      const m = e as MouseEvent
      if (m.type === 'mousemove') {
        lastY = m.clientY
        return
      }
      const t = now()
      if (t - lastFireAt <= cooldownMs) return
      if (!m.relatedTarget && m.clientY <= edgeThreshold && (lastY === null || m.clientY <= lastY)) {
        lastFireAt = t
        emit()
      }
    },
  }
}

/** Scrolling that keeps reversing direction, as if searching for something. */
export function rageScroll({ reversals = 4, windowMs = 2500, cooldownMs = 6000 } = {}): Detector {
  let history: Array<{ t: number; dir: number; reversal: boolean }> = []
  let lastFireAt = -Infinity
  return {
    type: 'rage-scroll',
    events: ['wheel'],
    handleEvent(e, { emit, now }) {
      const dy = (e as WheelEvent).deltaY
      const dir = Math.sign(dy)
      if (!dir) return
      const t = now()
      history = history.filter((h) => t - h.t < windowMs)
      const prev = history[history.length - 1]
      history.push({ t, dir, reversal: Boolean(prev && prev.dir !== dir) })
      if (history.filter((h) => h.reversal).length >= reversals && t - lastFireAt > cooldownMs) {
        lastFireAt = t
        history = []
        emit()
      }
    },
  }
}

// pushState/replaceState fire no event, so the first uTurn() wraps them once
// to dispatch one. The originals still run first, unchanged.
let historyPatched = false
function patchHistory() {
  if (historyPatched || !isBrowser) return
  historyPatched = true
  for (const method of ['pushState', 'replaceState'] as const) {
    const original = history[method]
    history[method] = function (this: History, ...args: Parameters<History['pushState']>) {
      const result = original.apply(this, args)
      window.dispatchEvent(new Event(NAVIGATION_EVENT))
      return result
    }
  }
}

/**
 * Leaving a page and coming straight back: A → B → A, with less than
 * `withinMs` spent on B. However long they were on A first doesn't matter.
 * Covers back/forward, hash routers, and SPA routers using pushState.
 */
export function uTurn({ withinMs = 6000, cooldownMs = 15000 } = {}): Detector {
  patchHistory()
  const here = () => location.pathname + location.hash
  // Read at creation: by the time a navigation event fires, location has already changed.
  let previous: string | null = null
  let current = isBrowser ? here() : ''
  let arrivedAt = Date.now()
  let lastFireAt = -Infinity
  return {
    type: 'u-turn',
    events: ['popstate', 'hashchange', NAVIGATION_EVENT],
    handleEvent(_e, { emit, now }) {
      const path = here()
      if (path === current) return
      const t = now()
      if (path === previous && t - arrivedAt < withinMs && t - lastFireAt > cooldownMs) {
        lastFireAt = t
        emit()
      }
      previous = current
      current = path
      arrivedAt = t
    },
  }
}

/**
 * Someone types into a form, leaves it, and doesn't come back or submit
 * within `abandonMs`. Forms removed from the page (submitted by script) don't
 * count. Set `requireInput: false` to count a bare focus too.
 */
export function formAbandon({ fieldSelector = 'input,textarea,select', abandonMs = 5000, cooldownMs = 8000, requireInput = true } = {}): Detector {
  let lastFireAt = -Infinity
  const pending = new WeakMap<Element, ReturnType<typeof setTimeout>>()
  const submitted = new WeakSet<Element>()
  const dirty = new WeakSet<Element>()
  const t = timers()
  return {
    type: 'form-abandon',
    events: ['focusin', 'focusout', 'input', 'submit'],
    handleEvent(e, { emit, now }) {
      const target = e.target as Element
      const form = target.closest?.('form')
      if (!form) return
      if (e.type === 'submit') {
        submitted.add(form)
        dirty.delete(form)
        t.clear(pending.get(form))
        return
      }
      if (!target.matches?.(fieldSelector)) return
      if (e.type === 'input') {
        dirty.add(form)
        return
      }
      if (e.type === 'focusin') {
        submitted.delete(form)
        t.clear(pending.get(form))
        return
      }
      if (requireInput && !dirty.has(form)) return
      pending.set(
        form,
        t.set(() => {
          if (!form.isConnected || submitted.has(form) || form.contains(document.activeElement)) return
          if (now() - lastFireAt <= cooldownMs) return
          lastFireAt = now()
          dirty.delete(form)
          emit()
        }, abandonMs),
      )
    },
    stop: () => t.clearAll(),
  }
}

/** Every built-in detector, with default settings. */
export function allDetectors(): Detector[] {
  return [rageClick(), deadClick(), errorClick(), thrashedCursor(), exitIntent(), rageScroll(), uTurn(), formAbandon()]
}
