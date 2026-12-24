import { expect } from 'chai'
import { getUserName } from '../../../../../frontend/js/features/project-list/util/user'
import { getUserName as getUserNameForAdmin } from '../../../../../modules/admin-tools/frontend/js/project-list/util/user'

describe('getUserName', function () {
  for (const [who, name] of [
    ['people', getUserName],
    ['admins', getUserNameForAdmin],
  ] as const) {
    it(`has no stray space for ${who} when half of the name is missing`, function () {
      const user = { id: 'other', email: 'a@example.com' }
      expect(
        name({ ...user, firstName: 'Asha', lastName: '' } as any)
      ).to.equal('Asha')
      expect(name({ ...user, firstName: '', lastName: 'Rao' } as any)).to.equal(
        'Rao'
      )
      expect(name({ ...user, firstName: '', lastName: '' } as any)).to.equal(
        'a@example.com'
      )
    })
  }
})
