"""Check printed list labels after running verify-list-revision.mjs."""
import argparse
import re
import subprocess
import tempfile
from pathlib import Path


def rendered(path):
    result = subprocess.run(["pdftotext", "-layout", str(path), "-"], check=True, capture_output=True)
    return result.stdout.decode("utf-8")


def markers(path):
    # A long repeated-letter marker can push the final digits of a test name
    # onto the next line in the editor. Rejoin those digits before comparing.
    text = re.sub(r"(TEST_[A-Z]+_\d+)[ \t]*\n[ \t]*(\d+)(?=[ \t]*\n)", r"\1\2", rendered(path))
    return re.findall(r"^[ \t\f]*(\S+?)[ \t]*(TEST_[A-Z0-9_]+)", text, re.MULTILINE)


def answers(path):
    return re.findall(r"(\S+)[ \t]+Answer (one|two|three)\b", rendered(path))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="FD_TEST_OUTPUT used by the Electron check")
    out = parser.parse_args().output.resolve()
    wanted = [("aa.", "one"), ("ab.", "two"), ("ac.", "three")]
    with tempfile.TemporaryDirectory(prefix="fd-list-labels-") as folder:
        work = Path(folder)
        fixture = Path(__file__).resolve().with_name("writer-list-numbering.odt")

        def convert(source, fmt, destination):
            dest = work / destination
            dest.mkdir(exist_ok=True)
            subprocess.run(["soffice", "-env:UserInstallation=" + (work / "profile").as_uri(),
                            "--headless", "--convert-to", fmt, "--outdir", str(dest), str(source)],
                           check=True, stdout=subprocess.DEVNULL)
            result = dest / (source.stem + "." + fmt.split(":")[0])
            assert result.is_file(), result
            return result

        expected = markers(convert(fixture, "pdf", "writer-original"))
        assert len(expected) == 85
        assert len({caption for _, caption in expected}) == 85
        for name in ("Editor starting at 27.pdf", "Start at 27.pdf"):
            assert answers(out / name) == wanted, name
        assert answers(convert(out / "Start at 27.odt", "pdf", "writer-first-save")) == wanted
        print("PASS decimal 27 converts to aa., ab., ac. in the editor, exported PDF and Writer")

        saved = out / "Writer lists saved in 1st Draft.odt"
        resaved = convert(saved, "odt:writer8", "writer-second-save")
        for doc in (out / "Editor imported lists.pdf", convert(saved, "pdf", "writer-first-save"),
                    convert(resaved, "pdf", "writer-second-open")):
            observed = markers(doc)
            assert observed == expected, (doc, [(a,b) for a,b in zip(expected, observed) if a != b], len(observed))
        print("PASS all 85 imported labels match in the editor, the saved ODT and Writer's resaved ODT")


if __name__ == "__main__":
    main()
