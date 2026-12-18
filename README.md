# frustration-signals

**Know the moment someone gets stuck on your site, without recording them.**

![Clicking around the example page: each frustration signal appears in a panel as onSignal receives it](https://raw.githubusercontent.com/khabouss/frustration-signals/main/docs/demo.gif)

*The [example page](example/index.html), driven by real mouse and keyboard
input. The right panel lists what `onSignal` received. The cursor dot and
captions were added for the recording.*

Session-replay tools find rage clicks by recording everything people do and
analyzing it later. This package does the detection live, in the browser, and
tells *your* code right away. It doesn't record or upload anything:

```js
import { watch } from 'frustration-signals'

watch({
  onSignal(signal) {
    // { type: 'rage-click', selector: '#promo > span.title', element, x, y, time, url }
    analytics.track('frustration', { type: signal.type, selector: signal.selector })
  },
})
```

```bash
npm install frustration-signals
```

- **Eight signals**, the same ones FullStory and Hotjar report: rage
  click, dead click, error click, thrashed cursor, exit intent, rage scroll,
  U-turn, abandoned form.
- **Acts in the moment.** You get the element and the coordinates while
  the person is still there, so you can open help, show a hint, log a ticket, or
  just count it.
- **Tiny, zero dependencies.** 1.9 KB minified + gzipped with the default set,
  3.0 KB with all eight. ESM, TypeScript types included.
- **Works anywhere.** Plain DOM, so React, Vue, Svelte, plain HTML. Safe to
  call during server rendering, where it does nothing.
- **Private by construction.** No network requests, no storage, no text
  content. `selector` is a short CSS path built from ids, `data-testid`s, tag
  names and classes, so it's safe to send to analytics as-is.

## Is this for you? An honest list

**Good fit:** you want to count frustration in the analytics you already
have, react to it live (a help prompt, a support chat, a "did this not work?"),
or find the broken parts of a page without adding a session recorder.

**Not a fit, or not yet:**

- **The signals are heuristics.** A rage click on a quantity "+" button is
  someone in a hurry. The defaults are tuned to skip common false alarms:
  keyboard repeats, clicks that select text, elements with a pointer cursor,
  forms that were only tabbed through. Expect some noise anyway, and look at
  rates and trends rather than single events.
- **It doesn't send anything anywhere.** That's the point, but it means
  dashboards, sampling and storage are up to you.
- **No replay.** You learn *where* and *what*, not the whole visit leading up
  to it.
- **Desktop-first.** Exit intent and thrashed cursor need a mouse. Rage and
  dead clicks should work with taps (taps fire `click` events), but I haven't
  tested on touch devices yet.
- **`uTurn()` wraps `history.pushState` and `replaceState`** (they fire no
  event of their own) so it can see SPA navigations. The originals still run
  unchanged. Leave it out if you'd rather not.
- **Version 0.x:** options may change between minor versions.

## Signals

| Detector | Fires when | Default |
| --- | --- | --- |
| `rageClick()` | 3 clicks within 900 ms, within 24 px of each other | ✓ |
| `deadClick()` | a click on something that isn't clickable, after which nothing changes for 350 ms (no DOM change, navigation, or focus change) | ✓ |
| `errorClick()` | a click followed within 400 ms by a new error on the page (`[role="alert"]`, `[aria-invalid="true"]`, `.error`, `.invalid`) | ✓ |
| `thrashedCursor()` | the mouse covers 400+ px in 800 ms but ends up close to where it started | |
| `exitIntent()` | the cursor leaves through the top of the window | |
| `rageScroll()` | scrolling reverses direction 4 times within 2.5 s | |
| `uTurn()` | A → B → A, with under 6 s spent on B | |
| `formAbandon()` | someone types into a form, leaves it, and doesn't return or submit within 5 s | |

Each detector fires at most once per cooldown (4 to 30 s, depending on the
detector). Every number above is an option:

```js
import { watch, rageClick, deadClick, errorClick, formAbandon, uTurn, allDetectors } from 'frustration-signals'

const stop = watch({
  detectors: [rageClick({ count: 4 }), errorClick({ errorSelector: '.toast-error' }), formAbandon({ abandonMs: 10000 }), uTurn()],
  onSignal: (s) => console.log(s.type, s.selector),
  ignore: '#chat-widget, [data-signals-ignore]', // never report these
})

// later
stop()
```

Use `allDetectors()` for all eight. `stop()` removes every listener and
cancels pending checks.

## Write your own

A detector is a plain object:

```js
const longHover = () => {
  let timer
  return {
    type: 'long-hover',
    events: ['mouseover', 'mouseout'],
    handleEvent(e, { emit }) {
      clearTimeout(timer)
      if (e.type === 'mouseover') timer = setTimeout(emit, 3000)
    },
    stop: () => clearTimeout(timer),
  }
}

watch({ detectors: [rageClick(), longHover()], onSignal })
```

`handleEvent` receives every listed DOM event (captured, so an app's
`stopPropagation()` can't hide one) plus `{ emit, now, isIgnored }`. A
detector that throws is logged and skipped, and so is an `onSignal` that
throws. Neither can break the page.

## Try it

```bash
git clone https://github.com/khabouss/frustration-signals && cd frustration-signals
npm install && npm run build && python3 -m http.server 5178
```

Then open <http://localhost:5178/example/> and try to get frustrated.

## Related

The detectors come from [uxaura](https://www.npmjs.com/package/uxaura), which
uses them to ask people what's wrong and let them fix it for themselves.

## License

MIT
