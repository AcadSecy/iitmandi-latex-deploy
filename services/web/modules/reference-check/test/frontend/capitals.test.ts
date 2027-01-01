import { expect } from 'chai'
import {
  asPrinted,
  calmedTitle,
  lostCapitals,
} from '../../frontend/js/capitals'

describe('check references: capitals', function () {
  const fixed = (title: string) => lostCapitals(title)?.title ?? null

  it('prints titles as BibTeX does', function () {
    // worked out by hand from the rules of change.case$ "t"
    expect(asPrinted('DNA in the Himalaya')).to.equal('Dna in the himalaya')
    expect(asPrinted('{DNA} in the {H}imalaya')).to.equal(
      '{DNA} in the {H}imalaya'
    )
    expect(asPrinted('Rain: A Study: IN Mandi')).to.equal(
      'Rain: A study: In mandi'
    )
  })

  it('keeps short forms and names', function () {
    expect(fixed('DNA in the Himalaya')).to.equal('{DNA} in the {Himalaya}')
    expect(fixed('Deep Learning for LiDAR and IoT Data')).to.equal(
      'Deep Learning for {LiDAR} and {IoT} Data'
    )
    expect(fixed('Capture of CO2 and H2O')).to.equal(
      'Capture of {CO2} and {H2O}'
    )
    expect(fixed('X-Ray Study of the COVID-19 Virus')).to.equal(
      '{X}-Ray Study of the {COVID}-19 Virus'.replace('{X}', 'X')
    )
    expect(fixed("On Newton's Method for Python")).to.equal(
      "On {Newton}'s Method for {Python}"
    )
  })

  it('finds names in a title with small words', function () {
    expect(fixed('Slope failures in Tirthan after rain')).to.equal(
      'Slope failures in {Tirthan} after rain'
    )
    expect(fixed('Slope Failures in Tirthan after Rain')).to.equal(null)
    expect(fixed('Growth of plants: A study. Part one')).to.equal(null)
  })

  it('leaves alone what is safe', function () {
    expect(lostCapitals('{DNA} in the {Himalaya}')).to.equal(null)
    expect(lostCapitals('A simple title')).to.equal(null)
    expect(lostCapitals('{{Deep Learning in India}}')).to.equal(null)
    expect(lostCapitals('\\emph{Bacillus} on \\LaTeX')).to.equal(null)
    expect(lostCapitals('')).to.equal(null)
    expect(lostCapitals('India and its rivers')).to.equal(null)
    expect(lostCapitals('Rain: India and its rivers')).to.equal(null)
  })

  it('protects formulas with capitals', function () {
    expect(fixed('The law $E=mc^2$ again')).to.equal('The law {$E=mc^2$} again')
    expect(fixed('The law $\\Delta x$ again')).to.equal(null)
  })

  it('puts every capital that matters in safety', function () {
    for (const title of [
      'DNA in the Himalaya',
      'A survey of GPS and InSAR in Nepal and Bhutan',
      'GAN: generative models for MRI',
    ]) {
      const { title: after } = lostCapitals(title)!
      expect(lostCapitals(after)).to.equal(null)
      expect(asPrinted(after).replace(/[{}]/g, '')).to.equal(title)
    }
  })

  it('calms a title IN CAPITALS', function () {
    expect(calmedTitle('LANDSLIDES IN THE HIMALAYA USING GPS DATA')).to.equal(
      'Landslides in the {Himalaya} using {GPS} data'
    )
    expect(calmedTitle('{A STUDY OF RAIN: NEW RESULTS IN 2020}')).to.equal(
      'A study of rain: New results in 2020'
    )
    expect(calmedTitle('Landslides in the Himalaya and GPS')).to.equal(null)
    expect(calmedTitle('DNA RNA')).to.equal(null)
  })

  it('keeps the braces of commands and formulas', function () {
    const calm = (title: string) => calmedTitle(title)
    expect(calm('GROWTH OF \\emph{E. COLI} \\& OTHERS IN {WATER}')).to.equal(
      'Growth of \\emph{e. coli} \\& others in water'
    )
    expect(calm('MEASURING $\\mathrm{H_{2}O}$ AND $10^{12}$ IN SNOW')).to.equal(
      'Measuring $\\mathrm{H_{2}O}$ and $10^{12}$ in snow'
    )
    expect(calm('{\\"U}BER STRA{\\ss}EN UND BERGE')).to.equal(
      '{\\"U}ber stra{\\ss}en und berge'
    )
  })

  it('survives deeply nested braces without overflowing the stack', function () {
    const deep = '{'.repeat(8000) + 'HELLO WORLD TESTING' + '}'.repeat(8000)
    expect(() => calmedTitle(deep)).to.not.throw()
  })
})
