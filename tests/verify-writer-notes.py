"""Reopen the native GUI test's ODT output in Writer and verify placement on actual PDF pages."""
import argparse
import re
from pathlib import Path
import shutil
import subprocess
import tempfile
from xml.etree import ElementTree as ET
from zipfile import ZipFile

BASE = 'urn:oasis:names:tc:opendocument:xmlns:'
NS = {k: BASE+k+':1.0' for k in ['text','style','office']}
NS['fo'] = BASE+'xsl-fo-compatible:1.0'
NS['dc'] = 'http://purl.org/dc/elements/1.1/'
NS['loext'] = 'urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0'
def attribute(el,prefix,local):
    return el.get('{'+NS[prefix]+'}'+local)
def xml(path,part):
    with ZipFile(path) as archive:
        return ET.fromstring(archive.read(part+'.xml'))
def notes(path):
    content=xml(path,'content')
    return [(attribute(n,'text','note-class'), n.find('text:note-citation',NS).text)
            for n in content.findall('.//text:note',NS)]
def run():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('directory',type=Path,help='FD_TEST_OUTPUT from verify-native-odt.mjs')
    ap.add_argument('--schema-dir',type=Path)
    ap.add_argument('--review',type=Path,help='Optional review-state.odt from verify-review-import.mjs')
    args=ap.parse_args()
    base=args.directory.resolve()
    exe=shutil.which('soffice') or shutil.which('libreoffice')
    if not exe: ap.error('LibreOffice Writer is required')
    edited=base/'Edited-notes.odt'
    expected=[('footnote','1'),('footnote','2'),('footnote','*'),('endnote','i'),('footnote','3')]
    assert notes(edited)==expected
    if args.schema_dir:
        from lxml import etree
        with ZipFile(edited) as archive:
            for file in ('content.xml','styles.xml','meta.xml','META-INF/manifest.xml'):
                schema='odf13-manifest.rng' if 'manifest' in file else 'odf13.rng'
                etree.RelaxNG(etree.parse(str(args.schema_dir/schema))).assertValid(etree.fromstring(archive.read(file)))
        print('Mixed-note document validates against the ODF 1.3 schemas.')
    with tempfile.TemporaryDirectory() as temp:
        out=Path(temp).resolve()
        def convert(source,fmt):
            subprocess.run([exe,'-env:UserInstallation='+(out/'profile').as_uri(),'--headless','--convert-to',fmt,'--outdir',str(out),str(source)],check=True,capture_output=True,timeout=90)
            dest=out/(source.stem+'.'+fmt.split(':')[0])
            assert dest.is_file(),dest
            return dest
        roundtrip=convert(edited,'odt:writer8')
        assert notes(roundtrip)==expected,notes(roundtrip)
        assert xml(roundtrip,'meta').find('.//dc:title',NS).text=='Fieldwork manuscript'
        original_page=xml(base/'Archive.odt','styles').find('.//style:page-layout-properties',NS)
        new_page=xml(roundtrip,'styles').find('.//style:page-layout-properties',NS)
        for key in ['page-width','page-height','margin-top','margin-bottom','margin-left','margin-right']:
            assert attribute(new_page,'fo',key)==attribute(original_page,'fo',key),key
        print('Writer reopened and re-saved the five mixed notes, document title, A4 size and four margins.')
        pdf=convert(roundtrip,'pdf:writer_pdf_Export')
        pages=subprocess.check_output(['pdftotext','-layout',str(pdf),'-'],text=True).split('\f')
        assert 'Opening passage.' in pages[0] and 'New first footnote.' in pages[0] and 'Adams field journal.' in pages[0]
        assert 'Revised in 1st Draft.' in pages[0] and 'Custom citation in the field journal.' in pages[0]
        assert 'Second interview passage.' in pages[1] and 'Brown interview journal.' in pages[1]
        assert 'Methods appendix source.' not in pages[0]+pages[1] and 'Methods appendix source.' in pages[2]
        print('Writer prints the first three footnotes on page one, the last footnote on page two, and the endnote afterward.')
        # Writer assigns page-local numbers during layout. Its headless ODT-to-ODT
        # filter can leave a cached citation at zero before it lays out that page.
        per_page=base/'Page numbering.odt'
        restarted=convert(per_page,'odt:writer8')
        settings=xml(restarted,'styles').findall('.//text:notes-configuration',NS)
        assert any(attribute(el,'text','start-numbering-at')=='page' for el in settings)
        rendered=convert(per_page,'pdf:writer_pdf_Export')
        pages=subprocess.check_output(['pdftotext','-layout',str(rendered),'-'],text=True).split('\f')
        assert re.search(r'Opening passage\.\s*1',pages[0]) and re.search(r'Second interview passage\.\s*1',pages[1])
        assert re.search(r'1\s+Brown interview journal',pages[1])
        print('Writer restarts the footnotes at 1 on the second printed page when the input requests per-page numbering.')
        if args.review:
            reviewed=convert(args.review.resolve(),'odt:writer8')
            comments=xml(reviewed,'content').findall('.//office:annotation',NS)
            assert comments and not any(attribute(c,'loext','resolved')=='true' for c in comments)
            print('Writer reads the comments as ordinary open comments.')
if __name__=='__main__':
    run()
