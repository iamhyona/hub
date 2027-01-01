# 저장소 파일을 새 주소의 폴더 모양(/hub, /money, /buza, /hyonanest)으로 dist/에 옮긴다
import pathlib, shutil, subprocess
R = pathlib.Path(__file__).resolve().parent.parent; D = R / 'dist'; OLD = 'https://iamhyona.github.io/'
shutil.rmtree(D, ignore_errors=True)
files = subprocess.run(['git', 'ls-files', '-z'], cwd=R, capture_output=True, text=True, check=True).stdout.split('\0')
for f in filter(None, files):
    top = f.split('/')[0]
    if top in ('functions', 'gate', 'README.md', '404.html', '.gitignore'): continue
    to = D / f[5:] if top == 'apps' else D / 'hub' / f
    to.parent.mkdir(parents=True, exist_ok=True); shutil.copyfile(R / f, to)
shutil.copyfile(R / '404.html', D / '404.html'); shutil.copyfile(R / 'gate/_routes.json', D / '_routes.json')

def edit(path, pairs):
    p = D / path; t = p.read_text()
    for a, b in pairs:
        assert t.count(a) == 1, (path, a, t.count(a))
        t = t.replace(a, b)
    p.write_text(t)

# 접속 기록 부분은 원래 gate.js에서 그대로 가져온다
src = (R / 'gate.js').read_text()
log = src[src.index("  var LOG = "):src.index("   // 코발트룸 같은 내 앱 안에")]
head = "  var KEY = 'hn:gate';\n"
(D / 'hub/gate.js').write_text((R / 'gate/app-gate.js').read_text().replace('/*@LOG@*/', head + log))
MINE = '["hub","money","buza","hyonanest"]'
edit('hub/index.html', [
    ('href="/games/ph.css', 'href="' + OLD + 'games/ph.css'),
    ('const HOST="' + OLD + '";', 'const OLD="' + OLD + '",at=p=>(' + MINE + '.includes(p.split("/")[0])?"/":OLD)+p;'),
    ('g.h||HOST+g.u+"/"', 'g.h||at(g.u+"/")'), ('${HOST}${g.ic}', '${at(g.ic)}')])
edit('hyonanest/index.html', [
    ("var GH = '" + OLD + "';", "var at = function (p) { return (" + MINE + ".indexOf(p.split('/')[0]) >= 0 ? '/' : '" + OLD + "') + p; };"),
    ("GH + a[3]", "at(a[3])"), ("GH + a[0] + '/'", "at(a[0] + '/')")])
for a in ('hub/manifest.json', 'money/manifest.webmanifest', 'buza/manifest.webmanifest', 'hyonanest/manifest.webmanifest'): assert (D / a).exists()
import re
for p in D.rglob('*.html'):   # 로그인 문 뒤의 manifest는 쿠키를 같이 보내야 읽힌다
    t = p.read_text(); n = re.sub(r'<link rel="manifest" (?!crossorigin)', '<link rel="manifest" crossorigin="use-credentials" ', t)
    if n != t: p.write_text(n)
big = [str(p) for p in D.rglob('*') if p.is_file() and p.stat().st_size > 25 * 1024 * 1024]; assert not big, big
print(sum(p.is_file() for p in D.rglob('*')), 'files')
