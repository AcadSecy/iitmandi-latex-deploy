import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import { AccountMenuItems } from '@/shared/components/navbar/account-menu-items'
import {
  OLDropdown,
  OLDropdownMenu,
} from '@/shared/components/ol/ol-dropdown-menu'

describe('<AccountMenuItems />', function () {
  it('links to the Help guide', function () {
    render(
      <OLDropdown show>
        <OLDropdownMenu>
          <AccountMenuItems
            sessionUser={{ email: 'user@example.com' }}
            showSubscriptionLink={false}
          />
        </OLDropdownMenu>
      </OLDropdown>
    )

    const link = screen.getByRole('menuitem', { name: 'Help guide' })
    expect(link.getAttribute('href')).to.equal('/learn')
  })
})
