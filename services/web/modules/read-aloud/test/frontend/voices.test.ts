import { expect } from 'chai'
import sinon from 'sinon'
import {
  localVoices,
  preferredVoice,
  voiceFor,
  waitForVoices,
} from '../../frontend/js/voices'
import {
  AMERICAN,
  FakeSynth,
  HINDI,
  INDIAN,
  ONLINE,
  voice,
} from './fake-speech'

describe('read aloud: voices', function () {
  it('never offers a voice that is not on the device', function () {
    expect(localVoices([ONLINE])).to.deep.equal([])
    expect(
      localVoices([{ ...INDIAN, localService: undefined } as any])
    ).to.deep.equal([])
  })

  it('offers English and Hindi, or else what there is', function () {
    const french = voice('Hortense', 'fr-FR')
    expect(localVoices([french, HINDI, ONLINE, AMERICAN])).to.deep.equal([
      AMERICAN,
      HINDI,
    ])
    expect(localVoices([french, ONLINE])).to.deep.equal([french])
  })

  it('takes the chosen voice, or else Indian English', function () {
    const voices = [AMERICAN, INDIAN, HINDI]
    expect(preferredVoice(voices, 'Hemant')).to.equal(HINDI)
    expect(preferredVoice(voices, 'gone')).to.equal(INDIAN)
    expect(preferredVoice([HINDI, AMERICAN], null)).to.equal(AMERICAN)
    expect(preferredVoice([], null)).to.equal(undefined)
  })

  it('reads a Hindi sentence with a Hindi voice', function () {
    const voices = [INDIAN, HINDI]
    expect(voiceFor('यह हिन्दी है।', voices, 'Ravi')).to.equal(HINDI)
    expect(voiceFor('This is English.', voices, 'Ravi')).to.equal(INDIAN)
    expect(voiceFor('यह हिन्दी है।', [INDIAN], 'Ravi')).to.equal(INDIAN)
  })

  describe('that load late', function () {
    let clock: sinon.SinonFakeTimers
    beforeEach(function () {
      clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    })
    afterEach(function () {
      clock.restore()
    })

    it('are waited for', function () {
      const synth = new FakeSynth()
      synth.voices = []
      const onVoices = sinon.stub()
      waitForVoices(synth as any, onVoices)
      expect(onVoices).not.to.have.been.called
      synth.voices = [INDIAN]
      synth.dispatchEvent(new Event('voiceschanged'))
      expect(onVoices).to.have.been.calledOnceWith([INDIAN])
      clock.tick(5000)
      expect(onVoices).to.have.been.calledOnce
    })

    it('are given up after a moment', function () {
      const synth = new FakeSynth()
      synth.voices = [ONLINE]
      const onVoices = sinon.stub()
      waitForVoices(synth as any, onVoices)
      clock.tick(5000)
      expect(onVoices).to.have.been.calledOnceWith([])
    })
  })
})
