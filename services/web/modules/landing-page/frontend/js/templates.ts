// A click on a template shows its first page larger
export function setUpTemplates() {
  const list = document.querySelector<HTMLElement>('#templates')!
  const dialog = document.querySelector<HTMLDialogElement>('#template-dialog')!
  const image = dialog.querySelector('img')!
  const name = dialog.querySelector('span')!

  list.addEventListener('click', event => {
    const button = (event.target as Element).closest('button')
    if (!button) return
    image.src = button.querySelector('img')!.src
    name.textContent = button.textContent!.replace(/^\([a-h]\) /, '')
    image.alt = `${name.textContent}, first page of the template`
    dialog.showModal()
  })

  dialog.addEventListener('click', event => {
    const target = event.target as Element
    // A click outside the picture lands on the dialog itself
    if (target === dialog || target.closest('button')) dialog.close()
  })
}
