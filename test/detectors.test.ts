import { describe, it, expect, vi, afterEach } from 'vitest'
import { watch, rageClick, deadClick, errorClick, formAbandon, rageScroll, uTurn, thrashedCursor, exitIntent, allDetectors, type Detector } from '../src/index'

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

function run(detector: Detector) {
  const onSignal = vi.fn()
  const stop = watch({ detectors: [detector], onSignal })
  return { onSignal, stop }
}

function click(el: Element, init: MouseEventInit = {}) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: 10, clientY: 10, ...init }))
}

describe('rageClick', () => {
  it('ignores keyboard activation', () => {
    document.body.innerHTML = '<button id="b">+</button>'
    const { onSignal, stop } = run(rageClick())
    for (let i = 0; i < 5; i++) click(document.getElementById('b')!, { detail: 0 })
    stop()
    expect(onSignal).not.toHaveBeenCalled()
  })

  it('ignores fast clicks spread across the page', () => {
    document.body.innerHTML = '<p id="p">x</p>'
    const { onSignal, stop } = run(rageClick())
    for (let i = 0; i < 3; i++) click(document.getElementById('p')!, { clientX: i * 100 })
    stop()
    expect(onSignal).not.toHaveBeenCalled()
  })
})

describe('deadClick', () => {
  it('fires on a click that does nothing', () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<p id="p">text</p>'
    const { onSignal, stop } = run(deadClick())
    click(document.getElementById('p')!)
    vi.advanceTimersByTime(400)
    stop()
    expect(onSignal).toHaveBeenCalledTimes(1)
  })

  it('does not fire when the page reacts', () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<p id="p">text</p>'
    const { onSignal, stop } = run(deadClick())
    click(document.getElementById('p')!)
    document.body.insertAdjacentHTML('beforeend', '<div>opened</div>')
    vi.advanceTimersByTime(400)
    stop()
    expect(onSignal).not.toHaveBeenCalled()
  })

  it('treats a cursor:pointer element as clickable', () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<div style="cursor: pointer"><span id="s">card</span></div>'
    const { onSignal, stop } = run(deadClick())
    click(document.getElementById('s')!)
    vi.advanceTimersByTime(400)
    stop()
    expect(onSignal).not.toHaveBeenCalled()
  })
})

describe('errorClick', () => {
  it('fires only for an error that appeared after the click', () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<div class="error">old</div><button id="b">go</button>'
    const { onSignal, stop } = run(errorClick())
    click(document.getElementById('b')!)
    vi.advanceTimersByTime(500)
    expect(onSignal).not.toHaveBeenCalled()
    click(document.getElementById('b')!)
    document.body.insertAdjacentHTML('beforeend', '<p role="alert">Card declined</p>')
    vi.advanceTimersByTime(500)
    stop()
    expect(onSignal).toHaveBeenCalledTimes(1)
  })
})

describe('formAbandon', () => {
  function fill() {
    document.body.innerHTML = '<form id="f"><input id="i"></form><button id="o">x</button>'
    const input = document.getElementById('i') as HTMLInputElement
    input.focus()
    input.value = 'a'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    ;(document.getElementById('o') as HTMLButtonElement).focus()
  }

  it('fires when a started form is left', () => {
    vi.useFakeTimers()
    const { onSignal, stop } = run(formAbandon({ abandonMs: 100 }))
    fill()
    vi.advanceTimersByTime(200)
    stop()
    expect(onSignal).toHaveBeenCalledTimes(1)
    expect(onSignal.mock.calls[0][0].selector).toBe('#i')
  })

  it('does not fire when the form was removed (submitted by script)', () => {
    vi.useFakeTimers()
    const { onSignal, stop } = run(formAbandon({ abandonMs: 100 }))
    fill()
    document.getElementById('f')!.remove()
    vi.advanceTimersByTime(200)
    stop()
    expect(onSignal).not.toHaveBeenCalled()
  })

  it('does not fire for a field that was only tabbed through', () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<form><input id="i"></form><button id="o">x</button>'
    const { onSignal, stop } = run(formAbandon({ abandonMs: 100 }))
    ;(document.getElementById('i') as HTMLInputElement).focus()
    ;(document.getElementById('o') as HTMLButtonElement).focus()
    vi.advanceTimersByTime(200)
    stop()
    expect(onSignal).not.toHaveBeenCalled()
  })
})

describe('rageScroll', () => {
  it('fires after repeated direction reversals', () => {
    const { onSignal, stop } = run(rageScroll())
    for (const dy of [100, -100, 100, -100, 100]) document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: dy }))
    stop()
    expect(onSignal).toHaveBeenCalledTimes(1)
  })

  it('ignores steady scrolling', () => {
    const { onSignal, stop } = run(rageScroll())
    for (let i = 0; i < 20; i++) document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 }))
    stop()
    expect(onSignal).not.toHaveBeenCalled()
  })
})

describe('uTurn', () => {
  it('fires however long they were on the first page, but not after a long stay on the second', () => {
    let t = 0
    vi.spyOn(Date, 'now').mockImplementation(() => t)
    history.replaceState(null, '', '/a')
    const { onSignal, stop } = run(uTurn({ cooldownMs: 0 }))
    t = 60_000
    history.pushState(null, '', '/b')
    t = 62_000
    history.pushState(null, '', '/a')
    expect(onSignal).toHaveBeenCalledTimes(1)
    t = 63_000
    history.pushState(null, '', '/c')
    t = 90_000
    history.pushState(null, '', '/a')
    stop()
    expect(onSignal).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
  })

  it('fires on A → B → A through pushState, with no element', () => {
    history.replaceState(null, '', '/a')
    const { onSignal, stop } = run(uTurn())
    history.pushState(null, '', '/b')
    history.pushState(null, '', '/a')
    stop()
    expect(onSignal).toHaveBeenCalledTimes(1)
    expect(onSignal.mock.calls[0][0]).toMatchObject({ type: 'u-turn', element: null, selector: null })
  })
})

describe('thrashedCursor', () => {
  it('fires on a scribble but not on a straight move', () => {
    let t = 0
    vi.spyOn(Date, 'now').mockImplementation(() => t)
    const { onSignal, stop } = run(thrashedCursor())
    for (let i = 0; i < 12; i++) {
      t += 50
      document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: i % 2 ? 200 : 100, clientY: 100 }))
    }
    expect(onSignal).toHaveBeenCalledTimes(1)
    t += 10000
    for (let i = 0; i < 12; i++) {
      t += 50
      document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: i * 60, clientY: 100 }))
    }
    stop()
    expect(onSignal).toHaveBeenCalledTimes(1)
    vi.restoreAllMocks()
  })
})

describe('exitIntent', () => {
  it('fires when the cursor leaves through the top edge', () => {
    const { onSignal, stop } = run(exitIntent())
    document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientY: 30 }))
    document.body.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, clientY: 2, relatedTarget: null }))
    stop()
    expect(onSignal).toHaveBeenCalledTimes(1)
  })

  it('ignores leaving through the bottom', () => {
    const { onSignal, stop } = run(exitIntent())
    document.body.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, clientY: 700, relatedTarget: null }))
    stop()
    expect(onSignal).not.toHaveBeenCalled()
  })
})

describe('allDetectors', () => {
  it('returns all eight, each with a distinct type', () => {
    expect(new Set(allDetectors().map((d) => d.type)).size).toBe(8)
  })
})
