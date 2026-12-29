# Gancho do Reels com vídeo REAL: abre com 3 a 4 segundos de uma batida ou de uma estrutura
# caindo e, no impacto, corta para o Reels da Nero. Só usa vídeos de domínio público ou CC BY
# (lista em conteudo/ganchos.json, com fonte e licença de cada um). Nunca vídeo de outro perfil.
# Precisa de Python 3 + ffmpeg (Pillow só para as folhas de quadros da prévia).
#
# Uso:
#   python src/gancho.py previa                 -> uma prévia por vídeo, em previa-gancho/ (não posta nada)
#   python src/gancho.py aplicar REEL.mp4 DATA  -> se o gancho estiver ligado para o dia, cola no Reels
#                                                  e imprime a linha de crédito (ou nada)
import array, glob, json, math, os, random, re, shutil, subprocess, sys, tempfile, urllib.error, urllib.parse, urllib.request, wave

W, H, FPS, SR = 1080, 1920, 30, 44100
AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.join(AQUI, '..')
LISTA = os.path.join(RAIZ, 'conteudo', 'ganchos.json')
CACHE = os.path.join(RAIZ, '.cache-ganchos')
AGENTE = 'NeroAutopost/1.0 (robo de conteudo; python-urllib)'
# O Reels da Nero leva ~0,9 s para o título aparecer. Depois do corte não pode ter tela vazia:
# esse começo vira o quadro com o título já na tela (o áudio segue igual).
PULO = 0.9

def cl(x, a=0.0, b=1.0): return max(a, min(b, x))

def ff(*args, **kw):
    return subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *args], check=True, **kw)

def duracao(arq):
    r = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', arq], capture_output=True, text=True)
    return float(r.stdout.strip() or 0)

def tem_audio(arq):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', arq], capture_output=True, text=True)
    return bool(r.stdout.strip())

def som_util(arq, ini, dur):
    """O som do trecho serve? Trecho mudo ou quase mudo não serve (vira chiado quando o volume sobe)."""
    r = subprocess.run(['ffmpeg', '-hide_banner', '-ss', f'{ini:.3f}', '-t', f'{dur:.3f}', '-i', arq, '-vn',
                        '-af', 'volumedetect', '-f', 'null', '-'], capture_output=True, text=True)
    m = re.search(r'mean_volume:\s*(-?[\d.]+)', r.stderr)
    return bool(m) and float(m.group(1)) > -40

# ------------------------------------------------------------------ baixar
GUARDADOS = os.path.join(RAIZ, 'previa-gancho', 'videos')

def _baixar_url(u, destino):
    import time
    espera = [0, 30, 75, 150]
    ultimo = None
    for w in espera:
        if w: time.sleep(w)
        try:
            req = urllib.request.Request(u, headers={'User-Agent': AGENTE})
            with urllib.request.urlopen(req, timeout=300) as r, open(destino + '.tmp', 'wb') as f:
                shutil.copyfileobj(r, f)
            os.replace(destino + '.tmp', destino)
            return True
        except urllib.error.HTTPError as e:
            ultimo = e
            if e.code == 404: return False
            if e.code != 429 and e.code < 500: raise
        except Exception as e:
            ultimo = e
    raise RuntimeError(f'servidor ocupado ({ultimo})')

def baixar(g):
    """Primeiro a cópia guardada no próprio repositório (previa-gancho/videos); se não tiver, baixa."""
    guardado = os.path.join(GUARDADOS, g['id'] + '.mp4')
    if os.path.exists(guardado) and os.path.getsize(guardado) > 0: return guardado
    os.makedirs(CACHE, exist_ok=True)
    destino = os.path.join(CACHE, g['id'] + os.path.splitext(urllib.parse.urlparse(g['arquivo']).path)[1])
    if not (os.path.exists(destino) and os.path.getsize(destino) > 0):
        urls = [g['arquivo']]
        if g['arquivo'].endswith('.webm') and '/commons/' in g['arquivo']:
            base = g['arquivo'].replace('/wikipedia/commons/', '/wikipedia/commons/transcoded/', 1)
            nome = g['arquivo'].rsplit('/', 1)[1]
            urls = [f'{base}/{nome}.720p.vp9.webm'] + urls
        ok, erro = False, 'arquivo não encontrado'
        for u in urls:
            try:
                if _baixar_url(u, destino): ok = True; break
            except Exception as e:
                erro = e
        if not ok: raise RuntimeError(f'não consegui baixar {g["id"]}: {erro}')
    # guarda uma cópia leve (720p) no repositório: os próximos dias não dependem do Wikimedia
    os.makedirs(GUARDADOS, exist_ok=True)
    ff('-i', destino, '-vf', "scale='min(1280,iw)':-2,fps=30", '-c:v', 'libx264', '-crf', '27', '-preset', 'veryfast',
       '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', guardado)
    return guardado

# ------------------------------------------------------------------ achar o impacto
def nivel_audio(arq, janela=0.05):
    """Volume (RMS) a cada 50 ms."""
    r = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', arq, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], capture_output=True)
    a = array.array('h'); a.frombytes(r.stdout[: len(r.stdout) // 2 * 2])
    n = int(8000 * janela); out = []
    for i in range(0, len(a) - n, n):
        s = 0
        for v in a[i:i + n]: s += v * v
        out.append(math.sqrt(s / n))
    return out, janela

def movimento(arq):
    """Quanto a imagem muda de um quadro para o outro (miniatura 32x18 em cinza)."""
    r = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', arq, '-vf', f'fps={FPS},scale=32:18,format=gray', '-f', 'rawvideo', '-'], capture_output=True)
    tam = 32 * 18; q = [r.stdout[i:i + tam] for i in range(0, len(r.stdout) - tam + 1, tam)]
    out = [0.0]
    for a, b in zip(q, q[1:]): out.append(sum(abs(x - y) for x, y in zip(a, b)) / tam)
    return out, 1 / FPS

def picos(serie, passo, de=0.0, ate=None, n=4, distancia=2.0):
    """Os maiores picos (instante em que cada um começa a subir), do maior para o menor."""
    i0 = int(de / passo); i1 = len(serie) if ate is None else min(len(serie), int(ate / passo))
    trecho = serie[i0:i1]
    if not trecho: return []
    fundo = sorted(trecho)[len(trecho) // 4]; usados = []; out = []
    for k in sorted(range(len(trecho)), key=lambda j: -trecho[j]):
        if any(abs(k - u) * passo < distancia for u in usados): continue
        usados.append(k); pico = trecho[k]; limiar = fundo + (pico - fundo) * 0.35; j = k
        while j > 0 and trecho[j - 1] > limiar: j -= 1
        out.append((i0 + j) * passo)
        if len(out) >= n: break
    return out

def analisar_imagem(arq):
    """Movimento quadro a quadro, sem os cortes de cena (troca de câmera não é batida)."""
    m, p = movimento(arq)
    cortes = set()
    for i in range(1, len(m) - 1):
        viz = max(m[i - 1], m[i + 1])
        if m[i] > 8 and viz < m[i] * 0.3: cortes.add(i)
    limpo = [((m[i - 1] + m[i + 1]) / 2 if i in cortes else v) for i, v in enumerate(m)]
    suave = [sum(limpo[max(0, i - 2): i + 3]) / len(limpo[max(0, i - 2): i + 3]) for i in range(len(limpo))]
    return suave, cortes, p

def trecho_bom(suave, cortes, p, ini, fim):
    """O trecho do gancho tem que ser uma cena só, com movimento de verdade e sem imagem parada."""
    i0, i1 = int(ini / p), int(fim / p)
    if i1 <= i0 + 5 or i1 > len(suave): return False
    if any(i0 < c < i1 for c in cortes): return False
    janela = suave[i0:i1]
    if sum(janela) / len(janela) < 0.8: return False
    parado = 0
    for v in janela:
        parado = parado + 1 if v < 0.15 else 0
        if parado > 0.6 / p: return False
    return True

def achar_corte(arq, g):
    """Momento do corte em segundos e como foi achado. 'impacto' no ganchos.json manda em tudo."""
    if g.get('impacto') is not None: return float(g['impacto']), 'marcado à mão'
    de, ate = (g.get('procurar_entre') or [0, None])
    antes = float(g.get('segundos_antes', 3.0)); depois = float(g.get('segundos_depois', 0.15))
    suave, cortes, p = analisar_imagem(arq)
    candidatos = []
    if tem_audio(arq):
        s, pa = nivel_audio(arq)
        if max(s or [0]) > 800: candidatos += [(t, 'pelo som') for t in picos(s, pa, de, ate)]
    candidatos += [(t, 'pelo movimento') for t in picos(suave, p, de, ate, n=6)]
    for t, como in candidatos:
        if t - antes >= 0 and trecho_bom(suave, cortes, p, t - antes, t + depois): return t, como
    return None, 'nenhum trecho com movimento real'

# ------------------------------------------------------------------ som de reforço no corte
def estrondo_wav(arq, dur=1.4):
    n = int(dur * SR); rnd = random.Random(7); out = array.array('h'); y = 0.0; fase = 0.0
    for k in range(n):
        t = k / SR; f = 85 * (32 / 85) ** (t / 1.2); fase += 2 * math.pi * f / SR
        y += 0.5 * (rnd.uniform(-1, 1) - y)
        v = 0.9 * math.sin(fase) * math.exp(-t / 0.35) + 0.7 * y * math.exp(-t / 0.12)
        v = cl(v, -1, 1) * 32000; out.append(int(v)); out.append(int(v))
    with wave.open(arq, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(out.tobytes())

# ------------------------------------------------------------------ montar
def montar(g, reel, saida, tmp):
    """Recorta o trecho antes do impacto, deixa em pé (9:16) e cola no começo do Reels."""
    fonte = baixar(g)
    corte, como = achar_corte(fonte, g)
    if corte is None: raise RuntimeError(f'não achei o impacto em {g["id"]}')
    antes = float(g.get('segundos_antes', 3.0)); depois = float(g.get('segundos_depois', 0.15))
    ini = max(0.0, corte - antes); fim = corte + depois; dur = fim - ini
    x = float(g.get('x', 0.5))
    # enche a tela na vertical: aumenta até cobrir 1080x1920 e corta o que sobra nas laterais
    vf = (f"fps={FPS},scale='if(gt(a,{W}/{H}),-2,{W})':'if(gt(a,{W}/{H}),{H},-2)',"
          f"crop={W}:{H}:'(iw-{W})*{x}':'(ih-{H})/2',setsar=1,format=yuv420p")
    gv = os.path.join(tmp, 'gancho.mkv'); gw = os.path.join(tmp, 'boom.wav'); estrondo_wav(gw)
    # 'som_proprio': false no ganchos.json = o vídeo tem narração ou música por cima; usa o ronco no lugar
    if g.get('som_proprio', True) and tem_audio(fonte) and som_util(fonte, ini, dur):
        audio = f'[0:a]aresample={SR},aformat=channel_layouts=stereo,loudnorm=I=-15:TP=-2[ga]'
    else:  # sem som que sirva: um ronco grave que cresce até o impacto (nenhum vídeo sai mudo)
        audio = (f'anoisesrc=d={dur:.3f}:c=brown:a=0.35:r={SR},lowpass=f=300,volume=6,afade=t=in:d={dur * 0.8:.3f},'
                 f'aformat=channel_layouts=stereo[ga]')
    ff('-ss', f'{ini:.3f}', '-t', f'{dur:.3f}', '-i', fonte, '-filter_complex', f'[0:v]{vf}[gv];{audio}',
       '-map', '[gv]', '-map', '[ga]', '-t', f'{dur:.3f}', '-c:v', 'libx264', '-crf', '19', '-pix_fmt', 'yuv420p',
       '-c:a', 'pcm_s16le', gv)
    ms = int(round(dur * 1000)); ms_boom = int(round(max(0.0, corte - ini) * 1000))
    filtro = (f'[0:v]setsar=1[g];'
              f'[1:v]scale={W}:{H},setsar=1,fps={FPS},trim=start={PULO},setpts=PTS-STARTPTS,'
              f'tpad=start_duration={PULO}:start_mode=clone,fade=t=in:st=0:d=0.2:color=white[r];'
              f'[g][r]concat=n=2:v=1:a=0[v];'
              f'[0:a]aresample={SR},aformat=channel_layouts=stereo,afade=t=out:st={max(0, dur - 0.08):.3f}:d=0.08[ha];'
              f'[1:a]aresample={SR},aformat=channel_layouts=stereo,adelay={ms}|{ms}[ra];'
              f'[2:a]volume=0.7,adelay={ms_boom}|{ms_boom}[ba];'
              f'[ha][ra][ba]amix=inputs=3:normalize=0:duration=longest[a]')
    ff('-i', gv, '-i', reel, '-i', gw, '-filter_complex', filtro, '-map', '[v]', '-map', '[a]',
       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', saida)
    return {'id': g['id'], 'corte': round(corte, 2), 'como': como, 'gancho_seg': round(dur, 2)}

def credito(g):
    if not g.get('credito_obrigatorio'): return ''
    return f"Vídeo de abertura: {g['autor']}, {g['licenca']}, via Wikimedia Commons."

def folha(arq, corte_no_final, saida):
    """Seis quadros perto do corte, para conferir se o corte caiu na batida."""
    try:
        from PIL import Image
    except ImportError:
        return
    ts = [corte_no_final - 2.0, corte_no_final - 1.0, corte_no_final - 0.4, corte_no_final - 0.1, corte_no_final + 0.1, corte_no_final + 1.2]
    im = Image.new('RGB', (180 * 6, 320)); tmpj = saida + '.q.jpg'
    for i, t in enumerate(ts):
        ff('-ss', f'{max(0, t):.2f}', '-i', arq, '-frames:v', '1', '-vf', 'scale=180:320', tmpj)
        im.paste(Image.open(tmpj), (180 * i, 0))
    os.remove(tmpj); im.save(saida, quality=85)

def filme(arq, saida):
    """O vídeo inteiro em quadros, com o segundo de cada um: serve para marcar o 'impacto' à mão."""
    try:
        from PIL import Image, ImageDraw
    except ImportError:
        return
    d = duracao(arq); passo = 0.5 if d <= 40 else (1.0 if d <= 100 else 2.0)
    tmpd = tempfile.mkdtemp(prefix='filme-')
    ff('-i', arq, '-vf', f'fps=1/{passo},scale=200:-2', os.path.join(tmpd, 'q%04d.jpg'))
    qs = sorted(glob.glob(os.path.join(tmpd, 'q*.jpg')))
    if not qs: return
    w, h = Image.open(qs[0]).size; col = 10; lin = (len(qs) + col - 1) // col
    im = Image.new('RGB', (w * col, (h + 18) * lin), (255, 255, 255)); dr = ImageDraw.Draw(im)
    for i, q in enumerate(qs):
        x, y = (i % col) * w, (i // col) * (h + 18)
        im.paste(Image.open(q), (x, y + 18)); dr.text((x + 4, y + 3), f'{i * passo:.1f} s', fill=(0, 0, 0))
    im.save(saida, quality=80); shutil.rmtree(tmpd, ignore_errors=True)

def carregar():
    with open(LISTA, encoding='utf-8') as f: return json.load(f)

def previa():
    cfg = carregar(); pasta = os.path.join(RAIZ, 'previa-gancho'); os.makedirs(pasta, exist_ok=True)
    # tira da pasta as prévias e cópias de vídeos que saíram da lista (para não confundir)
    ids = {g['id'] for g in cfg['videos']}
    for arq in glob.glob(os.path.join(pasta, '*.mp4')) + glob.glob(os.path.join(pasta, '*.jpg')) + glob.glob(os.path.join(pasta, 'videos', '*.mp4')):
        nome = os.path.basename(arq).rsplit('.', 1)[0]
        for fim in ('-quadros', '-filme'):
            if nome.endswith(fim): nome = nome[:-len(fim)]
        if nome not in ids: os.remove(arq)
    reels = sorted(glob.glob(os.path.join(RAIZ, 'saida', '*', 'reel.mp4')))
    if not reels: raise SystemExit('Nenhum Reels em saida/ para usar na prévia.')
    linhas = ['# Prévia dos ganchos (vídeos reais)', '', 'Nenhum destes vídeos foi postado.', '']
    for i, g in enumerate(cfg['videos']):
        reel = reels[-1 - (i % min(3, len(reels)))]
        tmp = tempfile.mkdtemp(prefix='gancho-')
        if i: __import__('time').sleep(10)  # calma com o servidor do Wikimedia
        try:
            filme(baixar(g), os.path.join(pasta, f"{g['id']}-filme.jpg"))
            saida = os.path.join(pasta, f"{g['id']}.mp4")
            r = montar(g, reel, saida, tmp)
            folha(saida, r['gancho_seg'], os.path.join(pasta, f"{g['id']}-quadros.jpg"))
            linhas.append(f"- **{g['id']}** ({g['descricao']}): corte em {r['corte']} s do vídeo original ({r['como']}), gancho de {r['gancho_seg']} s.")
        except Exception as e:
            linhas.append(f"- **{g['id']}**: ERRO {e}")
            print('ERRO', g['id'], e)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        linhas.append(f"  Fonte: {g['pagina']} | Licença: {g['licenca']} | Autor: {g['autor']}")
    with open(os.path.join(pasta, 'LEIA-ME.md'), 'w', encoding='utf-8') as f: f.write('\n'.join(linhas) + '\n')
    print('\n'.join(linhas))

def aplicar(reel, data):
    """Usado pelo gerar.js. Só age se o gancho estiver ligado e o dia da semana estiver na lista."""
    cfg = carregar()
    import datetime
    d = datetime.date.fromisoformat(data)
    dia_sem = (d.weekday() + 1) % 7  # 0 = domingo, igual ao gerar.js
    usaveis = [g for g in cfg['videos'] if g.get('aprovado')]
    if not cfg.get('ativo') or dia_sem not in cfg.get('dias', []) or not usaveis:
        print(json.dumps({'gancho': False})); return
    g = usaveis[d.toordinal() % len(usaveis)]
    tmp = tempfile.mkdtemp(prefix='gancho-'); saida = os.path.join(tmp, 'com-gancho.mp4')
    try:
        r = montar(g, reel, saida, tmp)
        shutil.move(saida, reel)
        print(json.dumps({'gancho': True, 'video': g['id'], 'corte': r['corte'], 'credito': credito(g)}, ensure_ascii=False))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == '__main__':
    modo = sys.argv[1] if len(sys.argv) > 1 else ''
    if modo == 'previa': previa()
    elif modo == 'aplicar': aplicar(sys.argv[2], sys.argv[3])
    else: raise SystemExit(__doc__ or 'uso: previa | aplicar REEL DATA')
