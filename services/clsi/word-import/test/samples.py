"""Made-up documents of the kinds people at an institute write in Word.

    python3 samples.py FOLDER     writes all of them
"""

import os
import sys

from docx import (shape, BULLETS, CHAPTERS, NUMBERS, b, build, caption, cell, e, fence, field, frac, i, item,
                  level, link, mark, math, math_para, matrix, mr, nary, note, numbering, p, picture, png, r,
                  root, section, styles, sub, sup, table, zotero)

CENTER = '<w:jc w:val="center"/>'
RIGHT = '<w:jc w:val="right"/>'
SMITH = {'id': 'smith', 'type': 'article-journal', 'title': 'Landslides in the Himalaya: a DEM study',
         'container-title': 'Journal of Mountain Science', 'volume': '12', 'issue': '3', 'page': '101-118',
         'author': [{'family': 'Smith', 'given': 'Jane'}, {'family': 'Kumar', 'given': 'R.'}],
         'issued': {'date-parts': [[2019, 4]]}, 'DOI': '10.1000/jms_2019.12'}
BOOK = {'id': 'book', 'type': 'book', 'title': 'Slope Stability & Design', 'publisher': 'Example Press',
        'publisher-place': 'Mandi', 'author': [{'family': 'Müller', 'given': 'Anna'}],
        'issued': {'date-parts': [['2015']]}}
FOOTER = p(field('PAGE', '1'), props=CENTER)
LONG = ('The slope was modelled with a digital elevation model of ten metres, and the soil '
        'properties were taken from the field survey of the previous year. ')


def heading(text, depth, name=''):
    return p(mark(name, r(text)) if name else r(text), style=f'Heading{depth}',
             props=f'<w:numPr><w:ilvl w:val="{depth - 1}"/><w:numId w:val="3"/></w:numPr>')


def thesis(path):
    """Cover, roman front matter, chapters, equations, tables, citations."""
    front = section(extra='<w:footerReference w:type="default" r:id="foot"/>'
                          '<w:pgNumType w:fmt="lowerRoman" w:start="1"/>')
    body = [
        p(r('SLOPE STABILITY OF ROAD CUTS', '<w:b/><w:sz w:val="40"/>'), props=CENTER), p(), p(), p(),
        p(i('A thesis submitted for the degree of'), props=CENTER),
        p(r('Master of Science', '<w:sz w:val="32"/>'), props=CENTER), p(), p(),
        p('by', props=CENTER), p(b('Asha Verma'), props=CENTER), p('(Roll No. S21001)', props=CENTER), p(), p(),
        p(picture('logo', 3, 2, 'Seal of the institute'), props=CENTER),
        p('School of Civil Engineering\nIndian Institute of Example', props=CENTER + section()),
        p(b('Abstract'), props=CENTER), p(LONG * 3),
        p(b('सारांश'), props=CENTER),
        p('इस शोध में सड़क की ढलानों की स्थिरता का अध्ययन किया गया है। परिणाम बताते हैं कि वर्षा का प्रभाव '
          'सबसे अधिक है (सारणी देखें)।'),
        p(b('Table of Contents'), props=CENTER + '<w:pageBreakBefore/>'),
        '<w:p><w:pPr><w:pStyle w:val="TOC1"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r>'
        '<w:instrText xml:space="preserve"> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r><w:r>'
        '<w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>Chapter 1 Introduction</w:t></w:r><w:r><w:tab/><w:t>1</w:t></w:r></w:p>',
        p('Chapter 2 Method\t3', style='TOC1'), '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>',
        p(props=front),
        heading('Introduction', 1, '_Ref_intro'),
        p(LONG, 'Earlier work ', zotero('[1]', SMITH), ' used a coarser grid', note(1),
          ', and textbooks ', zotero('[1, 2]', SMITH, BOOK), ' give the theory. Section ',
          field('REF _Ref_model \\r \\h', '2.1'), ' describes the model.'),
        heading('Aim of the work', 2), p('The aims are:'),
        item('to measure the ', 1), item('to compare the results:', 1),
        item('with rain, and', 1, 1), item('without rain.', 1, 1), item('to suggest a design.', 1),
        heading('Method', 1),
        heading('The model', 2, '_Ref_model'),
        p('The factor of safety is given by equation ', field('REF _Ref_eq \\h', '(2.1)'), ':'),
        table([[cell(p()), cell(p(math_para('F=', frac(
            nary('∑', 'i=1', 'n', fence(mr("c'l+Ntan ϕ"), '[', ']')),
            nary('∑', 'i=1', 'n', mr('Wsin α')))), props=CENTER)),
               cell(p(mark('_Ref_eq', r('(2.1)')), props=RIGHT))]], [1000, 6000, 1000], lines=False),
        p('where ', math(sub('W', 'i')), ' is the weight of slice ', math('i'), ' and ',
          math('α≤', sup('45', '∘')), '. See ', field('REF _Ref_fig \\h', 'Figure 2.1'), ' and Table 2.1.'),
        p(picture('plot', 9, 6, 'Factor of safety against rain'), props=CENTER),
        caption('Figure', '1', 'Factor of safety for three slopes', '_Ref_fig', '2.'),
        caption('Table', '1', 'Properties of the soil', '_Ref_tab', '2.'),
        table([[cell('Layer', merge='start'), cell('Strength', span=2, width=4000), cell('Unit weight', merge='start')],
               [cell('', merge='more'), 'Cohesion (kPa)', 'Friction angle', cell('', merge='more')],
               ['Top', '12.5', '28°', '17.2'], ['Middle', '20.0', '31°', '18.9'], ['Rock & scree', '< 5', '40°', '21']],
              [2000, 2000, 2000, 2000], header=True, props='<w:jc w:val="center"/>'),
        heading('Numerical details', 3), p(LONG * 2),
        heading('Conclusion', 1), p('As Chapter 2 and Figure 2.1 show, rain matters. ', LONG),
        p(b('References'), props='<w:pageBreakBefore/>'),
        '<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> ADDIN ZOTERO_BIBL {} CSL_BIBLIOGRAPHY '
        '</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>[1] J. Smith and R. Kumar, '
        'Landslides in the Himalaya</w:t></w:r></w:p>',
        p('[2] A. Müller, Slope Stability &amp; Design'.replace('&amp;', '&')),
        '<w:p><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>',
    ]
    return build(path, ''.join(body), parts={
        'styles': styles(normal='<w:spacing w:line="360" w:lineRule="auto"/><w:jc w:val="both"/>'),
        'numbering': numbering(BULLETS, NUMBERS, CHAPTERS)},
        media={'logo': ('media/image1.png', png(90, 60)), 'plot': ('media/image2.png', png(180, 120, (200, 90, 60)))},
        notes={1: 'The grid had cells of 90 m; see https://example.org/dem_data for the files.'},
        headers={'foot': ('footer', FOOTER), 'head': ('header', p(i('Slope stability of road cuts'), r('\t\tAsha Verma')))},
        last=section(extra='<w:headerReference w:type="default" r:id="head"/><w:footerReference w:type="default" r:id="foot"/>'
                           '<w:pgNumType w:fmt="decimal" w:start="1"/>'))


def notice(path):
    """A bilingual office notice on a letterhead."""
    tab = '<w:tabs><w:tab w:val="right" w:pos="9000"/></w:tabs>'
    body = [
        table([[cell(p(picture('logo', 2, 2)), width=1500),
                cell(p(b('भारतीय उदाहरण संस्थान'), props=CENTER) + p(b('INDIAN INSTITUTE OF EXAMPLE'), props=CENTER)
                     + p('Example Campus, Himachal Pradesh – 175000', props=CENTER), width=7500)]],
              [1500, 7500], lines=False),
        p(props='<w:pBdr><w:bottom w:val="single" w:sz="8"/></w:pBdr>'),
        p('Ref. No.: IIE/Acad/2026/45\tDate: 24 December 2026', props=tab),
        p(r('सूचना / NOTICE', '<w:b/><w:u w:val="single"/><w:sz w:val="28"/>'), props=CENTER),
        p(b('Subject: '), r('Last date for course registration', '<w:u w:val="single"/>')),
        p('सभी विद्यार्थियों को सूचित किया जाता है कि पंजीकरण की अंतिम तिथि ', b('5 जनवरी 2027'), ' है।'),
        p('All students are informed that the last date for registration is ', b('5 January 2027'),
          '. Late registration costs ₹500 per day. Write to ', link('mail', 'office@example.org'), '.'),
        item('Pay the fees online.', 2), item('Meet your faculty adviser.', 2), item('Submit the form at the counter:', 2),
        item('hostel residents before 1 pm,', 2, 1), item('others after 2 pm.', 2, 1),
        p(), p(), p('(Name of the officer)\nDean (Academics)', props=RIGHT),
        p(b('Copy to:')), p('1.\tAll heads of schools', props='<w:ind w:left="720" w:hanging="360"/>'),
        p('2.\tNotice boards', props='<w:ind w:left="720" w:hanging="360"/>')]
    return build(path, ''.join(body), parts={'styles': styles('Arial', 22)},
                 media={'logo': ('media/image1.png', png(80, 80, (30, 90, 60)))},
                 links={'mail': 'mailto:office@example.org'})


def paper(path):
    """A question paper: typed numbers, marks at the right, options."""
    hang = '<w:tabs><w:tab w:val="right" w:pos="9360"/></w:tabs><w:ind w:left="720" w:hanging="720"/>'
    inner = '<w:ind w:left="1440" w:hanging="720"/>'
    body = [
        p(b('Indian Institute of Example'), props=CENTER), p(b('End Semester Examination, December 2026'), props=CENTER),
        table([[b('Course: ') and p(b('Course: '), 'MA 101 Calculus'), p(b('Time: '), '3 hours')],
               [p(b('Name: '), '____________________'), p(b('Max. marks: '), '100')]], [5000, 4000]),
        p(b('Instructions: '), 'Answer all questions. Use of calculators is ', r('not', '<w:u w:val="single"/>'), ' allowed.'),
        p('Q1.\tEvaluate the integral ', math(nary('∫', '0', '∞', mr('') + sup('e', '-' + 'x') + mr(' dx'), 'subSup')),
          '\t[5]', props=hang),
        p('Q2.\tFind the inverse of ', math('A=', fence(matrix([['1', '2'], ['3', '4']]), '[', ']')), '.\t[10]', props=hang),
        p('Q3.\tAnswer the following:', props=hang),
        p('(a)\tState the mean value theorem.', props=inner), p('(b)\tIs ', math('f(x)=', root('x')), ' continuous at 0?', props=inner),
        p('Q4.\tThe limit ', math('<m:func><m:fName><m:limLow><m:e>' + mr('lim', '<m:sty m:val="p"/>') + '</m:e><m:lim>'
                                 + mr('x→0') + '</m:lim></m:limLow></m:fName>' + e(frac('sin x', 'x')) + '</m:func>'), ' is:',
          props=hang),
        table([['(A) 0', '(B) 1', '(C) ∞', '(D) does not exist']], [2300, 2300, 2300, 2300], lines=False),
        p('Q5.\tDefine ', math('f(x)=', '<m:d><m:dPr><m:begChr m:val="{"/><m:endChr m:val=""/></m:dPr><m:e><m:eqArr>'
                              + e('x,  x≥0') + e('-x,  x<0') + '</m:eqArr></m:e></m:d>'), '. Sketch it.\t[10]', props=hang),
        p('*** End of paper ***', props=CENTER)]
    return build(path, ''.join(body), headers={'foot': ('footer', p('Page ', field('PAGE', '1'), ' of ', field('NUMPAGES', '2'), props=CENTER))},
                 last=section(extra='<w:footerReference w:type="default" r:id="foot"/>'))


def report(path):
    """A report: wide tables on a landscape page, comments, changes, code."""
    code = '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>'
    wide = [['Month'] + [f'M{n}' for n in range(1, 13)]] + [[f'Item {k}'] + [str(k * n) for n in range(1, 13)] for k in range(1, 5)]
    body = [
        p('Annual Report 2026', style='Title'), p('1. Summary', style='Heading1'),
        p('The work of the year is ', r('listed', '<w:highlight w:val="yellow"/>'), ' below. ',
          '<w:ins w:id="5" w:author="A">' + r('New words were added. ') + '</w:ins>',
          '<w:del w:id="6" w:author="A"><w:r><w:delText>Old words. </w:delText></w:r></w:del>',
          '<w:commentRangeStart w:id="0"/>', r('Check this sum: ₹12,34,567.'), '<w:commentRangeEnd w:id="0"/>',
          '<w:r><w:commentReference w:id="0"/></w:r>'),
        p('1.1 Costs', style='Heading2'), p('Table 1. Costs by month', style='Caption', props=section()),
        table(wide, [1500] + [1000] * 12, header=True), p(props=section(landscape=True)),
        p('2. Program', style='Heading1'), p('def area(r):', props='') .replace('<w:rPr></w:rPr>', f'<w:rPr>{code}</w:rPr>'),
        p('    return 3.14 * r ** 2  # 100% {ok}').replace('<w:rPr></w:rPr>', f'<w:rPr>{code}</w:rPr>'),
        p('3. References', style='Heading1'),
        p('[1] Smith J., “Landslides”, 2019.'), p('[2] Müller A., Slope Stability, 2015.'), p('[3] Office order 12_B, 2020.')]
    body.insert(3, p('Earlier reports [1], [2] and [1-3] say the same; Table 1 has the numbers.'))
    return build(path, ''.join(body), parts={'styles': styles('Calibri', 22)}, comments={0: ('Reviewer', 'Is this\nright? 100%')})


def article(path):
    """A two-column article with pictures of the same name."""
    body = [
        p('On Small Things', style='Title'), p('A. Author, B. Writer', props=CENTER),
        p(i('Abstract—'), LONG, props=section('continuous')),
        p('I. INTRODUCTION', style='Heading1'), p(LONG * 2, 'See Fig. 1 and Fig. 2 as well as (1).'),
        p(math_para('E=m', sup('c', '2')), '\t(1)'),
        p(picture('one', 7, 4), props=CENTER), p('Fig. 1. The first', style='Caption'),
        p(picture('two', 7, 4), props=CENTER), p('Fig. 2. The second', style='Caption'),
        p('II. METHOD', style='Heading1'), p(LONG * 3), p('A. Data', style='Heading2'), p(LONG),
        p('B. Model', style='Heading2'), p(LONG)]
    return build(path, ''.join(body), parts={'styles': styles(size=20)},
                 media={'one': ('media/a/image.png', png(140, 80, (10, 100, 200))),
                        'two': ('media/b/image.png', png(140, 80, (200, 100, 10)))},
                 last=section('continuous', 2))


def chart(path):
    """A flow chart of loose shapes, an old-style drawing and a labelled picture."""
    def old(kind, style, more='', text='', place=''):
        words = f'<v:textbox><w:txbxContent>{p(text)}</w:txbxContent></v:textbox>' if text else ''
        return f'<v:{kind} {place} style="position:absolute;{style}" {more}>{words}</v:{kind}>'
    group = ('<w:r><w:pict><v:group style="width:300pt;height:100pt" coordorigin="100,100" coordsize="6000,2000">'
             + old('rect', 'left:100;top:100;width:2000;height:800', 'fillcolor="#ffe0a0"', 'Old box')
             + old('oval', 'left:4100;top:1100;width:2000;height:1000', '', 'Old oval')
             + '<v:line from="2100,500" to="5000,1100"><v:stroke endarrow="block"/></v:line></v:group></w:pict></w:r>')
    body = [
        p('Process', style='Heading1'), p('The steps are in the chart below.'),
        p(shape('flowChartTerminator', 150, 10, 120, 30, 'Start'), shape('straightConnector1', 210, 40, 0, 25, arrow=True)),
        p(shape('rect', 140, 47, 140, 34, 'Read the form', 'DDEEFF'), shape('straightConnector1', 210, 81, 0, 25, arrow=True)),
        p(shape('flowChartDecision', 130, 88, 160, 70, 'Complete?', 'FFF2CC'), shape('straightConnector1', 290, 123, 60, 0, arrow=True)),
        p(shape('rect', 350, 90, 90, 34, 'Return it'), shape('textBox', 300, 70, 30, 18, 'No', line='')),
        *[p() for _ in range(9)],
        p('Figure 1. The process', style='Caption'),
        p('An older drawing:'), p(group), p('Some words after it.'),
        p(shape('rect', 0, 0, 200, 60, 'A note in a box that stands alone.', 'EEEEEE')),
        p(), p(), p(), p('The end of the text.')]
    return build(path, ''.join(body), parts={'styles': styles()})


ALL = {'flowchart': chart, 'thesis': thesis, 'notice': notice, 'question-paper': paper, 'report': report, 'article': article}


def write_all(folder):
    os.makedirs(folder, exist_ok=True)
    return {name: make(os.path.join(folder, name + '.docx')) for name, make in ALL.items()}


if __name__ == '__main__':
    print('\n'.join(write_all(sys.argv[1]).values()))


__all__ = ['ALL', 'write_all', 'level']
