// When the editor shows one pane at a time: a narrow window, or a phone held
// sideways, which is wide enough for three panes but far too short.
// Keep in step with the phone-layout mixin in abstracts/mixins.scss.
export const PHONE_LAYOUT_QUERY =
  '(max-width: 767.98px), (max-width: 991.98px) and (max-height: 499.98px) and (pointer: coarse)'
