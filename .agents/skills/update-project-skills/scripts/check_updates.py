import hashlib
import json
import tempfile
import urllib.request
import zipfile
from pathlib import Path
import argparse
import io


def hashes(root):
    result = {}
    for path in sorted(root.rglob('*')):
        if path.is_symlink():
            raise ValueError(f'不支持符号链接：{path}')
        if path.is_file():
            result[path.relative_to(root).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


def differences(local, upstream):
    return {
        'added': sorted(upstream.keys() - local.keys()),
        'deleted': sorted(local.keys() - upstream.keys()),
        'modified': sorted(k for k in local.keys() & upstream.keys() if local[k] != upstream[k]),
    }


def get(url):
    request = urllib.request.Request(url, headers={'User-Agent': 'project-skill-updater'})
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read()


def extract(archive, source, destination):
    prefix = archive.namelist()[0].split('/')[0] + '/' + source.strip('/') + '/'
    for entry in archive.infolist():
        if not entry.filename.startswith(prefix) or entry.is_dir():
            continue
        relative = entry.filename[len(prefix):]
        parts = relative.split('/')
        if any(p in ('', '.', '..') or ':' in p or '\\' in p for p in parts):
            raise ValueError('压缩包内的文件路径无效')
        if (entry.external_attr >> 16) & 0o170000 == 0o120000:
            raise ValueError('不支持压缩包内的符号链接')
        target = destination.joinpath(*parts)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(archive.read(entry))
    if not (destination / 'SKILL.md').is_file():
        raise ValueError(f'缺少技能说明文件 SKILL.md：{source}')


def check(project, sources):
    staging = Path(tempfile.mkdtemp(prefix='project-skill-update-'))
    output = {'staging': str(staging), 'skills': [], 'errors': []}
    repositories = {}
    for item in sources:
        repo = item['repo']
        try:
            if repo not in repositories:
                sha = json.loads(get(f'https://api.github.com/repos/{repo}/commits/main'))['sha']
                archive = zipfile.ZipFile(io.BytesIO(get(f'https://codeload.github.com/{repo}/zip/{sha}')))
                repositories[repo] = (sha, archive)
            sha, archive = repositories[repo]
            destination = staging / item['name']
            extract(archive, item['path'], destination)
            local = project / '.agents' / 'skills' / item['name']
            if not local.is_dir():
                raise ValueError(f'找不到安装目录：{local}')
            local_hashes, upstream_hashes = hashes(local), hashes(destination)
            output['skills'].append(dict(item, sha=sha, local=str(local), candidate=str(destination),
                                         local_hashes=local_hashes, upstream_hashes=upstream_hashes,
                                         changes=differences(local_hashes, upstream_hashes)))
        except Exception as error:
            output['errors'].append({'name': item['name'], 'error': str(error)})
    report = staging / 'report.json'
    report.write_text(json.dumps(output, ensure_ascii=False, indent=2), encoding='utf-8')
    return output, report


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='以只读方式比较已登记技能的本地版本与官方版本')
    parser.add_argument('--project-root', type=Path, required=True)
    args = parser.parse_args()
    sources = json.loads((Path(__file__).resolve().parent.parent / 'sources.json').read_text(encoding='utf-8-sig'))
    output, report = check(args.project_root.resolve(), sources)
    summary = {'report': str(report), 'errors': output['errors'], 'skills': [
        {k: item[k] for k in ('name', 'repo', 'sha', 'changes')} for item in output['skills']]}
    print(json.dumps(summary, ensure_ascii=True, indent=2))
    raise SystemExit(1 if output['errors'] else 0)
