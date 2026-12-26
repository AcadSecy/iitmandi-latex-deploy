// A share link must never let somebody change a project, whether it is the view
// link or an edit link from earlier. Sends every request that changes a project
// as somebody who came in with a link, tries to write over the live connection,
// and compares the project before and after. Also: logged out, sharing turned
// off and on, copying, and an invited editor who opens the links. About 1 minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... CHECK_SECOND=... CHECK_INVITED=... node view-link.mjs <base> <outdir>
import {
  api,
  base,
  check,
  invite,
  newProject,
  open,
  removeLater,
  run,
  shot,
  step,
} from './lib.mjs'
import {
  ask,
  furnish,
  live,
  liveWrites,
  state,
  writeRequests,
} from './write-requests.mjs'

const canWrite = person =>
  person.page.evaluate(() => {
    const content = document.querySelector('.cm-content')
    return content.isContentEditable && !content.cmView.view.state.readOnly
  })
const user = person =>
  person.page.locator('meta[name="ol-user_id"]').getAttribute('content')

await run(
  { accounts: ['owner', 'second', 'invited'] },
  async ({ owner, second: guest, invited }, browser) => {
    const people = { self: await user(guest), invited: await user(invited) }
    for (const kind of ['view link', 'old edit link']) {
      const id = await newProject(owner, kind)
      const page = async who => (await api(who, 'GET', `/project/${id}`)).status
      const share = publicAccessLevel =>
        api(owner, 'POST', `/project/${id}/settings/admin`, {
          publicAccessLevel,
        })
      await open(owner.page, id)
      await invite(owner, invited, id)
      check(`${kind}: no access without it`, (await page(guest)) === 403)
      await share('tokenBased')
      const tokens = (await api(owner, 'GET', `/project/${id}/tokens`)).body
      const path =
        kind === 'view link'
          ? `/read/${tokens.readOnly}`
          : `/${tokens.readAndWrite}`
      const follow = async who =>
        (await api(who, 'POST', `${path}/grant`, { confirmedByUser: true }))
          .status

      await step(owner.page, `${kind}: logged out`, async () => {
        const context = await browser.newContext()
        const stranger = await context.newPage()
        const seen = {}
        for (const [name, url] of Object.entries({
          link: path,
          project: `/project/${id}`,
          zip: `/project/${id}/download/zip`,
        })) {
          await stranger.goto(base + url)
          seen[name] = new URL(stranger.url()).pathname
        }
        check(
          `${kind}: logged out leads to the sign-in page`,
          Object.values(seen).every(p => p === '/login'),
          JSON.stringify(seen)
        )
        await stranger
          .addScriptTag({ url: `${base}/socket.io/socket.io.js` })
          .catch(() => {})
        const said = await live(stranger, id).catch(error => ({
          refused: String(error).slice(0, 60),
        }))
        check(
          `${kind}: logged out gets no live connection`,
          !said.project && said.refused,
          said.refused
        )
        await context.close()
      })

      const things = await furnish(owner, id)
      const joined = [await follow(guest), await page(guest)]
      check(
        `${kind}: it opens the project`,
        joined.join() === '200,200',
        joined
      )
      await open(guest.page, id)
      check(
        `${kind}: the editor cannot be written in`,
        !(await canWrite(guest))
      )
      await shot(guest.page, kind)

      await step(owner.page, `${kind}: requests`, async () => {
        const before = await state(owner, id, things)
        const requests = writeRequests(id, things, people)
        const answers = []
        for (const request of requests)
          answers.push([request[0], await ask(guest, request)])
        const allowed = answers.filter(
          ([, status]) => ![302, 401, 403, 404].includes(status)
        )
        const counts = {}
        for (const [, status] of answers)
          counts[status] = (counts[status] ?? 0) + 1
        const odd = answers.filter(([, status]) => status !== 403)
        check(
          `${kind}: ${answers.length - allowed.length} of ${answers.length} requests are refused`,
          !allowed.length,
          JSON.stringify(allowed.length ? allowed : [counts, odd])
        )
        const heard = []
        for (const [name, ops, meta, doc = things.main] of liveWrites(things)) {
          const said = await live(guest.page, id, doc, ops, meta)
          heard.push(
            `${name}: ${said.refused ?? (said.said.join() || 'no answer')} (${said.permissionsLevel})`
          )
        }
        console.log('     ', heard.join('; '))
        const after = await state(owner, id, things)
        check(
          `${kind}: the project is the same after all of that`,
          after === before,
          `${before.length} and ${after.length} characters`
        )
        if (after !== before) {
          const at = [...before].findIndex((c, i) => c !== after[i])
          console.log(
            '      before',
            before.slice(at - 80, at + 120),
            '\n      after ',
            after.slice(at - 80, at + 120)
          )
        }
      })

      await step(owner.page, `${kind}: copy`, async () => {
        const copy = await api(guest, 'POST', `/project/${id}/clone`, {
          projectName: 'Browser check: copy',
        })
        const copied = copy.body?.project_id
        if (copied) removeLater(guest, copied)
        const mine = copied && (await live(guest.page, copied))
        check(
          `${kind}: a copy belongs to the person who made it`,
          mine?.permissionsLevel === 'owner',
          copy.status
        )
        const ownPage =
          copied && (await api(invited, 'GET', `/project/${copied}`)).status
        check(
          `${kind}: the people of the first project are not in the copy`,
          ownPage === 403,
          ownPage
        )
      })

      await step(owner.page, `${kind}: invited editor`, async () => {
        const statuses = [await follow(invited)]
        await open(invited.page, id)
        check(
          `${kind}: an invited editor who opens it can still write`,
          await canWrite(invited),
          statuses
        )
        const said = await live(invited.page, id, things.main, [
          { i: '% invited\n', p: 0 },
        ])
        const text = (await live(owner.page, id, things.main)).text
        check(
          `${kind}: what the invited editor writes is saved`,
          !said.refused && text.startsWith('% invited\n'),
          said.refused
        )
      })

      await share('private')
      await guest.page.waitForTimeout(1500)
      const off = [
        await page(guest),
        await follow(guest),
        await ask(guest, ['', 'GET', `/project/${id}/download/zip`]),
        await page(invited),
      ]
      check(
        `${kind}: sharing off ends it, the invited editor stays`,
        off.join() === '403,404,403,200',
        off
      )
      await share('tokenBased')
      const joinedAgain = [await follow(guest), await page(guest)]
      await open(guest.page, id)
      const on = [
        ...joinedAgain,
        (await live(guest.page, id).catch(String)).permissionsLevel,
      ]
      check(
        `${kind}: sharing on again gives view access only`,
        on.join() === '200,200,readOnly',
        on
      )

      if (kind === 'view link') {
        await step(owner.page, 'roles', async () => {
          const role = async privilegeLevel =>
            (
              await api(
                owner,
                'PUT',
                `/project/${id}/users/${people.invited}`,
                { privilegeLevel }
              )
            ).status
          const down = await role('readOnly')
          await open(invited.page, id)
          check(
            'changing the role to viewer takes writing away',
            down === 204 && !(await canWrite(invited)),
            down
          )
          const refused = await live(invited.page, id, things.main, [
            { i: 'ZZZ', p: 0 },
          ])
          check(
            'also over the live connection',
            refused.refused &&
              !(await live(owner.page, id, things.main)).text.includes('ZZZ'),
            refused.refused
          )
          const stay = await api(
            invited,
            'POST',
            `/${tokens.readAndWrite}/grant`,
            { confirmedByUser: true }
          )
          const level = (await live(invited.page, id)).permissionsLevel
          check(
            'an invited viewer gets no more from the old edit link',
            level === 'readOnly',
            `${stay.status} ${level}`
          )
          const back = await api(
            owner,
            'DELETE',
            `/project/${id}/invite/${things.invite}`
          )
          const gone = await api(
            owner,
            'DELETE',
            `/project/${id}/users/${people.invited}`
          )
          check(
            'taking an invitation back and removing somebody work',
            back.status === 204 && gone.status === 204,
            `${back.status} ${gone.status}`
          )
        })
      }
    }
  }
)
