#!/usr/bin/env python3
"""Record Dev Multitool demos in a real VS Code and turn them into captioned GIFs.

Runs the official VS Code Linux build on an Xvfb display, drives it with xdotool, records the screen
with ffmpeg, then adds a caption band and makes optimized GIFs with ffmpeg + gifsicle.

Needs (Linux): Xvfb, xdotool, ffmpeg (with drawtext), gifsicle, ImageMagick, the Inter font, an
extracted VS Code (the `code` binary from the .deb or .tar.gz), and a built .vsix of the extension.
See README.md in this folder.

Usage:
  VSCODE=/opt/vscode/code VSIX=../../dev-multitool-0.4.0.vsix python3 make_gifs.py [scene ...]
  (no scene names = all scenes; RENDER_ONLY=1 re-renders the GIFs from the last recordings)
Output: $DEMO_WORK/out/<scene>.gif (default DEMO_WORK=/tmp/vd; keep it short, VS Code's IPC socket
path must stay under 107 characters).
"""
import os, subprocess, sys, time, json, shutil

HERE = os.path.dirname(os.path.abspath(__file__))
WORK = os.environ.get('DEMO_WORK', '/tmp/vd')
VSCODE = os.environ.get('VSCODE', '/opt/vscode/code')
DEMO = os.path.join(WORK, 'demo')
OUT = os.path.join(WORK, 'out')
ICON = os.path.join(HERE, '..', '..', 'images', 'icon.png')
FONT = os.environ.get('CAPTION_FONT', '/usr/share/fonts/opentype/inter/Inter-SemiBold.otf')
RUN_AS = os.environ.get('RUN_AS', 'dev' if os.geteuid() == 0 else '')  # VS Code warns when run as root
ENV = dict(os.environ, DISPLAY=':99')
W, H, BAND = 1280, 720, 84          # screen size and caption band height (px, before scaling)
BAND_COLOR = '0x3B3F9E'              # the extension's gallery banner colour


def setup():
    """Start Xvfb, write the demo profile and install the extension (once per DEMO_WORK)."""
    if subprocess.run(['pgrep', '-f', 'Xvfb :99'], capture_output=True).returncode != 0:
        subprocess.Popen(['Xvfb', ':99', '-screen', '0', f'{W}x{H}x24', '-nolisten', 'tcp'],
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1)
    user = os.path.join(WORK, 'ud', 'User')
    os.makedirs(user, exist_ok=True)
    for f in ('settings.json', 'keybindings.json'):
        shutil.copy(os.path.join(HERE, 'profile', f), user)
    if os.environ.get('VSIX'):
        cli = os.path.join(os.path.dirname(VSCODE), 'bin', 'code')  # the CLI wrapper next to the app
        subprocess.run([cli, '--no-sandbox', '--user-data-dir', os.path.join(WORK, 'ud'),
                        '--extensions-dir', os.path.join(WORK, 'ext'),
                        '--install-extension', os.path.abspath(os.environ['VSIX']), '--force'], check=True)
    if RUN_AS:
        subprocess.run(['chown', '-R', RUN_AS, WORK], check=True)


def launch_code(files):
    # close every VS Code window first, so no stray one shows in the recording
    subprocess.run(['pkill', '-x', 'code']); time.sleep(1.5)
    subprocess.run(['pkill', '-9', '-x', 'code']); time.sleep(0.5)
    for s in os.listdir(os.path.join(WORK, 'ud')):
        if s.endswith('.sock'):
            os.remove(os.path.join(WORK, 'ud', s))
    cmd = [VSCODE, '--no-sandbox', '--disable-gpu', '--user-data-dir', os.path.join(WORK, 'ud'),
           '--extensions-dir', os.path.join(WORK, 'ext'), '--disable-workspace-trust', '--skip-welcome',
           '--skip-release-notes', '--password-store=basic', *files]
    if RUN_AS:
        cmd = ['runuser', '-u', RUN_AS, '--', 'env', 'DISPLAY=:99', f'HOME=/home/{RUN_AS}', *cmd]
    env = {k: v for k, v in ENV.items() if k not in ('NODE_OPTIONS', 'ELECTRON_RUN_AS_NODE')}
    subprocess.Popen(cmd, env=env, stdout=open(os.path.join(WORK, 'code.log'), 'w'),
                     stderr=subprocess.STDOUT, start_new_session=True)

# ---------------------------------------------------------------- driving VS Code
def x(*args):
    subprocess.run(['xdotool', *args], env=ENV, check=True)

def key(*keys, delay=90):
    for k in keys:
        x('key', '--delay', str(delay), k)

def typ(text, delay=75):
    x('type', '--delay', str(delay), text)

def wait(s):
    time.sleep(s)

def palette(cmd, fast=False):
    """Run a command from the Command Palette, typing it like a person would."""
    key('ctrl+shift+p'); wait(0.7 if fast else 1.0)
    typ(cmd, 35 if fast else 55); wait(0.6 if fast else 1.0)
    key('Return'); wait(0.3 if fast else 0.6)

def goto(line, col=1):
    key('ctrl+g'); wait(0.3); typ(f'{line}:{col}', 20); key('Return'); wait(0.3)

def launch(*files):
    # fresh copies of the sample files and no restored editors from the last run
    shutil.rmtree(DEMO, ignore_errors=True); shutil.copytree(os.path.join(HERE, 'demo'), DEMO)
    shutil.rmtree(os.path.join(WORK, 'ud', 'Backups'), ignore_errors=True)
    if RUN_AS:
        subprocess.run(['chown', '-R', RUN_AS, DEMO], check=True)
    launch_code([os.path.join(DEMO, f) for f in files])
    for _ in range(60):
        r = subprocess.run(['xdotool', 'search', '--name', 'Visual Studio Code'], env=ENV, capture_output=True)
        if r.stdout.strip():
            wid = r.stdout.split()[0].decode()
            wait(2); x('windowmove', wid, '0', '0'); x('windowsize', wid, str(W), str(H))
            break
        wait(0.5)
    wait(7)  # let the extension activate and the window settle
    # demo-only keybindings (ud/User/keybindings.json): close side bars, panel and notifications
    key('ctrl+alt+shift+F1', 'ctrl+alt+shift+F2', 'ctrl+alt+shift+F3', 'ctrl+alt+shift+F4', 'ctrl+alt+shift+F5', delay=300)
    key('Escape'); key('ctrl+Home'); wait(1)

# ---------------------------------------------------------------- recording
class Rec:
    def __init__(self, name):
        self.name, self.caps = name, []
        os.makedirs(OUT, exist_ok=True)
        self.raw = os.path.join(OUT, f'{name}.mkv')
        self.p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '0',
                                   '-framerate', '20', '-video_size', f'{W}x{H}', '-i', ':99',
                                   '-c:v', 'libx264rgb', '-crf', '0', '-preset', 'ultrafast', self.raw],
                                  env=ENV, stdin=subprocess.PIPE)
        wait(0.6)
        self.t0 = time.time()

    def cap(self, text):
        """Show this caption from now until the next one (or the end)."""
        now = time.time() - self.t0
        if self.caps:
            self.caps[-1][1] = now
        self.caps.append([now, None, text])

    def stop(self, tail=1.5):
        wait(tail)
        end = time.time() - self.t0
        if self.caps and self.caps[-1][1] is None:
            self.caps[-1][1] = end
        self.p.communicate(b'q')
        json.dump(self.caps, open(os.path.join(OUT, f'{self.name}.captions.json'), 'w'), indent=1)
        return self.caps

# ---------------------------------------------------------------- rendering
def render(name, width=960, fps=12, lossy=40):
    raw = os.path.join(OUT, f'{name}.mkv')
    caps = json.load(open(os.path.join(OUT, f'{name}.captions.json')))
    tmp = os.path.join(OUT, f'.{name}'); shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp)
    icon = BAND - 28
    f = [f'[0:v]pad={W}:{H + BAND}:0:{BAND}:color={BAND_COLOR}[b]',
         f'[1:v]scale={icon}:{icon}[i]',
         f'[b][i]overlay=24:{(BAND - icon) // 2}[v0]']
    last = 'v0'
    caps[-1][1] = 9999  # keep the last caption up until the GIF loops
    for n, (a, b, text) in enumerate(caps):
        tf = os.path.join(tmp, f'{n}.txt'); open(tf, 'w').write(text)
        f.append(f"[{last}]drawtext=fontfile={FONT}:textfile={tf}:fontsize=38:fontcolor=white:"
                 f"x={24 + icon + 22}:y=({BAND}-th)/2:enable='gte(t,{a:.2f})*lt(t,{b:.2f})'[v{n + 1}]")
        last = f'v{n + 1}'
    f.append(f'[{last}]fps={fps},scale={width}:-1:flags=lanczos,split[s1][s2]')
    f.append('[s1]palettegen=max_colors=128:stats_mode=diff[p]')
    f.append('[s2][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle')
    big = os.path.join(tmp, 'big.gif')
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', raw, '-i', ICON,
                    '-filter_complex', ';'.join(f), big], check=True)
    gif = os.path.join(OUT, f'{name}.gif')
    subprocess.run(['gifsicle', '-O3', f'--lossy={lossy}', '--loopcount=forever', big, '-o', gif], check=True)
    shutil.rmtree(tmp)
    size = os.path.getsize(gif) / 1e6
    print(f'{name}.gif  {size:.2f} MB')

# ---------------------------------------------------------------- scenes
def hero():
    """A fast tour of the main features, one file per tab."""
    launch('minified.json', 'orders.json', 'encoded.txt', 'columns.txt', 'ids.txt', 'request.http',
           'config.prod.json', 'config.dev.json')
    p = lambda c: palette(c, fast=True)
    key('alt+1'); wait(1.0)
    r = Rec('hero')
    r.cap('Format minified JSON in one command')
    wait(0.5); p('json format'); wait(1.3)

    key('alt+2'); wait(0.3)
    r.cap('The status bar shows the JSON path at the cursor')
    goto(19, 43); wait(1.3)
    r.cap('Query with JSONPath: every match highlighted')
    p('json go to path'); key('ctrl+a'); typ('$..price', 70); key('Return'); wait(0.9)
    key('F3'); wait(0.8); key('Escape')
    r.cap('Folded arrays and objects show their size')
    key('ctrl+Home'); key('ctrl+k', 'ctrl+3'); wait(1.6)

    key('alt+3'); wait(0.3)
    r.cap('Base64 decode every selection at once')
    key('shift+alt+Down', 'shift+alt+Down', 'shift+alt+Down', delay=100); key('shift+End')
    p('base64 decode'); wait(1.3)

    key('alt+4'); wait(0.3)
    r.cap('Convert case across many cursors')
    key('shift+alt+Down', 'shift+alt+Down', 'shift+alt+Down', 'shift+alt+Down', delay=100); key('shift+End')
    p('case to camelcase'); wait(1.3)

    key('alt+5'); wait(0.3)
    r.cap('Insert a UUID at every cursor')
    key('End', 'shift+alt+Down', 'shift+alt+Down', delay=100); key('End')
    p('generate uuid'); wait(1.2); key('Escape')
    r.cap('Hash with MD5, SHA-1, SHA-256 or SHA-512')
    p('hash sha-256'); wait(2.0); key('ctrl+alt+shift+F4')

    key('alt+7'); wait(0.3)
    r.cap('Compare JSON files, ignoring key order')
    p('json compare with'); wait(0.5); typ('config.dev', 30); wait(0.4); key('Return'); wait(2.8)
    key('ctrl+alt+shift+F2')  # close the JSON Diff panel (demo keybinding)

    key('alt+6'); wait(0.3)
    r.cap('Decode JWTs, with exp and iat as dates')
    goto(2, 23); key('shift+End', 'shift+End')
    p('jwt decode'); wait(0.8)
    key('ctrl+alt+shift+F6'); wait(1.8)  # maximize the decoded result (demo keybinding)
    r.cap('...and many more tools in Dev Multitool')
    r.stop(2.4)


def copy_path():
    launch('orders.json')
    r = Rec('copy-path')
    r.cap('The status bar shows the JSON path at the cursor')
    wait(1.2)
    for line, col in [(7, 53), (10, 23), (19, 43), (26, 54)]:
        goto(line, col); wait(1.4)
    r.cap('Copy Path: $.orders[2].customer.city')
    palette('json copy path'); wait(2.6)
    r.stop(0.8)

def query():
    launch('orders.json')
    r = Rec('jsonpath-query')
    r.cap('Go to Path takes JSONPath queries')
    wait(1.0)
    palette('json go to path'); key('ctrl+a'); wait(0.3); typ('$..price', 110); wait(0.5); key('Return'); wait(1.6)
    r.cap('Every match is highlighted. F3 steps through them')
    key('F3'); wait(0.8); key('F3'); wait(0.8); key('F3'); wait(1.0); key('Escape'); wait(0.4)
    r.cap('Filters work too: unpaid orders')
    palette('json go to path'); key('ctrl+a'); wait(0.3); typ('$.orders[?(@.paid == false)]', 70); wait(0.5); key('Return'); wait(2.6)
    r.stop(0.6)

def counts():
    launch('orders.json')
    r = Rec('fold-counts')
    r.cap('Fold an array or object to see how big it is')
    wait(1.4)
    key('ctrl+k', 'ctrl+3'); wait(2.0)
    key('ctrl+k', 'ctrl+2'); wait(2.0)
    r.cap('Inside an array, the status bar shows its item count')
    key('ctrl+k', 'ctrl+j'); wait(0.6); goto(19, 20); wait(2.4)
    r.stop(0.5)

def json_format():
    launch('minified.json')
    r = Rec('json-format')
    r.cap('Minified JSON? One command formats it')
    wait(1.6)
    palette('json format'); wait(2.0)
    r.cap('Sort keys, minify, or convert to YAML just as fast')
    palette('json sort keys'); wait(2.2)
    r.stop(0.6)

def jwt():
    launch('request.http')
    r = Rec('jwt-decode')
    r.cap('Select a JWT and decode it')
    wait(1.0)
    goto(2, 23); key('shift+End', 'shift+End'); wait(1.0)  # twice: the token line wraps
    palette('jwt decode'); wait(1.0)
    key('ctrl+alt+shift+F6'); wait(0.6)  # maximize the decoded result (demo keybinding)
    r.cap('Header and payload, with exp and iat as dates')
    wait(3.0)
    r.stop(0.5)

def base64_multi():
    launch('encoded.txt')
    r = Rec('base64-decode')
    r.cap('Every selection is processed on its own')
    wait(1.0)
    key('shift+alt+Down', 'shift+alt+Down', 'shift+alt+Down', delay=250); key('shift+End'); wait(1.0)
    r.cap('Base64 Decode: four values at once')
    palette('base64 decode'); wait(2.6)
    r.stop(0.5)

def case_convert():
    launch('columns.txt')
    r = Rec('case-convert')
    r.cap('Convert case across many cursors')
    wait(1.0)
    key('shift+alt+Down', 'shift+alt+Down', 'shift+alt+Down', 'shift+alt+Down', delay=220); key('shift+End'); wait(1.0)
    r.cap('snake_case to camelCase')
    palette('case to camelcase'); wait(1.6)
    r.cap('...or PascalCase, kebab-case, CONSTANT_CASE')
    palette('case to constant'); wait(1.8)
    r.stop(0.5)

def compare():
    launch('config.prod.json', 'config.dev.json')
    r = Rec('json-compare')
    r.cap('Compare two JSON files, ignoring key order')
    wait(1.0)
    palette('json compare with'); wait(1.4); key('Return'); wait(2.4)
    r.cap('Every change is listed by its JSON path')
    wait(3.4)
    r.stop(0.5)

SCENES = {'hero': hero, 'copy-path': copy_path, 'jsonpath-query': query, 'fold-counts': counts,
          'json-format': json_format, 'jwt-decode': jwt, 'base64-decode': base64_multi,
          'case-convert': case_convert, 'json-compare': compare}

if __name__ == '__main__':
    names = sys.argv[1:] or list(SCENES)
    render_only = os.environ.get('RENDER_ONLY')
    if not render_only:
        setup()
    for n in names:
        if not render_only:
            SCENES[n]()
        render(n)
    if not render_only:
        subprocess.run(['pkill', '-x', 'code'])  # every VS Code window, so no stray one shows in the recording
