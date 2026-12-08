"""Measure actual PDF pages produced by verify-print.mjs. Requires Poppler's pdftotext."""
import argparse
from pathlib import Path
import re
import subprocess
from xml.etree import ElementTree


def pages(path):
    xml = subprocess.check_output(["pdftotext", "-bbox", str(path), "-"])
    result = []
    for page in ElementTree.fromstring(xml).iterfind(".//{*}page"):
        width, height = (float(page.get(key)) for key in ("width", "height"))
        assert abs(width - 612) <= .5 and abs(height - 792) <= .5, (path, width, height)
        words = [(w.text, *(float(w.get(k)) for k in ("xMin", "yMin", "xMax", "yMax")))
                 for w in page.iterfind(".//{*}word")]
        result.append(words)
    assert result, path
    return result


def body_words(document, number, total, words):
    footer = sorted((w for w in words if w[2] > 730), key=lambda w: w[1])
    assert [w[0] for w in footer] == ["Page", str(number), "of", str(total)], (document, number, footer)
    center_x = (footer[0][1] + footer[-1][3]) / 2
    center_y = (min(w[2] for w in footer) + max(w[4] for w in footer)) / 2
    assert abs(center_x - 306) < 1 and abs(center_y - 756) < 2, (document, number, center_x, center_y)
    return [w for w in words if w[2] <= 730]


def check_exports(folder):
    drafts = {}
    for name in ("blank", "one", "long", "zoom"):
        doc = pages(folder / (name + ".pdf"))
        drafts[name] = [body_words(name, n, len(doc), words) for n, words in enumerate(doc, 1)]
    assert drafts["blank"] == [[]]
    assert len(drafts["one"]) == 1
    assert " ".join(w[0] for w in drafts["one"][0]) == "Independent one-page draft."
    long = drafts["long"]
    assert len(long) >= 3 and long == drafts["zoom"], "Screen zoom or an open note changed the printed layout."
    words = [w for page in long for w in page]
    first = next(w for w in words if w[0] == "FirstMargin")
    right = next(w for w in words if w[0] == "RightMargin")
    assert abs(first[1] - 72) < 1 and abs(first[2] - 72) < 3 and abs(right[3] - 540) < 1
    assert all(70 <= w[1] and w[3] <= 542 and w[2] >= 69 and w[4] <= 723 for w in words)
    lines = [[w[0] for w in page if re.fullmatch(r"L\d{3}", w[0])] for page in long]
    assert [line for group in lines for line in group] == [f"L{i:03d}" for i in range(1, 128)]
    assert all(len(group) >= 2 for group in lines if group)
    text = " ".join(w[0] for w in words)
    assert text.count("FootnoteProof") == text.count("EndnoteProof") == 1
    assert "Private editorial comment" not in text and "Done" not in text
    positions = {w[0]: (i, w[2]) for i, page in enumerate(long) for w in page}
    assert positions["L127"] < positions["FootnoteProof"] < positions["EndnoteProof"]
    print("Verified Letter sheets, one-inch margins, centered footers, continuous paragraphs, native note lists, and identical pagination at two zoom levels.")


def compare_native(export_path, print_path, selected):
    exported, printed = pages(export_path), pages(print_path)
    origin = [selected] if selected else list(range(1, len(exported) + 1))
    assert len(printed) == len(origin), (len(printed), len(origin))
    for i, actual in zip(origin, printed):
        expected = body_words(export_path, i, len(exported), exported[i - 1])
        actual = body_words(print_path, i, len(exported), actual)
        # Extraction order can differ between PDF producers. Match in reading order.
        def order(w):
            return round(w[2]), round(w[1]), w[0]
        expected, actual = sorted(expected, key=order), sorted(actual, key=order)
        assert [w[0] for w in expected] == [w[0] for w in actual], (i, "text or pagination")
        assert all(max(abs(x - y) for x, y in zip(a[1:], b[1:])) <= 1
                   for a, b in zip(expected, actual)), (i, "printed text moved by more than one point")
    print("Print and PDF agree on document text, page breaks, positions and original footer numbering.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, nargs="?", help="fresh output from verify-print.mjs")
    parser.add_argument("--compare-native", nargs=2, type=Path, metavar=("EXPORT_PDF", "PRINTED_PDF"))
    parser.add_argument("--page", type=int, help="original page number when checking a one-page print range")
    args = parser.parse_args()
    if not args.folder and not args.compare_native:
        parser.error("supply a fixture folder or the two PDFs to compare")
    if args.folder:
        check_exports(args.folder)
    if args.compare_native:
        compare_native(*args.compare_native, args.page)
