import { forwardRef } from 'react'
import { ButtonToolbar, ButtonToolbarProps } from 'react-bootstrap'

const OLButtonToolbar = forwardRef<HTMLDivElement, ButtonToolbarProps>(
  function OLButtonToolbar(props, ref) {
    return <ButtonToolbar ref={ref} {...props} />
  }
)

export default OLButtonToolbar
