-- Reads a LaTeX project for the Word, web page and Markdown downloads.
--
-- Pandoc's own LaTeX reader does nearly all of the work. This adds what a
-- report or a paper needs and the reader leaves out:
--   - equation numbers, and the references to them (a labelled equation came
--     out as TeX code in Word),
--   - "Figure 1:" and "Table 1:" in captions, which the text refers to,
--   - drawings (TikZ and the packages built on it), as pictures,
--   - PDF and EPS figures as pictures, as Word and browsers show neither,
--   - a heading over the references, and numbers for a list typed by hand.
--
-- ConversionManager.js runs it in the sandbox: no network, and no files other
-- than the project's.

local DRAWINGS = { tikzpicture = true, circuitikz = true, tikzcd = true, forest = true,
  partoforiginal = true } -- part of a page of a PDF that is made a Word file
local VERBATIM = { verbatim = true, ['verbatim*'] = true, Verbatim = true,
  ['Verbatim*'] = true, BVerbatim = true, ['BVerbatim*'] = true,
  LVerbatim = true, ['LVerbatim*'] = true, SaveVerbatim = true,
  lstlisting = true, minted = true, comment = true, filecontents = true,
  ['filecontents*'] = true }
local TO_VERBATIM = { ['Verbatim*'] = true, BVerbatim = true, ['BVerbatim*'] = true,
  LVerbatim = true, ['LVerbatim*'] = true }
local INLINE_MARKS = '!|=+/:;,.-?'
local PICTURE_DPI = 200
-- Paragraphs that mark a place in the text until it has been read
local APPENDIX, REFERENCES = 'XXAPPENDIXXX', 'XXREFERENCESXX'
local RULED = 'XXRULEDTABLEXX' -- in the first cell of a table with lines
local MARK_APPENDIX = '\n\n' .. APPENDIX .. '\n\n'
local MARK_REFERENCES = '\n\n' .. REFERENCES .. '\n\n'
local DRAWING_SECONDS = 25 -- for all of them, of the 60 that an export has
local WORD_TEXT_WIDTH_INCHES = 6 -- of pandoc's own page

local function writes(ending)
  return tostring(PANDOC_STATE.output_file or ''):match('%.' .. ending .. '$') ~= nil
end

-- ---------------------------------------------------------------- the source

local function read_file(path)
  local file = io.open(path, 'rb')
  if not file then return nil end
  local text = file:read('a')
  file:close()
  return text
end

local function find_source(name)
  name = name:gsub('^"(.*)"$', '%1')
  local directories = pandoc.List({ '.' })
  directories:extend(PANDOC_STATE.resource_path or {})
  for _, directory in ipairs(directories) do
    for _, ending in ipairs({ '.tex', '' }) do
      local text = read_file(directory .. '/' .. name .. ending)
      if text then return text end
    end
  end
end

-- Where the code argument of \lstinline or \mintinline begins in `text` at `p`.
local function inline_code_at(text, p)
  return text:match('^\\lstinline%f[%A][ \t]*%b[][ \t]*()', p)
    or text:match('^\\lstinline%f[%A][ \t]*()', p)
    or text:match('^\\mintinline%f[%A][ \t]*%b[][ \t]*%b{}[ \t]*()', p)
    or text:match('^\\mintinline%f[%A][ \t]*%b{}[ \t]*()', p)
end

local function inline_end(text, p)
  local at, mark = text:match('^\\verb%*?()([^%a%s])', p)
  if mark then return text:find(mark, at + 1, true) end
  at = inline_code_at(text, p)
  if not at then return nil end
  if text:sub(at, at) == '{' then
    local _, stop = text:find('^%b{}', at)
    return stop
  end
  mark = text:match('^([^%a%s%[{])', at)
  return mark and text:find(mark, at + 1, true)
end

-- Rewrite verbatim pieces that pandoc's LaTeX reader misreads, keeping line ends.
local function for_pandoc(text)
  local name, after_open = text:match('^\\begin%s*{([%a*]+)}()')
  if name and TO_VERBATIM[name] then
    local opt_end = text:match('^[ \t]*%b[]()', after_open)
    local kept_lines = text:sub(1, (opt_end or after_open) - 1):gsub('[^\n]', '')
    local close_len = #('\\end{' .. name .. '}')
    return '\\begin{verbatim}' .. kept_lines .. text:sub(opt_end or after_open, -close_len - 1) .. '\\end{verbatim}'
  end
  local at = inline_code_at(text, 1)
  if at and text:sub(at, at) == '{' then
    local body = text:sub(at + 1, -2)
    if body:find('[{}]') then
      for i = 1, #INLINE_MARKS do
        local mark = INLINE_MARKS:sub(i, i)
        if not body:find(mark, 1, true) then
          return text:sub(1, at - 1) .. mark .. body .. mark
        end
      end
    end
  end
  return text
end

-- Split TeX into parts that may be changed and parts that are shown as typed.
-- Comments are dropped.
local function parts_of(text)
  local parts, at, from = pandoc.List(), 1, 1
  local function tex(to)
    if to >= from then parts:insert({ tex = text:sub(from, to) }) end
  end
  while true do
    local p = text:find('[\\%%]', at)
    if not p then break end
    if text:sub(p, p) == '%' then
      tex(p - 1)
      -- as TeX does: the rest of the line, its end and the next line's indent
      local _, stop = text:find('^[^\n]*\n[ \t]*', p)
      if stop and text:sub(stop + 1, stop + 1) == '\n' then
        stop = text:find('\n', p) - 1 -- an empty line after it ends the paragraph
      end
      at = (stop or #text) + 1
      from = at
    else
      local name = text:match('^\\begin%s*{([%a*]+)}', p)
      local stop
      if name and VERBATIM[name] then
        _, stop = text:find('\\end{' .. name .. '}', p, true)
      else
        stop = inline_end(text, p)
      end
      if stop then
        tex(p - 1)
        parts:insert({ verbatim = text:sub(p, stop) })
        at = stop + 1
        from = at
      else
        at = p + 2 -- also steps over \% and \\
      end
    end
  end
  tex(#text)
  return parts
end

-- One list of parts for the whole project, with \input and \include put in
-- place. A file that is not there is left for pandoc to report.
local function load(text, depth)
  local all = pandoc.List()
  for _, part in ipairs(parts_of(text)) do
    if part.verbatim then
      all:insert(part)
    else
      local at = 1
      -- TeX's own way to write it, without braces
      part.tex = part.tex:gsub('\\input%s+([^%s{}\\]+)', '\\input{%1}')
      while true do
        local from, to, command, name = part.tex:find('\\(%a+)%s*{([^{}\\]+)}', at)
        if not from then break end
        local included = (command == 'input' or command == 'include')
          and depth < 20 and find_source(name)
        if included then
          all:insert({ tex = part.tex:sub(at, from - 1) })
          all:extend(load(included, depth + 1))
        else
          all:insert({ tex = part.tex:sub(at, to) })
        end
        at = to + 1
      end
      all:insert({ tex = part.tex:sub(at) })
    end
  end
  return all
end

local function join(parts)
  -- neighbours are put together, so that nothing is cut where a part ends
  local joined = pandoc.List()
  for _, part in ipairs(parts) do
    local last = joined[#joined]
    if part.tex and last and last.tex then
      last.tex[#last.tex + 1] = part.tex
    elseif part.tex then
      joined:insert({ tex = { part.tex } })
    else
      joined:insert(part)
    end
  end
  for _, part in ipairs(joined) do
    if part.tex then part.tex = table.concat(part.tex) end
  end
  return joined
end

local function text_of(parts, transform)
  local text = {}
  for i, part in ipairs(parts) do
    text[i] = part.tex or (transform and transform(part.verbatim) or part.verbatim)
  end
  return table.concat(text)
end

-- The end of the environment that begins at `from`, with those of the same
-- name inside it counted.
local function end_of_environment(text, name, from)
  local open, close = '\\begin{' .. name .. '}', '\\end{' .. name .. '}'
  local depth, at = 1, from + #open
  while depth > 0 do
    local next_open = text:find(open, at, true)
    local next_close = text:find(close, at, true)
    if not next_close then return nil end
    if next_open and next_open < next_close then
      depth, at = depth + 1, next_open + #open
    else
      depth, at = depth - 1, next_close + #close
    end
  end
  return at - 1
end

-- Replace \name[options]{argument}. `with` gets the two, or nil for one that is
-- not there, and gives the new text.
local function replace_command(tex, name, takes_argument, with)
  local out, at = {}, 1
  while true do
    local from, to = tex:find('\\' .. name .. '%f[%A]', at)
    if not from then break end
    local options = tex:match('^%s*%b[]', to + 1)
    if options then to = to + #options end
    local argument = takes_argument and tex:match('^%s*%b{}', to + 1)
    if argument then to = to + #argument end
    out[#out + 1] = tex:sub(at, from - 1)
    if takes_argument and not argument then
      out[#out + 1] = tex:sub(from, to)
    else
      out[#out + 1] = with(options and options:match('%[(.*)%]'), argument and argument:match('{(.*)}'))
    end
    at = to + 1
  end
  out[#out + 1] = tex:sub(at)
  return table.concat(out)
end

-- Commands that only place or frame what is in their last argument, with the
-- number of arguments before it. Pandoc leaves out the whole of them, and a
-- wide table is nearly always inside \resizebox.
local WRAPPERS = { resizebox = 2, scalebox = 1, rotatebox = 1, raisebox = 1,
  makebox = 0, framebox = 0, fbox = 0, reflectbox = 0, adjustbox = 1 }

local function unwrap(tex)
  local out, at = {}, 1
  while true do
    local from, to, name = tex:find('\\(%a+)%*?', at)
    if not from then break end
    local before = WRAPPERS[name]
    local stop, content = to, nil
    for _ = 0, before or -1 do
      local options = tex:match('^%s*%b[]', stop + 1)
      while options do
        stop = stop + #options
        options = tex:match('^%s*%b[]', stop + 1)
      end
      content = tex:match('^%s*%b{}', stop + 1)
      if not content then break end
      stop = stop + #content
    end
    if before and content then
      out[#out + 1] = tex:sub(at, from - 1)
      out[#out + 1] = unwrap(content:match('{(.*)}'))
      at = stop + 1
    else
      out[#out + 1] = tex:sub(at, to)
      at = to + 1
    end
  end
  out[#out + 1] = tex:sub(at)
  return table.concat(out)
end

-- Floats of other packages, as the ones pandoc knows
local FLOATS = { wrapfigure = 'figure', wraptable = 'table', sidewaystable = 'table',
  sidewaysfigure = 'figure', SCfigure = 'figure' }

local function simple_floats(tex)
  tex = tex:gsub('\\begin{(%a+)}%s*%[?[^%[%]{}\n]*%]?%s*%b{}%s*%[?[^%[%]{}\n]*%]?%s*%b{}', function(name)
    return name:find('^wrap') and FLOATS[name] and '\\begin{' .. FLOATS[name] .. '}' or nil
  end)
  tex = tex:gsub('\\(%a+){(%a+)}', function(command, name)
    if (command == 'begin' or command == 'end') and FLOATS[name] then
      return '\\' .. command .. '{' .. FLOATS[name] .. '}'
    end
  end)
  tex = tex:gsub('\\begin{adjustbox}%s*%b{}', ''):gsub('\\end{adjustbox}', '')
  tex = tex:gsub('\\captionof%s*{(%a+)}%s*(%b{})(%s*\\label%s*%b{})', '\\begin{%1}\\caption%2%3\\end{%1}')
    :gsub('\\captionof%s*{(%a+)}%s*(%b{})', '\\begin{%1}\\caption%2\\end{%1}')
  return tex
end

-- After a command that it does not know, pandoc takes a number for an argument
-- and leaves it out: '\noindent 15 people' would lose the 15. These commands
-- have no argument, and an empty group after them says so.
local ALONE = {}
for name in ([[
  noindent indent centering raggedright raggedleft Centering RaggedRight RaggedLeft justifying arraybackslash
  onehalfspacing doublespacing singlespacing selectfont normalfont mdseries upshape rmfamily sffamily ttfamily rm sf tt sc up
  newpage clearpage cleardoublepage pagebreak nopagebreak linebreak nolinebreak allowbreak break nobreak goodbreak filbreak
  newcolumn columnbreak onecolumn twocolumn balance FloatBarrier allowdisplaybreaks flushbottom raggedbottom samepage obeylines
  smallskip medskip bigskip addlinespace quad qquad enspace enskip thinspace negthinspace space hrulefill dotfill
  leavevmode null protect relax unskip ignorespaces phantomsection begingroup endgroup bgroup egroup sloppy fussy
  frenchspacing nonfrenchspacing boldmath unboldmath displaystyle maketitle tableofcontents listoffigures listoftables printindex
  frontmatter mainmatter backmatter linenumbers nolinenumbers LaTeXe checkmark degree texteuro texttrademark
  textellipsis textendash textemdash textbar dag ddag lbrack rbrack
]]):gmatch('%a+') do ALONE[name] = true end

local function keep_numbers(tex)
  local function close(name, options, space, number)
    return ALONE[name] and '\\' .. name .. options .. '{}' .. space .. number or nil
  end
  return (tex:gsub('\\(%a+)(%*?)(%s*)([%d.%-])', close):gsub('\\(%a+)(%s*%[[^%[%]\n]*%])(%s*)([%d.%-])', close))
end

-- How the text of a column is set does not reach the Word file, and pandoc
-- loses text that comes after it: a number, or a cell over several rows.
local SIDES = { centering = '', raggedright = '', raggedleft = '', Centering = '', RaggedRight = '', RaggedLeft = '',
  arraybackslash = '' }

local function without_sides(columns)
  columns = columns:gsub('>%s*(%b{})', function(before)
    before = before:gsub('\\(%a+)%s*', SIDES)
    return before:find('^{%s*}$') and '' or '>' .. before
  end)
  return columns
end

local function simple_cells(tex)
  tex = tex:gsub('(\\multicolumn%s*%b{}%s*)(%b{})', function(start, columns) return start .. without_sides(columns) end)
  -- pandoc prints the 2-3 of \cline{2-3} and \cmidrule(lr){2-3} as text in the table
  tex = tex:gsub('(\\cmidrule)%s*%b[]', '%1'):gsub('(\\cmidrule)%s*%b()', '%1')
  tex = tex:gsub('\\cmidrule%s*%b{}', ''):gsub('\\cline%s*%b{}', '')
  for name in pairs(SIDES) do
    tex = tex:gsub('\\' .. name .. '%s*(\\multi%a+%s*%b{})', '%1')
  end
  return tex
end

-- Pandoc does not see a table whose columns it does not know: those of siunitx,
-- which line up decimal points, and those that the project defines itself.
local function simple_columns(tex, own)
  tex = tex:gsub('\\makecell%s*%[?%a*%]?%s*(%b{})', function(cell)
    return cell:sub(2, -2):gsub('\\\\', ' ')
  end)
  tex = simple_cells(tex)
  return (tex:gsub('(\\begin{(%a+)}%s*%[?%a*%]?%s*)(%b{})', function(start, name, columns)
    if name ~= 'tabular' and name ~= 'longtable' then return nil end
    columns = without_sides(columns)
    local out, at = {}, 2
    while at < #columns do
      local letter = columns:sub(at, at)
      local step = columns:match('^S%s*%b[]', at) or columns:match('^S', at)
      if own[letter] then
        step = letter
        for _ = 1, own[letter] do
          step = step .. (columns:match('^%s*%b{}', at + #step) or '')
        end
        out[#out + 1] = 'l'
      elseif step then
        out[#out + 1] = 'r'
      else
        step = columns:match('^%b{}', at) or letter
        out[#out + 1] = step
      end
      at = at + #step
    end
    return start .. '{' .. table.concat(out) .. '}'
  end))
end

-- ------------------------------------------------------------------ pictures

local function run(command, arguments)
  return (pcall(pandoc.pipe, command, arguments, ''))
end

local function to_png(input, output, crop)
  return run('gs', { '-q', '-dSAFER', '-dBATCH', '-dNOPAUSE', '-sDEVICE=png16m',
    '-r' .. PICTURE_DPI, '-dTextAlphaBits=4', '-dGraphicsAlphaBits=4', crop,
    '-sOutputFile=' .. output, input })
end

-- Typeset all drawings in one run, each on a page of its own.
local function draw(preamble, drawings)
  local pictures = {}
  if #drawings == 0 then return pictures end
  -- caches of drawings need a second run or a shell
  preamble = preamble:gsub('\\tikzexternalize%s*%b[]', ''):gsub('\\tikzexternalize%f[%A]', '')
    :gsub('\\usepackage%s*%b[]%s*{memoize}', ''):gsub('\\usepackage%s*{memoize}', '')
    :gsub('\\mmz%a*%s*%b{}', '')
  local body = { preamble, '\\usepackage[active,tightpage]{preview}\n\\begin{document}\n' }
  for _, drawing in ipairs(drawings) do
    body[#body + 1] = '\\begin{preview}' .. drawing .. '\\end{preview}\n\\clearpage\n'
  end
  body[#body + 1] = '\\end{document}\n'
  local engine = 'pdflatex'
  if preamble:find('fontspec', 1, true) or preamble:find('polyglossia', 1, true)
    or preamble:find('unicode-math', 1, true) then
    engine = 'xelatex'
  end
  pandoc.system.with_temporary_directory('.', 'drawings', function(directory)
    local source = io.open(directory .. '/drawings.tex', 'wb')
    source:write(table.concat(body))
    source:close()
    -- an error in one drawing still gives the others, and one that never ends
    -- does not take the rest of the document with it
    run('sh', { '-c', 'ulimit -t ' .. DRAWING_SECONDS .. '; exec "$@"', 'sh', engine,
      '-interaction=batchmode', '-no-shell-escape',
      '-output-directory=' .. directory, directory .. '/drawings.tex' })
    if not read_file(directory .. '/drawings.pdf') then return end
    to_png(directory .. '/drawings.pdf', directory .. '/drawing-%d.png', '-dUseCropBox')
    if read_file(directory .. '/drawing-' .. (#drawings + 1) .. '.png') then
      return -- not one page for each: which is which is not known
    end
    for i = 1, #drawings do
      pictures[i] = read_file(directory .. '/drawing-' .. i .. '.png')
    end
  end)
  return pictures
end

-- The name of a picture as LaTeX finds it: with the ending that was left out,
-- and in the folders of \graphicspath. Pandoc does this for some and not others.
local ENDINGS = { '', '.pdf', '.png', '.jpg', '.jpeg', '.eps', '.PDF', '.PNG', '.JPG', '.JPEG', '.EPS' }

local function find_picture(name, folders)
  if name:find('^%a+:') then return name end
  local directories = pandoc.List({ '.' })
  directories:extend(PANDOC_STATE.resource_path or {})
  for _, folder in ipairs(folders) do
    for _, ending in ipairs(ENDINGS) do
      for _, directory in ipairs(directories) do
        local file = io.open(directory .. '/' .. folder .. name .. ending, 'rb')
        local readable = file and file:read(1)
        if file then file:close() end
        if readable then return folder .. name .. ending end
      end
    end
  end
  return name
end

local converted = {}

-- Word has no widths in percent; pandoc would use the picture's own size.
local function size_for_word(image)
  local percent = tonumber((image.attributes.width or ''):match('^([%d.]+)%%$'))
  if percent and writes('docx') then
    image.attributes.width = string.format('%.2fin', percent / 100 * WORD_TEXT_WIDTH_INCHES)
  end
  return image
end

local function show_as_picture(image)
  local ending = image.src:lower():match('%.(%a+)$')
  if ending ~= 'pdf' and ending ~= 'eps' and ending ~= 'ps' then return nil end
  if converted[image.src] == nil then
    converted[image.src] = false
    local found, _, contents = pcall(pandoc.mediabag.fetch, image.src)
    if not found or not contents then return nil end -- pandoc reports it
    pandoc.system.with_temporary_directory('.', 'figure', function(directory)
      local file = io.open(directory .. '/figure', 'wb')
      file:write(contents)
      file:close()
      if to_png(directory .. '/figure', directory .. '/figure-%d.png',
          ending == 'pdf' and '-dUseCropBox' or '-dEPSCrop') then
        local png = read_file(directory .. '/figure-1.png')
        if png then
          local name = image.src:gsub('^[./]+', ''):gsub('[^%w%-_.\128-\255]', '-') .. '.png'
          pandoc.mediabag.insert(name, 'image/png', png)
          converted[image.src] = name
        end
      end
    end)
  end
  if converted[image.src] then
    image.src = converted[image.src]
    return image
  end
end

-- ----------------------------------------------------------------- equations

local NUMBERED = { equation = true, align = true, gather = true, multline = true,
  eqnarray = true, alignat = true, flalign = true }

-- Split at the \\ of this environment, not at those of a matrix inside it.
local function rows_of(body)
  local rows, depth, from, at = {}, 0, 1, 1
  while at <= #body do
    local char = body:sub(at, at)
    if char == '\\' then
      if body:find('^\\begin%s*{', at) then
        depth, at = depth + 1, at + 6
      elseif body:find('^\\end%s*{', at) then
        depth, at = depth - 1, at + 4
      elseif body:find('^\\\\', at) and depth == 0 then
        local _, stop = body:find('^\\\\%*?%s*%[%-?[%d.]+%s*%a+%]', at)
        stop = stop or select(2, body:find('^\\\\%*?', at))
        rows[#rows + 1] = { body:sub(from, at - 1), body:sub(at, stop) }
        at = stop + 1
        from = at
      else
        at = at + 2
      end
    else
      if char == '{' then depth = depth + 1 elseif char == '}' then depth = depth - 1 end
      at = at + 1
    end
  end
  rows[#rows + 1] = { body:sub(from), '' }
  return rows
end

-- `next_number` is asked for a number once for each numbered row.
local function number_equation(text, next_number, labels)
  local function finish(row, numbered)
    local tag = row:match('\\tag%*?%s*(%b{})')
    local silent = row:find('\\nonumber', 1, true) or row:find('\\notag', 1, true)
    local names = {}
    row = row:gsub('%s*\\label%s*(%b{})', function(name)
      names[#names + 1] = name:sub(2, -2)
      return ''
    end)
    row = row:gsub('%s*\\tag%*?%s*%b{}', ''):gsub('%s*\\nonumber%f[%A]', ''):gsub('%s*\\notag%f[%A]', '')
    local number = tag and tag:sub(2, -2)
      or (numbered and not silent and row:find('%S') and next_number()) or nil
    for _, name in ipairs(names) do labels[name] = number or '' end
    if number then
      local start, trailing = row:match('^(.-)(%s*)$')
      row = start .. ' \\qquad (' .. number .. ')' .. trailing
    end
    return row
  end

  local open, name, star, arguments, body, close =
    text:match('^(%s*\\begin{(%a+)(%*?)})(%s*)(.*)(\\end{%a+%*?}%s*)$')
  if not name or not NUMBERED[name] then return (finish(text, false)) end
  if name == 'alignat' then
    arguments, body = (arguments .. body):match('^(%s*%b{})(.*)$')
  end
  if star == '' and (name == 'equation' or name == 'multline') then
    return open .. arguments .. finish(body, true) .. close
  end
  local rows = rows_of(body)
  for i, row in ipairs(rows) do rows[i] = finish(row[1], star == '') .. row[2] end
  return open .. arguments .. table.concat(rows) .. close
end

-- ------------------------------------------------------------------- numbers

-- \rm, \bf and the like change the rest of their group. pandoc cannot read
-- them in a formula, only \mathrm{...}.
local NEW_FONTS = { rm = 'mathrm', bf = 'mathbf', it = 'mathit', sf = 'mathsf', tt = 'mathtt', cal = 'mathcal' }

local function with_new_fonts(tex)
  tex = tex:gsub('(\\?%a*)(%b{})', function(command, group)
    if command:find('^\\text') or command:find('^\\[mh]box') then return nil end
    return command .. '{' .. with_new_fonts(group:sub(2, -2)) .. '}'
  end)
  local from = 1
  while true do
    local first, last, name = tex:find('\\(%a*)%s*', from)
    if not first then return tex end
    -- A control symbol uses the next character, including the slash in \\.
    from = name == '' and first + 2 or last + 1
    if NEW_FONTS[name] then
      local ending, depth = from, 0
      while ending <= #tex do
        local char = tex:sub(ending, ending)
        if char == '\\' then
          local _, stop, command = tex:find('^\\(%a+)', ending)
          if command == 'begin' or command == 'left' then
            depth = depth + 1
          elseif command == 'end' or command == 'right' then
            if depth == 0 then break end
            depth = depth - 1
          elseif depth == 0 and (NEW_FONTS[command] or tex:sub(ending + 1, ending + 1) == '\\') then
            break
          end
          ending = stop or ending + 1
        elseif char == '{' then
          depth = depth + 1
        elseif char == '}' then
          if depth == 0 then break end
          depth = depth - 1
        elseif char == '&' and depth == 0 then
          break
        end
        ending = ending + 1
      end
      local open = '\\' .. NEW_FONTS[name] .. '{'
      tex = tex:sub(1, first - 1) .. open .. tex:sub(from, ending - 1):gsub('^{}', '') .. '}' .. tex:sub(ending)
      from = first + #open
    end
  end
end

local function add_numbers(doc, by_chapter, equations_by_section)
  local chapter, in_appendix = 0, false
  local levels = {}
  local count = { figure = 0, table = 0, equation = 0 }
  local labels, kinds, seen_ids = {}, {}, {}

  local function chapter_name()
    return in_appendix and string.char(64 + math.max(chapter, 1)) or tostring(chapter)
  end
  local function next_number(kind)
    count[kind] = count[kind] + 1
    if by_chapter or (kind == 'equation' and equations_by_section) then
      return chapter_name() .. '.' .. count[kind]
    end
    return tostring(count[kind])
  end
  local function name(id, kind, number)
    if id and id ~= '' then labels[id], kinds[id] = number, kind end
  end
  local function caption(element, kind, id)
    local blocks = element.caption.long
    if #blocks == 0 then return nil end
    local number = next_number(kind)
    name(id, kind, number)
    name(element.identifier, kind, number)
    pandoc.walk_block(pandoc.Div(blocks), { Span = function(span) name(span.identifier, kind, number) end })
    local first = blocks[1]
    if first.t == 'Para' or first.t == 'Plain' then
      local prefix = (kind == 'figure' and 'Figure ' or 'Table ') .. number .. ': '
      first.content:insert(1, pandoc.Str(prefix))
      blocks[1] = first
      element.caption.long = blocks
    end
    return number
  end
  local inner = { Math = function(math)
    if math.mathtype == 'DisplayMath' then
      local found = {}
      math.text = number_equation(math.text, function() return next_number('equation') end, found)
      for id, number in pairs(found) do name(id, 'equation', number) end
      return math
    end
  end }

  doc = doc:walk({
    traverse = 'topdown',
    Header = function(header)
      if header.identifier ~= '' then seen_ids[header.identifier] = true end
      kinds[header.identifier] = (by_chapter and header.level == 1) and 'chapter' or 'section'
      if header.level == 1 and not header.classes:includes('unnumbered') then
        chapter = chapter + 1
        if by_chapter then
          count = { figure = 0, table = 0, equation = 0 }
        elseif equations_by_section then
          count.equation = 0
        end
      end
      if not header.classes:includes('unnumbered') then
        if header.level > 1 then levels[header.level] = (levels[header.level] or 0) + 1 end
        for level = header.level + 1, 6 do levels[level] = 0 end
        local number = chapter_name()
        for level = 2, header.level do number = number .. '.' .. (levels[level] or 0) end
        header.attributes.number = number
        if header.identifier ~= '' then labels[header.identifier] = number end
        if writes('md') then header.content:insert(1, pandoc.Str(number .. ' ')) end
        return header, false
      end
    end,
    Span = function(span)
      if span.identifier ~= '' then seen_ids[span.identifier] = true end
    end,
    Para = function(para)
      if #para.content == 1 and para.content[1].t == 'Str' then
        if para.content[1].text == APPENDIX then
          chapter, in_appendix = 0, true
          return {}
        elseif para.content[1].text == REFERENCES then
          return pandoc.Div({}, { id = 'refs' })
        end
      end
      local found_any, ids = false, {}
      para:walk({ Span = function(span)
        if span.identifier ~= '' then seen_ids[span.identifier] = true end
      end })
      para = para:walk({ Math = function(math)
        if math.mathtype == 'DisplayMath' then
          found_any = true
          local found = {}
          math.text = number_equation(math.text, function() return next_number('equation') end, found)
          for id, number in pairs(found) do
            name(id, 'equation', number)
            if id ~= '' and not seen_ids[id] then
              seen_ids[id] = true
              ids[#ids + 1] = id
            end
          end
          return math
        end
      end })
      if not found_any then return nil end
      if writes('md') or #ids == 0 then return para, false end
      table.sort(ids)
      local block = para
      for _, id in ipairs(ids) do block = pandoc.Div({ block }, { id = id }) end
      return block, false
    end,
    Div = function(div)
      if div.identifier ~= '' then
        seen_ids[div.identifier] = true
        if #div.content == 1 and div.content[1].t == 'Table' then
          local inside = div.content[1]
          caption(inside, 'table', div.identifier)
          div.content[1] = inside:walk(inner)
          return div, false
        end
      end
    end,
    Table = function(element)
      if element.identifier ~= '' then seen_ids[element.identifier] = true end
      caption(element, 'table')
      return element:walk(inner), false
    end,
    Figure = function(figure)
      if figure.identifier ~= '' then seen_ids[figure.identifier] = true end
      local fig_num = caption(figure, 'figure')
      if fig_num then
        local sub = 0
        local body = pandoc.Div(figure.content):walk({
          Figure = function(subfig)
            if #subfig.caption.long == 0 then return nil end
            sub = sub + 1
            local letter = string.char(96 + sub)
            local sub_num = fig_num .. letter
            name(subfig.identifier, 'figure', sub_num)
            local blocks = subfig.caption.long
            pandoc.walk_block(pandoc.Div(blocks), {
              Span = function(span) name(span.identifier, 'figure', sub_num) end,
            })
            local first = blocks[1]
            if first.t == 'Para' or first.t == 'Plain' then
              first.content:insert(1, pandoc.Str('(' .. letter .. ') '))
              blocks[1] = first
              subfig.caption.long = blocks
            end
            return subfig
          end,
        })
        figure.content = body.content
      end
      return figure:walk(inner), false
    end,
    Math = inner.Math,
  })

  local words = { figure = 'Figure', table = 'Table', equation = 'Equation',
    section = 'Section', chapter = 'Chapter' }
  return doc:walk({ Link = function(link)
    local kind_of_reference = link.attributes['reference-type']
    local id = link.attributes['reference']
    if not kind_of_reference or not kinds[id] then return nil end
    local shown = labels[id] and pandoc.Inlines({ pandoc.Str(labels[id]) }) or link.content
    if kind_of_reference == 'eqref' then
      shown:insert(1, pandoc.Str('('))
      shown:insert(pandoc.Str(')'))
    elseif kind_of_reference:lower():find('label', 1, true) then
      shown:insert(1, pandoc.Str(words[kinds[id]] .. '\u{a0}'))
    end
    link.content = shown
    link.attributes = {}
    return link
  end })
end

-- ------------------------------------------------------------- ruled tables

-- Pandoc does not say that a table has lines, and Word then draws none. In a
-- PDF that is made a Word file, \ruledtable{lcr}{} in the first cell marks a table
-- with lines between all its cells, and says how its columns are set. Such a
-- table is written here as Word's own XML, with the lines.
local LINE = '<w:%s w:val="single" w:sz="4" w:space="0" w:color="auto"/>'
local LINES = '<w:tblBorders>'
for _, side in ipairs({ 'top', 'left', 'bottom', 'right', 'insideH', 'insideV' }) do
  LINES = LINES .. LINE:format(side)
end
LINES = LINES .. '</w:tblBorders>'

local function take_mark(element)
  local sides
  local without = element:walk({ Str = function(str)
    local found = str.text:match(RULED .. '(%l*)X')
    if not found then return nil end
    sides = found
    local rest = str.text:gsub(RULED .. '%l*X', '')
    return rest == '' and {} or pandoc.Str(rest)
  end })
  if not sides then return nil end
  for i, column in ipairs(without.colspecs) do
    local side = ({ c = 'AlignCenter', r = 'AlignRight' })[sides:sub(i, i)]
    if side then without.colspecs[i] = { side, column[2] } end
  end
  return without
end

local function with_lines(element)
  local alone = true -- pictures, links and notes are in other parts of the file
  local function outside() alone = false end
  element:walk({ Image = outside, Link = outside, Note = outside })
  if not alone then return element end
  local done, xml = pcall(function()
    local file = pandoc.write(pandoc.Pandoc({ element }), 'docx')
    for _, entry in ipairs(pandoc.zip.Archive(file).entries) do
      if entry.path == 'word/document.xml' then
        return entry:contents():match('<w:body>(.-)<w:sectPr')
      end
    end
  end)
  if not done or not xml then return element end
  local count
  xml, count = xml:gsub('(<w:tblPr>.-)(<w:tblL)', function(before, after) return before .. LINES .. after end, 1)
  return count == 1 and pandoc.RawBlock('openxml', xml) or element
end

local function draw_table_lines(doc)
  return doc:walk({ Table = function(element)
    local table_without = take_mark(element)
    if not table_without then return nil end
    return writes('docx') and with_lines(table_without) or table_without
  end })
end

-- ---------------------------------------------------------------- references

-- Pandoc writes (Lamport 1994) unless it is told otherwise. A project that
-- numbers its references keeps [1].
local function reference_style(text)
  local folder = pandoc.path.directory(PANDOC_SCRIPT_FILE)
  local by_citation = pandoc.path.join({ folder, 'numeric.csl' })
  local by_author = pandoc.path.join({ folder, 'numeric-sorted.csl' })
  local biblatex, options
  replace_command(text, 'usepackage', true, function(given, name)
    if name == 'biblatex' then biblatex, options = true, given or '' end
    return ''
  end)
  if biblatex then
    local style = options:match('%f[%a]style%s*=%s*{?([%w-]+)') or options:match('citestyle%s*=%s*{?([%w-]+)') or 'numeric'
    if not (style:find('^numeric') or style:find('^ieee') or style:find('^phys')) then return nil end
    return (options:find('sorting%s*=%s*{?none') or style:find('^ieee')) and by_citation or by_author
  end
  local style = text:match('\\bibliographystyle%s*{%s*([%w-]+)%s*}')
  if not style then return nil end
  if style:find('^unsrt') or style:lower():find('^ieee') or style:find('num') then
    return by_citation
  end
  local sorted = { plain = true, abbrv = true, acm = true, siam = true, splncs03 = true,
    splncs04 = true, amsplain = true, abbrvdin = true, plaindin = true }
  return sorted[style] and by_author or nil
end

-- ---------------------------------------------------------------- the reader

local function read_project(whole, options)
  local parts = join(load(whole, 0))

  local preamble = text_of(parts):match('^(.-)\\begin{document}') or ''
  local by_chapter = false
  for _, part in ipairs(parts) do
    if part.tex and part.tex:find('\\chapter%s*[%[{]') then by_chapter = true end
  end
  local equations_by_section =
    preamble:find('\\numberwithin%s*{equation}%s*{section}') ~= nil

  local own_columns = {}
  for letter, arguments in preamble:gmatch('\\newcolumntype%s*{(%a)}%s*(%[?%d?%]?)') do
    own_columns[letter] = tonumber(arguments:match('%d')) or 0
  end

  local drawings, bibliography = pandoc.List(), {}
  local in_text = preamble == ''
  for _, part in ipairs(parts) do
    if part.tex then
      local before = ''
      local tex = part.tex
      if not in_text then
        local start = tex:find('\\begin{document}', 1, true)
        if start then
          before, tex, in_text = tex:sub(1, start - 1), tex:sub(start), true
        else
          before, tex = tex, ''
        end
      end
      -- drawings
      local out, at = {}, 1
      while true do
        local from, _, name = tex:find('\\begin{(%a+)}', at)
        if not from then break end
        local stop = DRAWINGS[name] and end_of_environment(tex, name, from)
        if stop then
          local body_text = tex:sub(from, stop)
          if name == 'partoforiginal' then
            -- Not a real LaTeX environment; typeset only its contents
            local open_end = tex:find('}', from, true)
            body_text = tex:sub(open_end + 1, stop - #'\\end{partoforiginal}')
          end
          drawings:insert(body_text)
          out[#out + 1] = tex:sub(at, from - 1)
          out[#out + 1] = '\\includegraphics{drawing-' .. #drawings .. '.png}'
          at = stop + 1
        else
          out[#out + 1] = tex:sub(at, from)
          at = from + 1
        end
      end
      out[#out + 1] = tex:sub(at)
      tex = table.concat(out)
      -- the list of references
      local function references(title)
        return '\n' .. (by_chapter and '\\chapter' or '\\section') .. '*{'
          .. (title or (by_chapter and 'Bibliography' or 'References')) .. '}\n'
      end
      tex = tex:gsub('\\begin{thebibliography}%s*%b{}', function()
        return references() .. '\\begin{enumerate}'
      end):gsub('\\end{thebibliography}', function() return '\\end{enumerate}' end)
      tex = replace_command(tex, 'bibitem', true, function(_, key)
        bibliography[#bibliography + 1] = key
        bibliography[key] = #bibliography
        return '\\item '
      end)
      tex = replace_command(tex, 'bibliography', true, function(_, files)
        return '\\bibliography{' .. files .. '}' .. references() .. MARK_REFERENCES
      end)
      tex = replace_command(tex, 'printbibliography', false, function(options)
        return references((options or ''):match('title%s*=%s*{([^{}]*)}')) .. MARK_REFERENCES
      end)
      tex = replace_command(tex, 'appendix', false, function() return MARK_APPENDIX end)
      -- of the Institute's thesis class
      tex = tex:gsub('\\begin{acknowledgements}', function()
        return '\\chapter*{Acknowledgements}\n'
      end):gsub('\\end{acknowledgements}', '\n\n')
      -- chapters before \mainmatter have no number
      tex = tex:gsub('\\frontmatter%f[%A](.-)\\mainmatter', function(front)
        return front:gsub('\\chapter%s*{', '\\chapter*{')
      end)
      tex = simple_columns(simple_floats(unwrap(tex)), own_columns):gsub('\\ruledtable{(%l*)}{}', ' ' .. RULED .. '%1X')
      tex = keep_numbers(tex)
      part.tex = before .. tex
    end
  end

  local pictures = draw(preamble, drawings)
  for i, picture in pairs(pictures) do
    pandoc.mediabag.insert('drawing-' .. i .. '.png', 'image/png', picture)
  end

  local text = text_of(parts, for_pandoc)
  local doc = pandoc.read(text, 'latex', options)
  if doc.meta.bibliography and not doc.meta.csl then
    doc.meta.csl = reference_style(text)
  end

  local folders = { '' }
  for list in preamble:gmatch('\\graphicspath%s*(%b{})') do
    for folder in list:sub(2, -2):gmatch('{([^{}]*)}') do folders[#folders + 1] = folder end
  end

  doc = doc:walk({
    -- Skylighting splits inline \lstinline[language=...] tokens into separate Word runs.
    Code = function(code)
      if writes('docx') then code.classes = {} end
      return code
    end,
    Image = function(image)
      local drawing = tonumber(image.src:match('^drawing%-(%d+)%.png$'))
      if drawing and drawing <= #drawings and not pictures[drawing] then
        return pandoc.Emph({ pandoc.Str('[A drawing that is not in this copy: see the PDF.]') })
      end
      if not drawing then image.src = find_picture(image.src, folders) end
      return size_for_word(show_as_picture(image) or image)
    end,
    Cite = function(cite)
      -- a list typed by hand has numbers, not entries that can be looked up
      if #bibliography == 0 then return nil end
      local numbers, note = {}, nil
      for _, citation in ipairs(cite.citations) do
        numbers[#numbers + 1] = tostring(bibliography[citation.id] or '?')
        if #citation.suffix > 0 then note = citation.suffix end
      end
      local shown = pandoc.Inlines({ pandoc.Str('[' .. table.concat(numbers, ', ')) })
      if note then
        shown:insert(pandoc.Str(', '))
        shown:extend(note)
      end
      shown:insert(pandoc.Str(']'))
      return shown
    end,
  })
  doc = doc:walk({ Math = function(math)
    math.text = with_new_fonts(math.text)
    return math
  end })
  doc = add_numbers(doc, by_chapter, equations_by_section)
  if doc.meta.bibliography then
    local done, with_references = pcall(pandoc.utils.citeproc, doc)
    if done then
      doc = with_references
    else -- a .bib file that is missing or has a mistake: the PDF is made as well
      doc.blocks:insert(pandoc.Para({ pandoc.Emph({
        pandoc.Str('[The list of references could not be read: see the PDF.]') }) }))
    end
    doc.meta.bibliography, doc.meta.csl = nil, nil
  end
  return draw_table_lines(doc)
end

function Reader(input, options)
  local whole = tostring(input)
  local done, result = pcall(read_project, whole, options)
  if done then return result end
  -- rather a plain copy than none
  done, result = pcall(pandoc.read, whole, 'latex', options)
  if done then return result end
  local place, reason = tostring(result):match('(%(line %d+, column %d+%)):?%s*\n%s*([^\n]*)')
  io.stderr:write('The LaTeX could not be read' .. (place and ' ' .. place .. ': ' .. reason or '')
    .. '. Recompile the project, correct the first error in the log and try again.')
  os.exit(64) -- pandoc's own code for this, which the editor shows
end
