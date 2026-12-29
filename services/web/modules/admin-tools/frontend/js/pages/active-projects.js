import { escape } from 'lodash'

document.addEventListener('DOMContentLoaded', () => {
  const container = document.getElementById('active-projects-container')
  const tabLink = document.querySelector('a[href="#active-projects"]')
  const tabPane = document.getElementById('active-projects')

  if (!container || !tabPane) return

  let isLoaded = false
  let isLoading = false

  function loadActiveProjects() {
    if (isLoaded || isLoading) return

    isLoading = true

    // show loading only if tab is visible
    if (tabPane.classList.contains('active')) {
      container.innerHTML = '<p class="text-muted" role="status">Loading...</p>'
    }

    fetch('/admin/active-projects')
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .then(data => {
        if (!Array.isArray(data)) throw new Error('Invalid response')
        container.innerHTML = renderTable(data)
        isLoaded = true
      })
      .catch(() => {
        container.innerHTML =
          '<p class="admin-panel-section text-danger" role="alert">Failed to load active projects</p>'
      })
      .finally(() => {
        isLoading = false
      })
  }

  // preload immediately when /admin page opens
  loadActiveProjects()

  // ensure data is loaded when tab is opened
  if (tabLink) {
    tabLink.addEventListener('shown.bs.tab', () => {
      if (!isLoaded) loadActiveProjects()
    })
  }
})

// People choose these names, so they go in as text, never as markup
function renderTable(data) {
  if (!Array.isArray(data) || data.length === 0) {
    return `
      <p class="admin-panel-section">No projects are currently being edited.</p>
    `
  }

  const rows = data
    .map(project => {
      const users = project.activeUsers || []
      // One entry per person: a second tab is a second connection
      const people = users.filter(
        (user, i, all) =>
          all.findIndex(
            other => other.email === user.email && other.name === user.name
          ) === i
      )

      const mailto = [
        ...new Set(people.map(u => u.email).filter(Boolean)),
      ].join(',')

      const projectName = mailto
        ? `<a href="mailto:${escape(mailto)}" style="text-decoration:none;">${escape(project.name)}</a>`
        : escape(project.name)
      const projectId = project.id
        ? `<div class="small fw-normal">ID ${escape(project.id)}</div>`
        : ''

      const usersHtml = people.length
        ? people
            .map(
              user => `
          <li>
            ${
              user.email
                ? `<a href="mailto:${escape(user.email)}" style="text-decoration:none;">${escape(user.name)}</a>`
                : escape(user.name)
            }
          </li>
        `
            )
            .join('')
        : '<li><em>None detected</em></li>'

      return `
      <tr>
        <th scope="row" class="text-break" data-label="Project">
          ${projectName}${projectId}
        </th>
        <td data-label="People"><ul class="list-unstyled mb-0">${usersHtml}</ul></td>
        <td data-label="Connections">${escape(String(project.connectionCount ?? users.length))}</td>
      </tr>
    `
    })
    .join('')

  return `
    <p class="small">${data.length} project(s) currently being edited</p>
    <div class="table-responsive table-container table-container-bordered">
      <table class="table admin-table" data-stacked>
        <caption class="visually-hidden">Projects open in the editor</caption>
        <thead><tr><th scope="col">Project</th><th scope="col">People</th><th scope="col">Connections</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `
}
