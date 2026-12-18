import { describe as group, it, expect, vi, afterEach } from 'vitest'
import { watch, describe, rageClick, deadClick, type Detector } from '../src/index'

afterEach(() => {
  vi.useRealTimers()
  document.body.innerHTML = ''
})

function click(el: Element, x = 10, y = 10) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: x, clientY: y }))
}

group('watch', () => {
  it('reports a signal with element, selector, position and url', () => {
    document.body.innerHTML = '<div id="promo"><span class="title">x</span></div>'
    const onSignal = vi.fn()
    const stop = watch({ detectors: [rageClick()], onSignal })
    const span = document.querySelector('.title')!
    for (let i = 0; i < 3; i++) click(span, 50, 60)
    stop()
    expect(onSignal).toHaveBeenCalledTimes(1)
    const signal = onSignal.mock.calls[0][0]
    expect(signal).toMatchObject({ type: 'rage-click', element: span, selector: '#promo > span.title', x: 50, y: 60, url: location.href })
    expect(typeof signal.time).toBe('number')
  })

  it('still sees clicks the app stops propagating', () => {
    document.body.innerHTML = '<button id="b">x</button>'
    const b = document.getElementById('b')!
    b.addEventListener('click', (e) => e.stopPropagation())
    const handleEvent = vi.fn()
    const stop = watch({ detectors: [{ type: 't', events: ['click'], handleEvent }], onSignal() {} })
    click(b)
    stop()
    expect(handleEvent).toHaveBeenCalledTimes(1)
  })

  it('skips ignored elements', () => {
    document.body.innerHTML = '<div data-signals-ignore><button id="b">x</button></div>'
    const handleEvent = vi.fn()
    const stop = watch({ detectors: [{ type: 't', events: ['click'], handleEvent }], onSignal() {} })
    click(document.getElementById('b')!)
    stop()
    expect(handleEvent).not.toHaveBeenCalled()
  })

  it('keeps running other detectors when one throws, and survives a throwing onSignal', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const seen = vi.fn()
    const detectors: Detector[] = [
      { type: 'bad', events: ['click'], handleEvent() { throw new Error('boom') } },
      { type: 'good', events: ['click'], handleEvent: (_e, { emit }) => { seen(); emit() } },
    ]
    const stop = watch({ detectors, onSignal() { throw new Error('analytics down') } })
    click(document.body)
    stop()
    expect(seen).toHaveBeenCalledTimes(1)
    expect(err).toHaveBeenCalledTimes(2)
    err.mockRestore()
  })

  it('stop() removes listeners and cancels pending checks', () => {
    vi.useFakeTimers()
    document.body.innerHTML = '<p id="p">text</p>'
    const onSignal = vi.fn()
    const stop = watch({ detectors: [deadClick()], onSignal })
    click(document.getElementById('p')!)
    stop()
    vi.advanceTimersByTime(1000)
    click(document.getElementById('p')!)
    vi.advanceTimersByTime(1000)
    expect(onSignal).not.toHaveBeenCalled()
  })
})

group('describe', () => {
  it('stops at the nearest id or data-testid', () => {
    document.body.innerHTML = '<main><section data-testid="cart"><ul><li class="row"><b>x</b></li></ul></section></main>'
    expect(describe(document.querySelector('b'))).toBe('[data-testid="cart"] > ul > li.row > b')
  })

  it('leaves out generated-looking classes and caps the depth', () => {
    document.body.innerHTML = '<div><div><div><div class="card css-1x2y3z"><i>x</i></div></div></div></div>'
    expect(describe(document.querySelector('i'))).toBe('div > div > div.card > i')
  })

  it('escapes ids', () => {
    document.body.innerHTML = '<div id="a:b"></div>'
    expect(describe(document.getElementById('a:b'))).toBe('#a\\:b')
  })
})
