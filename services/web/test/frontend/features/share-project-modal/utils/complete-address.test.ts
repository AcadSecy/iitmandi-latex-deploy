import { expect } from 'chai'
import { completeAddress } from '@/features/share-project-modal/utils/complete-address'

describe('completeAddress', function () {
  const domains = ['example.edu', 'students.example.edu']

  it('takes a name with a digit for a student', function () {
    expect(completeAddress('b23999', domains)).to.eql({
      addresses: ['b23999@students.example.edu', 'b23999@example.edu'],
      guess: 'b23999@students.example.edu',
    })
  })

  it('takes any other name for faculty or staff', function () {
    expect(completeAddress('a.sharma', domains)).to.eql({
      addresses: ['a.sharma@example.edu', 'a.sharma@students.example.edu'],
      guess: 'a.sharma@example.edu',
    })
  })

  it('completes an unfinished domain', function () {
    expect(completeAddress('b23999@', domains).guess).to.equal(
      'b23999@students.example.edu'
    )
    expect(completeAddress('b23999@Ex', domains)).to.eql({
      addresses: ['b23999@example.edu'],
      guess: 'b23999@example.edu',
    })
    expect(completeAddress('b23999@gmail', domains)).to.eql({
      addresses: [],
      guess: null,
    })
  })

  it('does not guess when the domain for the name is not known', function () {
    expect(completeAddress('b23999', ['example.edu'])).to.eql({
      addresses: ['b23999@example.edu'],
      guess: null,
    })
    expect(completeAddress('sharma', ['students.example.edu']).guess).to.be.null
    expect(completeAddress('b2@s', ['s.example.edu', 's.example.org']).guess).to
      .be.null
  })

  it('completes nothing without domains, or with a wildcard', function () {
    const nothing = { addresses: [], guess: null }
    expect(completeAddress('b23999')).to.eql(nothing)
    expect(completeAddress('b23999', [])).to.eql(nothing)
    expect(completeAddress('b23999', ['*.example.edu'])).to.eql(nothing)
    expect(completeAddress('b23999', [...domains, '*.example.edu'])).to.eql(
      nothing
    )
  })

  it('completes nothing that would not be an address', function () {
    for (const text of ['', ' ', '@', '@example.edu', 'a@b@c', 'two names']) {
      expect(completeAddress(text, domains).addresses, text).to.eql([])
    }
  })
})
