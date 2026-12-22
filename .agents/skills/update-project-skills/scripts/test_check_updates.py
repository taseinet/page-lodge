import importlib.util
import io
import tempfile
import unittest
import zipfile
from pathlib import Path

spec = importlib.util.spec_from_file_location('updater', Path(__file__).with_name('check_updates.py'))
updater = importlib.util.module_from_spec(spec)
spec.loader.exec_module(updater)


class UpdateTests(unittest.TestCase):
    def test_comparison_and_local_edit(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root / 'SKILL.md').write_text('original')
            baseline = updater.hashes(root)
            self.assertEqual(updater.differences(baseline, baseline), {'added': [], 'deleted': [], 'modified': []})
            changed = dict(baseline, **{'SKILL.md': 'new', 'new.txt': 'added'})
            changed.pop('SKILL.md')
            self.assertEqual(updater.differences(baseline, changed), {'added': ['new.txt'], 'deleted': ['SKILL.md'], 'modified': []})
            (root / 'SKILL.md').write_text('local edit')
            self.assertNotEqual(updater.hashes(root), baseline)

    def test_archive_and_traversal(self):
        for relative, rejected in [('SKILL.md', False), ('../outside.txt', True), ('C:/outside.txt', True)]:
            data = io.BytesIO()
            with zipfile.ZipFile(data, 'w') as archive:
                archive.writestr('repo/skills/demo/SKILL.md', 'skill')
                if relative != 'SKILL.md':
                    archive.writestr('repo/skills/demo/' + relative, 'bad')
            with tempfile.TemporaryDirectory() as directory:
                with zipfile.ZipFile(io.BytesIO(data.getvalue())) as archive:
                    if rejected:
                        with self.assertRaises(ValueError):
                            updater.extract(archive, 'skills/demo', Path(directory))
                    else:
                        updater.extract(archive, 'skills/demo', Path(directory))
                        self.assertEqual((Path(directory) / 'SKILL.md').read_text(), 'skill')

    def test_fetch_failure_is_not_no_update(self):
        original_get = updater.get
        try:
            def fail(url):
                raise OSError('offline')
            updater.get = fail
            output, report = updater.check(Path('.'), [{'name': 'demo', 'repo': 'owner/repo', 'path': 'skills/demo'}])
            self.assertEqual(len(output['errors']), 1)
            self.assertEqual(output['skills'], [])
            self.assertTrue(report.is_file())
        finally:
            updater.get = original_get


if __name__ == '__main__':
    unittest.main()
