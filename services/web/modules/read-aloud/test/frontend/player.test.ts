import { expect } from 'chai'
import sinon from 'sinon'
import Player from '../../frontend/js/player'
import { FakeSynth, INDIAN, installSpeech, ONLINE } from './fake-speech'

const sentence = (text: string, from = 0) => ({
  text,
  from,
  to: from + text.length,
})

describe('read aloud: player', function () {
  let clock: sinon.SinonFakeTimers
  let synth: FakeSynth
  let restore: () => void
  let options: any
  let player: Player

  function start(texts = ['One.', 'Two.', 'Three.']) {
    player = new Player(
      texts.map(text => sentence(text)),
      options
    )
    player.play()
    clock.tick(100)
  }

  beforeEach(function () {
    clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    synth = new FakeSynth()
    restore = installSpeech(synth)
    options = {
      synth,
      refresh: sinon.stub().returns(null),
      voiceFor: sinon.stub().returns(INDIAN),
      rate: sinon.stub().returns(1),
      onSentence: sinon.stub(),
      onState: sinon.stub(),
    }
  })

  afterEach(function () {
    clock.restore()
    restore()
  })

  const finish = () => {
    synth.finish()
    clock.tick(100)
  }

  it('speaks one sentence after the other and then stops', function () {
    start()
    expect(synth.last.voice).to.equal(INDIAN)
    expect(synth.last.lang).to.equal('en-IN')
    finish()
    expect(player.state).to.deep.equal({
      status: 'playing',
      index: 1,
      total: 3,
    })
    finish()
    finish()
    expect(synth.texts).to.deep.equal(['One.', 'Two.', 'Three.'])
    expect(player.state).to.deep.equal({
      status: 'stopped',
      index: 0,
      total: 3,
    })
    expect(options.onSentence.lastCall.args[0]).to.equal(null)
  })

  it('speaks a long sentence in parts of a few seconds', function () {
    const long = `${'word '.repeat(100)}end.`
    start([long, 'Next.'])
    while (player.state.index === 0) finish()
    const parts = synth.texts.slice(0, -1)
    expect(parts.length).to.be.at.least(3)
    expect(parts.join(' ')).to.equal(long)
    for (const part of parts) expect(part.length).to.be.at.most(171)
  })

  it('makes the parts shorter at a slow speed', function () {
    options.rate.returns(0.5)
    start(['word '.repeat(60)])
    expect(synth.last.rate).to.equal(0.5)
    expect(synth.last.text.length).to.be.at.most(86)
  })

  it('pauses, and starts the sentence again', function () {
    start()
    finish()
    player.pause()
    expect(synth.speaking).to.equal(false)
    expect(player.state.status).to.equal('paused')
    clock.tick(60000)
    expect(synth.texts).to.deep.equal(['One.', 'Two.'])
    player.play()
    clock.tick(100)
    expect(synth.last.text).to.equal('Two.')
  })

  it('goes to the next and the previous sentence', function () {
    start()
    player.move(1)
    clock.tick(100)
    expect(synth.last.text).to.equal('Two.')
    player.move(-1)
    clock.tick(100)
    expect(synth.last.text).to.equal('One.')
    player.move(-1)
    clock.tick(100)
    expect(player.state.index).to.equal(0)
    player.pause()
    player.move(1)
    clock.tick(1000)
    expect(player.state).to.deep.equal({ status: 'paused', index: 1, total: 3 })
    expect(synth.last.text).to.equal('One.')
  })

  it('does not listen to a sentence that was left', function () {
    start()
    const old = synth.last
    player.move(1)
    old.onend?.()
    old.onerror?.({ error: 'canceled' })
    clock.tick(100)
    expect(player.state.index).to.equal(1)
    expect(player.state.status).to.equal('playing')
  })

  it('starts the sentence again for a new voice or speed', function () {
    start()
    options.rate.returns(1.5)
    player.restart()
    clock.tick(100)
    expect(synth.texts).to.deep.equal(['One.', 'One.'])
    expect(synth.last.rate).to.equal(1.5)
    player.stop()
    player.restart()
    clock.tick(100)
    expect(synth.spoken).to.have.length(2)
  })

  it('never speaks with a voice of another computer', function () {
    options.voiceFor.returns(ONLINE)
    start()
    expect(synth.spoken).to.deep.equal([])
    expect(player.state.status).to.equal('failed')
    options.voiceFor.returns(undefined)
    player.play()
    clock.tick(100)
    expect(synth.spoken).to.deep.equal([])
  })

  it('says when the voice fails, and can try again', function () {
    start()
    synth.last.onerror?.({ error: 'synthesis-failed' })
    expect(player.state.status).to.equal('failed')
    player.play()
    clock.tick(100)
    expect(player.state.status).to.equal('playing')
  })

  it('pauses when something else takes the voice', function () {
    start()
    synth.last.onerror?.({ error: 'interrupted' })
    expect(player.state.status).to.equal('paused')
  })

  it('goes on when a voice does not say that it has finished', function () {
    start()
    synth.speaking = false
    clock.tick(60000)
    expect(synth.texts.slice(0, 2)).to.deep.equal(['One.', 'Two.'])
  })

  it('waits for the student when the browser does not start', function () {
    synth.speak = utterance => {
      synth.spoken.push(utterance)
    }
    start()
    clock.tick(60000)
    expect(player.state.status).to.equal('paused')
    expect(player.state.index).to.equal(0)
  })

  it('goes on with the new text when somebody has changed it', function () {
    start()
    options.refresh.onCall(options.refresh.callCount).returns({
      sentences: [sentence('One.'), sentence('New.'), sentence('Two.')],
      index: 0,
    })
    finish()
    expect(synth.last.text).to.equal('New.')
    expect(player.state.total).to.equal(3)
  })

  it('stops when the rest of the text is gone', function () {
    start()
    options.refresh.returns({ sentences: [], index: -1 })
    finish()
    expect(player.state.status).to.equal('stopped')
  })
})
