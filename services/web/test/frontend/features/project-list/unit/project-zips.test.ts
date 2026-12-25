import { expect } from 'chai'
import {
  extractProjectZip,
  findExistingProjects,
  readProjectZips,
} from '../../../../../frontend/js/features/project-list/util/project-zips'
import { readUploadBytes } from '@/shared/utils/upload-transport'
import { Project } from '../../../../../types/project/dashboard/api'
import { buildZip, projectZip, zipFile } from '../helpers/multi-project-zip'

async function extractedBytes(file: File, index: number) {
  const zips = await readProjectZips(file)
  return Buffer.from(
    await readUploadBytes(await extractProjectZip(file, zips![index]))
  )
}

describe('project zips', function () {
  it('finds one zip per project, keeping duplicate and non-English names', async function () {
    const file = zipFile(
      await buildZip([
        { name: 'Thesis.zip', content: await projectZip('one') },
        { name: 'Thesis.zip', content: await projectZip('two') },
        { name: 'शोध v1..2.zip', content: await projectZip('three') },
      ])
    )

    const zips = await readProjectZips(file)

    expect(zips!.map(zip => zip.name)).to.deep.equal([
      'Thesis',
      'Thesis',
      'शोध v1..2',
    ])
  })

  it('finds the projects after the download was packed again', async function () {
    const file = zipFile(
      await buildZip([
        { name: 'Projects (2 items)/Thesis.zip', content: await projectZip() },
        { name: 'Projects (2 items)/Paper.zip', content: await projectZip() },
        { name: 'Projects (2 items)/.DS_Store', content: 'x' },
        { name: '__MACOSX/Projects (2 items)/._Thesis.zip', content: 'x' },
      ])
    )

    const zips = await readProjectZips(file)

    expect(zips!.map(zip => zip.name)).to.deep.equal(['Thesis', 'Paper'])
    expect((await extractedBytes(file, 1)).length).to.be.above(0)
  })

  it('passes over the note about a project that was not downloaded', async function () {
    const file = zipFile(
      await buildZip([
        { name: 'Thesis.zip', content: await projectZip() },
        { name: 'Paper - not downloaded.txt', content: 'Sorry' },
      ])
    )

    const zips = await readProjectZips(file)

    expect(zips!.map(zip => zip.name)).to.deep.equal(['Thesis'])
  })

  it('leaves a project alone that has zips in several folders', async function () {
    const file = zipFile(
      await buildZip([
        { name: 'data/a.zip', content: await projectZip() },
        { name: 'code/b.zip', content: await projectZip() },
      ])
    )

    expect(await readProjectZips(file)).to.equal(null)
  })

  it('leaves zips nested deeper than one folder or with backslashes alone', async function () {
    const nested = zipFile(
      await buildZip([
        { name: 'Projects/Thesis.zip', content: await projectZip() },
        { name: 'Projects/sub/Paper.zip', content: await projectZip() },
      ])
    )
    expect(await readProjectZips(nested)).to.equal(null)

    const backslashed = await buildZip([
      { name: 'Projects_Thesis.zip', content: await projectZip() },
    ])
    const withBackslash = Buffer.from(
      backslashed
        .toString('latin1')
        .replaceAll('Projects_Thesis', 'Projects\\Thesis'),
      'latin1'
    )
    expect(await readProjectZips(zipFile(withBackslash))).to.equal(null)
  })

  it('accepts a folder name starting with two dots and ignores uppercase OS junk', async function () {
    const file = zipFile(
      await buildZip([
        { name: '..backup/Thesis.zip', content: await projectZip() },
        { name: '..backup/THUMBS.DB', content: 'x' },
        { name: '..backup/Desktop.ini', content: 'x' },
      ])
    )

    const zips = await readProjectZips(file)
    expect(zips!.map(zip => zip.name)).to.deep.equal(['Thesis'])
  })

  it('extracts each project zip byte for byte', async function () {
    const inner = [await projectZip('one'), await projectZip('two')]
    const entries = inner.map(content => ({ name: 'Thesis.zip', content }))

    for (const options of [{}, { store: true }]) {
      const file = zipFile(await buildZip(entries, options))
      expect((await extractedBytes(file, 0)).equals(inner[0])).to.equal(true)
      expect((await extractedBytes(file, 1)).equals(inner[1])).to.equal(true)
    }
  })

  it('leaves an ordinary project alone, even one that holds a .zip', async function () {
    const file = zipFile(
      await buildZip([
        { name: 'data.zip', content: await projectZip() },
        { name: 'main.tex', content: 'Hello' },
      ])
    )

    expect(await readProjectZips(file)).to.equal(null)
  })

  it('leaves an empty zip and a file that is not a zip alone', async function () {
    expect(await readProjectZips(zipFile(await buildZip([])))).to.equal(null)
    expect(
      await readProjectZips(zipFile(Buffer.from('not a zip file at all')))
    ).to.equal(null)
  })

  it('refuses to extract an entry whose name is a path', async function () {
    const content = await buildZip([
      { name: 'xx_evil.zip', content: await projectZip() },
    ])
    // archiver cleans names, so write the path into the finished file
    const evil = Buffer.from(
      content.toString('latin1').replaceAll('xx_evil', '../evil'),
      'latin1'
    )

    let error
    await extractedBytes(zipFile(evil), 0).catch(err => {
      error = err
    })
    expect(error).to.be.instanceOf(Error)
  })

  it('stops when an entry unpacks to more than its stated size', async function () {
    const content = await buildZip([
      { name: 'bomb.zip', content: Buffer.alloc(5_000_000) },
    ])
    const directory = content.lastIndexOf(Buffer.from('PK\x01\x02', 'latin1'))
    content.writeUInt32LE(1000, directory + 24)

    let error
    await extractedBytes(zipFile(content), 0).catch(err => {
      error = err
    })
    expect(error).to.be.instanceOf(Error)
  })

  describe('findExistingProjects', function () {
    const zip = (name: string) => ({
      name,
      size: 1,
      compressedSize: 1,
      method: 0,
      headerOffset: 0,
    })
    const project = (name: string, state = {}) =>
      ({ id: name, name, archived: false, trashed: false, ...state }) as Project
    const found = (names: string[], projects: Project[]) =>
      findExistingProjects(names.map(zip), projects).map(match => !!match)

    it('finds projects with the same name, for each zip of that name', function () {
      expect(
        found(
          ['Thesis', 'Thesis', 'thesis', 'Thesis (1)', 'Paper'],
          [project('Slides'), project('Thesis')]
        )
      ).to.deep.equal([true, true, false, false, false])
    })

    it('counts archived projects, but not those in the trash', function () {
      expect(
        found(
          ['Archived', 'Trashed'],
          [
            project('Archived', { archived: true }),
            project('Trashed', { trashed: true }),
          ]
        )
      ).to.deep.equal([true, false])
    })

    it('compares names as the app stores them', function () {
      expect(
        found(
          [' Lab report ', 'Re\u0301sume\u0301', 'शोध\u200b', 'x'.repeat(160)],
          [
            project('Lab report'),
            project('R\u00e9sum\u00e9'),
            project('शोध'),
            project('x'.repeat(150)),
          ]
        )
      ).to.deep.equal([true, true, true, true])
    })
  })
})
