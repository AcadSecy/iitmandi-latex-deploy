// Every request that changes a project or shows who else is in it, for somebody
// who may only view it to try. Used by view-link.mjs. It is not a check.
import crypto from 'node:crypto'
import { api, base } from './lib.mjs'

const NOBODY = 'f'.repeat(24)
const id = answer => answer.body?._id ?? answer.body?.id

// What the live connection of the editor says: opens the project, and a
// document if one is named, and sends updates. A refusal ends the connection.
export const live = (page, project, doc, ops, meta) =>
  page.evaluate(
    ([project, doc, ops, meta]) =>
      new Promise(resolve => {
        const answer = { said: [] }
        let done = false
        let timer
        const socket = window.io.connect(window.location.origin, {
          'force new connection': true,
          reconnect: false,
          query: `projectId=${project}`,
        })
        const end = more => {
          if (done) return
          done = true
          clearTimeout(timer)
          Object.assign(answer, more)
          setTimeout(() => {
            socket.disconnect()
            resolve(answer)
          }, 700)
        }
        timer = setTimeout(() => end({ late: true }), 9000)
        const why = error => error && (error.message || JSON.stringify(error))
        socket.on('connectionRejected', error => end({ refused: why(error) }))
        socket.on('otUpdateError', error =>
          answer.said.push(why({ message: error }))
        )
        socket.on('joinProjectResponse', ({ project, permissionsLevel }) => {
          Object.assign(answer, { project, permissionsLevel })
          if (!doc) return end({})
          const send = v =>
            ops
              ? socket.emit(
                  'applyOtUpdate',
                  doc,
                  { doc, op: ops, v, ...(meta && { meta }) },
                  error => end({ refused: why(error), sent: true })
                )
              : end({})
          if (doc.startsWith('unopened ')) {
            doc = doc.slice(9)
            return send(0)
          }
          socket.emit(
            'joinDoc',
            doc,
            { encodeRanges: true },
            (error, lines, v, _, ranges) => {
              if (error) return end({ refused: why(error) })
              // the texts come as UTF-8 written in Latin letters
              const text = decodeURIComponent(escape(lines.join('\n')))
              Object.assign(answer, { text, v, ranges })
              send(v)
            }
          )
        })
      }),
    [project, doc, ops, meta]
  )

// Gives a project something of everything: a folder, a picture, a comment, a
// chat message, a label and an open invitation.
export async function furnish(owner, project) {
  const { project: seen } = await live(owner.page, project)
  const [root] = seen.rootFolder
  const main = root.docs.find(d => d.name === 'main.tex')._id
  const other = root.docs.find(d => d.name !== 'main.tex')._id
  const file = root.fileRefs[0]._id
  const folder = id(
    await api(owner, 'POST', `/project/${project}/folder`, {
      name: 'chapters',
      parent_folder_id: root._id,
    })
  )
  const thread = crypto.randomBytes(12).toString('hex')
  await api(owner, 'POST', `/project/${project}/thread/${thread}/messages`, {
    content: 'Is this right?',
  })
  await live(owner.page, project, main, [
    { c: '\\documentclass', p: 0, t: thread },
  ])
  await api(owner, 'POST', `/project/${project}/messages`, { content: 'Hello' })
  await api(owner, 'POST', `/project/${project}/flush`)
  const label = id(
    await api(owner, 'POST', `/project/${project}/labels`, {
      comment: 'First draft',
      version: 1,
    })
  )
  await api(owner, 'POST', `/project/${project}/invite`, {
    email: 'later@checks.test',
    privileges: 'readAndWrite',
  })
  const things = { root: root._id, main, other, file, folder, thread, label }
  things.invite = (
    await api(owner, 'GET', `/project/${project}/invites`)
  ).body.invites[0]._id
  things.message = (
    await api(owner, 'GET', `/project/${project}/threads`)
  ).body[thread].messages[0].id
  things.chat = (
    await api(owner, 'GET', `/project/${project}/messages`)
  ).body[0].id
  return things
}

// Every request, as [name, method, address, fields]
export function writeRequests(project, t, people) {
  const p = `/project/${project}`
  return [
    ['compiler', 'POST', `${p}/settings`, { compiler: 'lualatex' }],
    ['main file', 'POST', `${p}/settings`, { rootDocId: t.other }],
    [
      'sharing',
      'POST',
      `${p}/settings/admin`,
      { publicAccessLevel: 'private' },
    ],
    ['name', 'POST', `${p}/rename`, { newProjectName: 'Taken' }],
    [
      'new file',
      'POST',
      `${p}/doc`,
      { name: 'x.tex', parent_folder_id: t.root },
    ],
    [
      'new folder',
      'POST',
      `${p}/folder`,
      { name: 'x', parent_folder_id: t.root },
    ],
    ['rename a file', 'POST', `${p}/doc/${t.main}/rename`, { name: 'x.tex' }],
    ['move a file', 'POST', `${p}/doc/${t.main}/move`, { folder_id: t.folder }],
    ['delete a file', 'DELETE', `${p}/doc/${t.other}`],
    [
      'delete a file, sent as POST',
      'POST',
      `${p}/doc/${t.other}?_method=DELETE`,
      {},
    ],
    ['delete a picture', 'DELETE', `${p}/file/${t.file}`],
    ['delete a folder', 'DELETE', `${p}/folder/${t.folder}`],
    ['upload', 'POST', `${p}/upload?folder_id=${t.root}`, 'upload'],
    [
      'file from another project',
      'POST',
      `${p}/linked_file`,
      {
        provider: 'project_file',
        name: 'x',
        parent_folder_id: t.root,
        data: {},
      },
    ],
    ['refresh such a file', 'POST', `${p}/linked_file/${t.file}/refresh`, {}],
    [
      'restore a deleted file',
      'POST',
      `${p}/restore_file`,
      { version: 1, pathname: 'main.tex' },
    ],
    [
      'restore a file',
      'POST',
      `${p}/revert_file`,
      { version: 1, pathname: 'main.tex' },
    ],
    ['restore the project', 'POST', `${p}/revert-project`, { version: 1 }],
    ['new label', 'POST', `${p}/labels`, { comment: 'x', version: 1 }],
    ['delete a label', 'DELETE', `${p}/labels/${t.label}`],
    ['rebuild the history', 'POST', `${p}/history/resync`, {}],
    ['reviewing mode', 'POST', `${p}/track_changes`, { on: true }],
    [
      'accept changes',
      'POST',
      `${p}/doc/${t.main}/changes/accept`,
      { change_ids: [NOBODY] },
    ],
    [
      'resolve a comment',
      'POST',
      `${p}/doc/${t.main}/thread/${t.thread}/resolve`,
      {},
    ],
    [
      'reopen a comment',
      'POST',
      `${p}/doc/${t.main}/thread/${t.thread}/reopen`,
      {},
    ],
    ['delete a comment', 'DELETE', `${p}/doc/${t.main}/thread/${t.thread}`],
    [
      'delete an answer',
      'DELETE',
      `${p}/thread/${t.thread}/messages/${t.message}`,
    ],
    [
      "change somebody's comment",
      'POST',
      `${p}/thread/${t.thread}/messages/${t.message}/edit`,
      { content: 'x' },
    ],
    ["delete somebody's chat message", 'DELETE', `${p}/messages/${t.chat}`],
    [
      "change somebody's chat message",
      'POST',
      `${p}/messages/${t.chat}/edit`,
      { content: 'x' },
    ],
    [
      'give oneself edit rights',
      'PUT',
      `${p}/users/${people.self}`,
      { privilegeLevel: 'readAndWrite' },
    ],
    [
      "change somebody's role",
      'PUT',
      `${p}/users/${people.invited}`,
      { privilegeLevel: 'readOnly' },
    ],
    ['remove somebody', 'DELETE', `${p}/users/${people.invited}`],
    [
      'become the owner',
      'POST',
      `${p}/transfer-ownership`,
      { user_id: people.self },
    ],
    [
      'invite somebody',
      'POST',
      `${p}/invite`,
      { email: 'x@checks.test', privileges: 'readAndWrite' },
    ],
    ['see the invitations', 'GET', `${p}/invites`],
    ['send an invitation again', 'POST', `${p}/invite/${t.invite}/resend`, {}],
    ['take an invitation back', 'DELETE', `${p}/invite/${t.invite}`],
    ['get a new link', 'POST', `${p}/tokens/renew`, {}],
    [
      'grant oneself access',
      'POST',
      `${p}/access-requests/${people.self}/grant`,
      { privilegeLevel: 'readAndWrite' },
    ],
    ['dismiss a request', 'DELETE', `${p}/access-requests/${people.self}`, {}],
    ['see the requests', 'GET', `${p}/access-requests`],
    ['Institute logo', 'POST', `${p}/iitmandi-logo`, {}],
    ['handwriting', 'POST', `${p}/handwriting/recognize`, {}],
    ['publish as a template', 'POST', `/template/new/${project}`, {}],
    ['delete the project', 'DELETE', p],
    ['restore the project from the trash', 'POST', `${p}/restore`, {}],
    [
      'administrator: delete the project',
      'DELETE',
      `/admin/project/${project}`,
    ],
    [
      'set a text from the inside',
      'POST',
      `${p}/doc/${t.main}`,
      { lines: ['x'] },
    ],
  ]
}

export async function ask(person, [, method, url, data]) {
  if (data !== 'upload') return (await api(person, method, url, data)).status
  const answer = await person.context.request.post(base + url, {
    headers: { 'x-csrf-token': person.csrf },
    maxRedirects: 0,
    multipart: {
      name: 'x.tex',
      qqfile: {
        name: 'x.tex',
        mimeType: 'text/plain',
        buffer: Buffer.from('x'),
      },
    },
  })
  return answer.status()
}

// The same changes over the live connection, as [name, updates, meta, document]
export const liveWrites = t => [
  ['typing', [{ i: 'ZZZ', p: 0 }]],
  ['deleting', [{ d: '\\documentclass', p: 0 }]],
  ['suggesting', [{ i: 'ZZZ', p: 0 }], { tc: 'a'.repeat(18) }],
  [
    'typing together with a comment',
    [
      { c: '\\documentclass', p: 0, t: NOBODY },
      { i: 'ZZZ', p: 0 },
    ],
  ],
  ["moving somebody's comment", [{ c: 'article', p: 15, t: t.thread }]],
  [
    'typing in a file that was not opened',
    [{ i: 'ZZZ', p: 0 }],
    undefined,
    `unopened ${t.other}`,
  ],
]

// The project as its owner sees it, to compare before and after
export async function state(owner, project, t) {
  const seen = await live(owner.page, project, t.main)
  const get = async path =>
    (await api(owner, 'GET', `/project/${project}/${path}`)).body
  const {
    name,
    rootFolder,
    rootDoc_id: rootDoc,
    compiler,
    imageName,
    publicAccesLevel,
    trackChangesState,
  } = seen.project
  return JSON.stringify({
    ...{
      name,
      rootFolder,
      rootDoc,
      compiler,
      imageName,
      publicAccesLevel,
      trackChangesState,
    },
    text: seen.text,
    comments: seen.ranges?.comments?.map(c => c.op),
    changes: seen.ranges?.changes,
    ...{
      members: await get('members'),
      invites: await get('invites'),
      threads: await get('threads'),
    },
    ...{
      labels: await get('labels'),
      tokens: await get('tokens'),
      chat: await get('messages'),
    },
  })
}
