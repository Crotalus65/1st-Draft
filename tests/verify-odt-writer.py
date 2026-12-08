"""Round-trip the manuscript made by verify-styles-odt.mjs through LibreOffice."""
import argparse
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZIP_STORED

NS = {k: 'urn:oasis:names:tc:opendocument:xmlns:' + v + ':1.0'
      for k, v in {'office':'office','style':'style','text':'text','table':'table',
                   'draw':'drawing','form':'form','svg':'svg-compatible','fo':'xsl-fo-compatible'}.items()}
NS['xlink'] = 'http://www.w3.org/1999/xlink'
MIME = b'application/vnd.oasis.opendocument.text'

def attr(element, name):
    prefix, local = name.split(':')
    return element.get('{' + NS[prefix] + '}' + local)

def words(element):
    parts = [element.text or '']
    for c in element:
        if c.tag == '{' + NS['text'] + '}s':
            parts.append(' ' * int(attr(c,'text:c') or '1'))
        elif c.tag == '{' + NS['text'] + '}line-break':
            parts.append('\n')
        else:
            parts.append(words(c))
        parts.append(c.tail or '')
    return ''.join(parts)

def inspect(path, original):
    with ZipFile(path) as z:
        assert z.testzip() is None
        info = z.infolist()[0]
        assert info.filename == 'mimetype' and info.compress_type == ZIP_STORED and not info.extra
        assert z.read(info) == MIME
        content = ET.fromstring(z.read('content.xml'))
        styles = ET.fromstring(z.read('styles.xml'))
        for f in ('meta.xml','META-INF/manifest.xml'):
            ET.fromstring(z.read(f))
        find = lambda expr: content.findall(expr, NS)
        headings = find('.//text:h')
        assert [attr(h,'text:outline-level') for h in headings] == list('123456')
        notes = find('.//text:note')
        assert [attr(n,'text:note-class') for n in notes] == ['endnote']*3
        assert [words(n.find('text:note-citation',NS)) for n in notes] == list('123')
        assert 'First source' in words(notes[0]) and 'Inserted between' in words(notes[1])
        assert len(notes[2].findall('text:note-body/text:p', NS)) == 2
        assert notes[2].find('.//text:a', NS) is not None
        named = {attr(e,'style:display-name') or attr(e,'style:name'): e for e in styles.findall('.//style:style',NS)}
        for label,family in [('Section Heading','paragraph'),('Interview Excerpt','paragraph'),('Book Title','text'),('Citation Note','paragraph')]:
            assert attr(named[label],'style:family') == family, label
        excerpt = named['Interview Excerpt']
        assert attr(excerpt.find('style:text-properties',NS),'style:font-name') == 'DejaVu Serif'
        assert attr(named['Section Heading'].find('style:text-properties',NS),'fo:font-size') == '18pt'
        if original:
            for label in ('Section Heading','Interview Excerpt','Book Title','Citation Note'):
                assert not attr(named[label],'style:parent-style-name')
                assert not attr(named[label],'style:next-style-name')
        assert attr(named['Book Title'].find('style:text-properties',NS),'fo:font-style') == 'italic'
        assert any(attr(c,'text:start-value') == '3' for c in find('.//text:list-item'))
        assert find('.//text:list/text:list-item/text:list')
        assert len(find('.//table:covered-table-cell')) == 2
        assert find('.//table:table-header-rows') and len(find('.//table:table-column')) == 2
        assert len(find('.//draw:control')) == 2
        controls = find('.//form:checkbox')
        assert [attr(c,'form:current-state') or 'unchecked' for c in controls] == ['checked','unchecked']
        frames = find('.//draw:frame')
        assert len(frames) == 2 and any('Diagram' in words(f) for f in frames)
        for frame in frames:
            dest=attr(frame.find('draw:image',NS),'xlink:href')
            assert z.read(dest).startswith(b'\x89PNG\r\n\x1a\n')
        assert 'Figure caption' in words(content)
        assert 'abc\nxyz' in words(content)
        assert 'שלום' in words(content)
        assert find('.//text:line-break') and find('.//text:a')
        if original:
            allprops=content.findall('.//style:text-properties',NS)+styles.findall('.//style:text-properties',NS)
            for k,v in [('fo:color','#123456'),('fo:font-size','20pt'),('fo:background-color','#ffee00'),
                        ('style:text-line-through-style','solid'),('style:text-underline-style','solid'),
                        ('style:text-position','sub 58%'),('style:text-position','super 58%')]:
                assert any(attr(t,k)==v for t in allprops),(k,v)
            cols=find('.//style:table-column-properties')
            assert [attr(c,'style:column-width') for c in cols]==['67.5pt','90pt']
            assert any(attr(t,'fo:line-height')=='150%' for t in find('.//style:paragraph-properties'))
            with path.open('rb') as f: header=struct.unpack('<IHHHHHIIIHH',f.read(30))
            assert header[3]==0 and header[-1]==0

def main():
    ap=argparse.ArgumentParser(description=__doc__);ap.add_argument('input',type=Path)
    ap.add_argument('--soffice',default=shutil.which('soffice') or shutil.which('libreoffice'))
    ap.add_argument('--schema-dir',type=Path,help='Optional directory containing odf13.rng and odf13-manifest.rng')
    args=ap.parse_args()
    if not args.soffice:ap.error('Pass --soffice with the path to LibreOffice.')
    source=args.input.resolve();inspect(source,True)
    if args.schema_dir:
        from lxml import etree
        with ZipFile(source) as z:
            for name in ('content.xml','styles.xml','meta.xml','META-INF/manifest.xml'):
                schema='odf13-manifest.rng' if name.startswith('META') else 'odf13.rng'
                rng=etree.RelaxNG(etree.parse(str(args.schema_dir/schema)))
                rng.assertValid(etree.fromstring(z.read(name)))
        print('All four XML files validate against the OpenDocument 1.3 schemas.')
    with tempfile.TemporaryDirectory() as temp:
        dest=Path(temp).resolve();profile=(dest/'profile').as_uri()
        for fmt in ('odt:writer8','pdf:writer_pdf_Export'):
            result=subprocess.run([args.soffice,'-env:UserInstallation='+profile,'--headless','--convert-to',fmt,'--outdir',str(dest),str(source)],capture_output=True,text=True,timeout=90)
            assert result.returncode==0 and 'error' not in result.stderr.lower(),(result.stdout,result.stderr)
        inspect(dest/source.name,False)
        pdf=(dest/source.name).with_suffix('.pdf');assert pdf.read_bytes().startswith(b'%PDF')
        if shutil.which('pdftotext'):
            out=subprocess.check_output(['pdftotext','-layout',str(pdf),'-']).decode()
            for phrase in ('First source in reading order.','Inserted between the other sources.','Second note paragraph.','Figure caption','Nested'):
                assert phrase in out,phrase
    print('Writer reopened, re-saved and printed the sample with its styles, structure, media and native notes.')

if __name__=='__main__':
    main()

