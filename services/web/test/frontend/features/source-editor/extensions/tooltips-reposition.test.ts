import { expect } from 'chai'
import sinon from 'sinon'
import { EditorState, StateEffect } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  clampTooltipSpace,
  computeViewportScrollMargins,
  tooltipsReposition,
} from '@/features/source-editor/extensions/tooltips-reposition'
import { computeContextMenuPosition } from '@/features/source-editor/extensions/context-menu'

describe('tooltipsReposition, context menu, and visualViewport helpers', function () {
  it('clamps tooltip space to the visual viewport and ignores malformed viewport values', function () {
    const scrollRect = { top: 88, bottom: 844 }
    expect(clampTooltipSpace(scrollRect, 390, null)).to.deep.equal({
      top: 88,
      left: 0,
      bottom: 844,
      right: 390,
    })

    // Invalid/zero/NaN visualViewport falls back safely.
    for (const bad of [
      { offsetTop: 0, offsetLeft: 0, height: 0, width: 390, scale: 1 },
      { offsetTop: 0, offsetLeft: 0, height: 400, width: -10, scale: 1 },
      {
        offsetTop: Number.NaN,
        offsetLeft: 0,
        height: 400,
        width: 390,
        scale: 1,
      },
    ]) {
      expect(clampTooltipSpace(scrollRect, 390, bad)).to.deep.equal({
        top: 88,
        left: 0,
        bottom: 844,
        right: 390,
      })
    }

    expect(
      clampTooltipSpace(scrollRect, 390, {
        offsetTop: 40,
        offsetLeft: 10,
        height: 400,
        width: 360,
        scale: 1,
      })
    ).to.deep.equal({
      top: 88,
      left: 10,
      bottom: 440,
      right: 370,
    })

    // Handles a visual viewport pushed below the editor top.
    expect(
      clampTooltipSpace(scrollRect, 390, {
        offsetTop: 120,
        offsetLeft: 0,
        height: 300,
        width: 390,
        scale: 1,
      })
    ).to.deep.equal({
      top: 120,
      left: 0,
      bottom: 420,
      right: 390,
    })

    // Editor scrolled entirely below visual viewport stays ordered (top <= bottom).
    const outside = clampTooltipSpace({ top: 700, bottom: 900 }, 390, {
      offsetTop: 0,
      offsetLeft: 0,
      height: 400,
      width: 390,
      scale: 1,
    })
    expect(outside.top).to.equal(700)
    expect(outside.bottom).to.equal(700)
  })

  it('computes scroll margins only for unzoomed valid visual viewport overlap', function () {
    const scrollRect = { top: 100, bottom: 800 }

    expect(computeViewportScrollMargins(scrollRect, null)).to.deep.equal({
      top: 0,
      bottom: 0,
    })
    expect(
      computeViewportScrollMargins(scrollRect, {
        offsetTop: 0,
        offsetLeft: 0,
        height: 844,
        width: 390,
        scale: 1,
      })
    ).to.deep.equal({ top: 0, bottom: 0 })
    expect(
      computeViewportScrollMargins(scrollRect, {
        offsetTop: 0,
        offsetLeft: 0,
        height: 500,
        width: 390,
        scale: 1,
      })
    ).to.deep.equal({ top: 0, bottom: 308 })
    expect(
      computeViewportScrollMargins(scrollRect, {
        offsetTop: 120,
        offsetLeft: 0,
        height: 380,
        width: 390,
        scale: 1,
      })
    ).to.deep.equal({ top: 20, bottom: 308 })
    expect(
      computeViewportScrollMargins(scrollRect, {
        offsetTop: 100,
        offsetLeft: 0,
        height: 300,
        width: 195,
        scale: 2,
      })
    ).to.deep.equal({ top: 0, bottom: 0 })

    // Deterministic fuzz: margins stay non-negative and never exceed editor height.
    let seed = 42
    const next = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    for (let i = 0; i < 200; i++) {
      const top = Math.floor(next() * 900) - 100
      const height = Math.floor(next() * 900)
      const vv = {
        offsetTop: Math.floor(next() * 500),
        offsetLeft: Math.floor(next() * 100),
        height: Math.floor(next() * 900) + 1,
        width: Math.floor(next() * 430) + 1,
        scale: next() < 0.2 ? 1 + next() * 2 : 1,
      }
      const m = computeViewportScrollMargins({ top, bottom: top + height }, vv)
      expect(m.top).to.be.at.least(0).and.at.most(height)
      expect(m.bottom).to.be.at.least(0).and.at.most(height)
      const space = clampTooltipSpace({ top, bottom: top + height }, 430, vv)
      expect(space.top).to.be.at.least(top)
      expect(space.bottom).to.be.at.least(space.top)
      expect(space.right).to.be.at.least(space.left)
    }
  })

  it('keeps context menus inside visualViewport without negative coordinates', function () {
    const originalVV = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    const originalW = Object.getOwnPropertyDescriptor(window, 'innerWidth')
    const originalH = Object.getOwnPropertyDescriptor(window, 'innerHeight')
    Object.defineProperty(window, 'innerWidth', {
      configurable: true,
      value: 360,
    })
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 800,
    })
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: {
        offsetTop: 40,
        offsetLeft: 0,
        width: 360,
        height: 360,
        scale: 1,
      },
    })
    try {
      // Visual viewport is y=40..400; right-click near keyboard flips up inside bounds.
      expect(
        computeContextMenuPosition(
          { x: 300, y: 380 },
          { width: 180, height: 200 }
        )
      ).to.deep.equal({ left: 180, top: 180 })
      // Menu taller than space above must not go negative or above offsetTop.
      expect(
        computeContextMenuPosition(
          { x: -10, y: 120 },
          { width: 180, height: 240 }
        )
      ).to.deep.equal({ left: 0, top: 120 })
      expect(
        computeContextMenuPosition(
          { x: 10, y: 100 },
          { width: 420, height: 500 }
        )
      ).to.deep.equal({ left: 0, top: 40 })
    } finally {
      if (originalVV)
        Object.defineProperty(window, 'visualViewport', originalVV)
      else delete (window as { visualViewport?: unknown }).visualViewport
      if (originalW) Object.defineProperty(window, 'innerWidth', originalW)
      if (originalH) Object.defineProperty(window, 'innerHeight', originalH)
    }
  })

  it('dispatches scrollIntoView when visualViewport shrinks while focused, skips zoom/grow/blur, and cleans up', function () {
    const originalVV = Object.getOwnPropertyDescriptor(window, 'visualViewport')
    const listeners = new Map<string, Set<EventListener>>()
    const fakeVV = {
      offsetTop: 0,
      offsetLeft: 0,
      height: 844,
      width: 390,
      scale: 1,
      addEventListener(type: string, cb: EventListener) {
        if (!listeners.has(type)) listeners.set(type, new Set())
        listeners.get(type)!.add(cb)
      },
      removeEventListener(type: string, cb: EventListener) {
        listeners.get(type)?.delete(cb)
      },
    }
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: fakeVV,
    })

    const container = document.createElement('div')
    document.body.appendChild(container)
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc: 'line 1\nशोध पत्र\n' + 'x'.repeat(200),
        selection: { anchor: 10 },
        extensions: [tooltipsReposition()],
      }),
    })

    try {
      const dispatchSpy = sinon.spy(view, 'dispatch')
      const focusedStub = sinon.stub(view, 'hasFocus').get(() => true)
      const coordsStub = sinon
        .stub(view, 'coordsAtPos')
        .returns({ left: 0, right: 10, top: 700, bottom: 720 })

      // Keyboard opens: height shrinks from 844 to 420 and covers the visible caret.
      fakeVV.height = 420
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledOnce
      const spec = dispatchSpy.firstCall.args[0] as {
        effects?: StateEffect<unknown> | readonly StateEffect<unknown>[]
      }
      expect(spec.effects).to.exist

      // Keyboard closes: height grows back, should not force-scroll.
      fakeVV.height = 844
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledOnce

      // Pinch-zoom shrink should not force-scroll.
      fakeVV.scale = 1.8
      fakeVV.height = 350
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledOnce

      // Unfocused shrink should not force-scroll.
      fakeVV.scale = 1
      fakeVV.height = 844
      for (const cb of listeners.get('scroll') ?? []) {
        cb(new Event('scroll'))
      }
      // Height jitter reported via scroll must not trigger scrollIntoView.
      fakeVV.height = 420
      for (const cb of listeners.get('scroll') ?? []) {
        cb(new Event('scroll'))
      }
      expect(dispatchSpy).to.have.been.calledOnce

      // Tiny resize (e.g. scrollbar or toolbar jitter) must not force-scroll.
      fakeVV.height = 844
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      fakeVV.height = 820
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledOnce

      // Shrink that leaves the caret visible above the keyboard must not force-scroll.
      fakeVV.height = 844
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      coordsStub.returns({ left: 0, right: 10, top: 100, bottom: 120 })
      fakeVV.height = 420
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledOnce

      // Shrink while caret is outside the previous viewport or unrendered must not yank focus view.
      fakeVV.height = 844
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      coordsStub.returns({ left: 0, right: 10, top: 1200, bottom: 1220 })
      fakeVV.height = 420
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledOnce

      fakeVV.height = 844
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      coordsStub.returns(null)
      fakeVV.height = 420
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledOnce

      // Unfocused large shrink should not force-scroll.
      coordsStub.returns({ left: 0, right: 10, top: 700, bottom: 720 })
      fakeVV.height = 844
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      focusedStub.get(() => false)
      fakeVV.height = 420
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledOnce

      // Multi-step animated keyboard shrink (30px per frame) still triggers once >= 40px total.
      focusedStub.get(() => true)
      coordsStub.returns({ left: 0, right: 10, top: 780, bottom: 800 })
      fakeVV.height = 844
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      fakeVV.height = 814
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledOnce
      fakeVV.height = 784
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledTwice

      // Scrolling visualViewport updates lastTop so a subsequent keyboard open still scrolls the caret.
      fakeVV.height = 844
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      fakeVV.offsetTop = 200
      for (const cb of listeners.get('scroll') ?? []) {
        cb(new Event('scroll'))
      }
      coordsStub.returns({ left: 0, right: 10, top: 950, bottom: 970 })
      fakeVV.height = 420
      for (const cb of listeners.get('resize') ?? []) {
        cb(new Event('resize'))
      }
      expect(dispatchSpy).to.have.been.calledThrice
      coordsStub.restore()

      view.destroy()
      expect(listeners.get('resize')?.size ?? 0).to.equal(0)
      expect(listeners.get('scroll')?.size ?? 0).to.equal(0)
    } finally {
      view.destroy()
      container.remove()
      if (originalVV) {
        Object.defineProperty(window, 'visualViewport', originalVV)
      } else {
        delete (window as { visualViewport?: unknown }).visualViewport
      }
    }
  })
})
