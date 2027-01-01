/** A picture of one point */
export const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

type Extra = Record<string, unknown>
export const markdown = (source: string, extra: Extra = {}) => ({
  cell_type: 'markdown',
  metadata: {},
  // both forms are in use
  source: source.split(/(?<=\n)/),
  ...extra,
})
export const code = (
  source: string,
  outputs: Extra[] = [],
  metadata: Extra = {}
) => ({
  cell_type: 'code',
  execution_count: 1,
  metadata,
  source,
  outputs,
})
export const printed = (text: string, name = 'stdout') => ({
  output_type: 'stream',
  name,
  text,
})
export const shown = (data: Extra) => ({
  output_type: 'execute_result',
  execution_count: 1,
  metadata: {},
  data,
})
export const notebook = (cells: Extra[], language = 'python') =>
  JSON.stringify({
    cells,
    metadata: { language_info: { name: language } },
    nbformat: 4,
    nbformat_minor: 5,
  })

/** What pandas writes for a small table */
export const FRAME = `<div>
<style scoped>.dataframe tbody tr th { vertical-align: top; }</style>
<table border="1" class="dataframe">
  <thead><tr style="text-align: right;"><th></th><th>rain_mm</th><th>trend</th><th>type</th></tr></thead>
  <tbody>
    <tr><th>0</th><td>1100.5</td><td>-0.25</td><td>wet &amp; windy</td></tr>
    <tr><th>1</th><td>NaN</td><td>1.5e-05</td><td>100% dry</td></tr>
  </tbody>
</table>
<p>500 rows × 3 columns</p>
</div>`

/** Columns in two levels, and the names of the rows in a line of their own */
export const LEVELS = `<table class="dataframe"><thead>
<tr><th></th><th colspan="2">marks</th><th>age</th></tr>
<tr><th></th><th>mean</th><th>std</th><th>mean</th></tr>
<tr><th>branch</th><th></th><th></th><th></th></tr>
</thead><tbody>
<tr><th>CSE</th><td>71.5</td><td>3</td><td>18</td></tr>
</tbody></table>`

export const REPORT = notebook([
  markdown('# Rain in Mandi\n\nData of 50% & more, $x_1$.'),
  code('%matplotlib inline\nimport pandas as pd  # tables'),
  markdown('## Data'),
  code('df.head()', [shown({ 'text/html': FRAME, 'text/plain': 'no' })]),
  code("plt.plot(x, 'r')", [
    printed('warning!', 'stderr'),
    shown({ 'image/png': PNG, 'text/plain': '<Figure size 1x1>' }),
  ]),
])

/** Version 3, as IPython 1 and 2 wrote it */
export const OLD = JSON.stringify({
  metadata: { name: 'lab' },
  nbformat: 3,
  worksheets: [
    {
      cells: [
        { cell_type: 'heading', level: 2, metadata: {}, source: ['Part 1'] },
        {
          cell_type: 'code',
          input: ['print "hello"\n', 'x'],
          metadata: {},
          outputs: [
            { output_type: 'stream', stream: 'stdout', text: ['hel', 'lo\n'] },
            { output_type: 'pyout', text: ['[1, 2]'] },
            { output_type: 'display_data', png: PNG, text: ['<Figure>'] },
            { output_type: 'pyerr', ename: 'NameError', evalue: 'no y' },
          ],
        },
      ],
    },
  ],
})
