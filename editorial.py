# Feed editorial da Nero: 3 fotos (foto real ocupando tudo + frase curta) e 3 tweets (fundo branco) por dia.
# Carrosséis (conteudo/carrosseis.json): nos dias marcados, a foto de um horário vira um carrossel com foto real de fundo em cada slide.
# Uso: python src/editorial.py AAAA-MM-DD   (roda depois do gerar.js; acrescenta os posts no plano.json do dia)
# Fotos: bancos grátis Pixabay (segredo PIXABAY_API_KEY) e, se houver chave, Pexels (PEXELS_API_KEY). Sem chave ou sem foto, o post sai em versão escura só com texto.
# Revisão automática opcional (segredo GEMINI_API_KEY): confere português e se a foto combina com o post.
import base64, datetime, io, json, os, re, sys, urllib.parse, urllib.request
from PIL import Image, ImageDraw, ImageFont, ImageStat

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
A = lambda f: os.path.join(RAIZ, 'assets', f)
C = lambda f: json.load(open(os.path.join(RAIZ, 'conteudo', f), encoding='utf-8'))
CONFIG = json.load(open(os.path.join(RAIZ, 'config.json'), encoding='utf-8'))
W, H = 1080, 1350
LAR = (255, 106, 19); TINTA = (20, 20, 20); CLARO = (244, 241, 234); CINZA = (120, 120, 120)
SANS, SANSB, SANSM, ITAL = A('InterTight-SemiBold.ttf'), A('InterTight-Bold.ttf'), A('InterTight-Medium.ttf'), A('InstrumentSerif-Italic.ttf')
PEXELS = os.environ.get('PEXELS_API_KEY', '').strip()
PIXABAY = os.environ.get('PIXABAY_API_KEY', '').strip()
GEMINI = os.environ.get('GEMINI_API_KEY', '').strip()
UA = {'User-Agent': 'nero-autopost/1.0'}

# ---------- regras de português (sempre ligadas, sem custo) ----------
PROIBIDOS = [r'horário de aberto', r'!', r'conta aqui nos comentários', r'chama (a gente )?no direct', r'arrasta pro lado',
             r'você sabia\?', r'[ ]{2,}', r'[\U0001F300-\U0001FAFF]', r'\bpra\b', r'\bvc\b', r'\btá\b']
def conferir_portugues(texto):
    return [p for p in PROIBIDOS if re.search(p, texto, re.I)]

# ---------- datas do Brasil ----------
def pascoa(ano):
    a, b, c = ano % 19, ano // 100, ano % 100
    d, e = b // 4, b % 4
    f = (b + 8) // 25; g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = c // 4, c % 4
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    mes = (h + l - 7 * m + 114) // 31; dia = ((h + l - 7 * m + 114) % 31) + 1
    return datetime.date(ano, mes, dia)
def nesimo_dia(ano, mes, semana, n):  # semana: 0=segunda ... 6=domingo
    d = datetime.date(ano, mes, 1)
    while d.weekday() != semana: d += datetime.timedelta(days=1)
    return d + datetime.timedelta(weeks=n - 1)
def datas_moveis(ano):
    p = pascoa(ano)
    return {'Carnaval': p - datetime.timedelta(days=47), 'Páscoa': p,
            'Dia das Mães': nesimo_dia(ano, 5, 6, 2), 'Dia dos Pais': nesimo_dia(ano, 8, 6, 2),
            'Black Friday': nesimo_dia(ano, 11, 3, 4) + datetime.timedelta(days=1)}
def data_especial(dia, datas):
    chave = dia.strftime('%m-%d')
    if chave in datas: return datas[chave]
    for nome, d in datas_moveis(dia.year).items():
        if d == dia and nome in datas: return datas[nome]
    return None

# ---------- fotos ----------
def baixar(url, extra=None, timeout=30):
    req = urllib.request.Request(url, headers={**UA, **(extra or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r: return r.read()
def fotos_pexels(busca):
    if not PEXELS: return []
    try:
        q = urllib.parse.urlencode({'query': busca, 'orientation': 'portrait', 'per_page': 15})
        j = json.loads(baixar(f'https://api.pexels.com/v1/search?{q}', {'Authorization': PEXELS}))
        return [{'id': p['id'], 'url': p['src']['original'] + '?auto=compress&cs=tinysrgb&w=1080&h=1350&fit=crop', 'autor': p.get('photographer', '')} for p in j.get('photos', [])]
    except Exception as e:
        print('Pexels falhou:', e); return []
def fotos_pixabay(busca):
    # Pixabay: grátis, uso comercial liberado. A foto é baixada e redesenhada pelo robô (não usamos o link direto deles).
    if not PIXABAY: return []
    try:
        q = urllib.parse.urlencode({'key': PIXABAY, 'q': busca[:100], 'image_type': 'photo', 'orientation': 'vertical',
                                    'safesearch': 'true', 'per_page': 20, 'min_width': 800})
        j = json.loads(baixar(f'https://pixabay.com/api/?{q}'))
        return [{'id': f"pixabay-{h['id']}", 'url': h['largeImageURL'], 'autor': h.get('user', '')} for h in j.get('hits', [])]
    except Exception as e:
        print('Pixabay falhou:', e); return []
def buscar_fotos(busca):
    return fotos_pixabay(busca) + fotos_pexels(busca)
def recortar(im):
    im = im.convert('RGB'); r = max(W / im.width, H / im.height)
    im = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
    x, y = (im.width - W) // 2, (im.height - H) // 2
    return im.crop((x, y, x + W, y + H))

# ---------- revisão automática (opcional) ----------
def gemini(partes):
    modelo = CONFIG.get('revisao', {}).get('modelo', 'gemini-flash-latest')
    url = f'https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent?key={GEMINI}'
    corpo = json.dumps({'contents': [{'parts': partes}], 'generationConfig': {'responseMimeType': 'application/json', 'temperature': 0}}).encode()
    req = urllib.request.Request(url, data=corpo, headers={'Content-Type': 'application/json', **UA})
    with urllib.request.urlopen(req, timeout=60) as r: j = json.loads(r.read())
    return json.loads(j['candidates'][0]['content']['parts'][0]['text'])
def revisar_foto(im, frase, alt):
    if not GEMINI: return True, 'sem revisão por IA'
    try:
        b = io.BytesIO(); im.resize((540, 675)).save(b, 'JPEG', quality=80)
        r = gemini([{'text': ('Você revisa fotos para o Instagram de uma assessoria de marketing para clínicas. '
                     f'Frase do post: "{frase}". Cena esperada: "{alt}". Responda em JSON {{"ok": true/false, "motivo": "..."}}. '
                     'Reprove se a foto tiver texto, marca, logotipo, marca d’água, rosto ou mão deformados, conteúdo sensível, '
                     'ou se não combinar com a cena esperada.')},
                    {'inline_data': {'mime_type': 'image/jpeg', 'data': base64.b64encode(b.getvalue()).decode()}}])
        return bool(r.get('ok')), r.get('motivo', '')
    except Exception as e:
        print('Revisão de foto indisponível, seguindo sem ela:', e); return True, 'revisão indisponível'
def revisar_textos(textos):
    if not GEMINI: return {}
    try:
        r = gemini([{'text': ('Revise estes textos em português do Brasil para o Instagram de uma assessoria de marketing para clínicas. '
                     'Procure só erros reais: ortografia, concordância, conjugação, crase e frases confusas ou informais demais. '
                     'Responda em JSON {"problemas": [{"indice": n, "erro": "...", "correcao": "texto corrigido inteiro"}]}. '
                     'Se não houver erro, devolva lista vazia.\n' + '\n'.join(f'{i}: {t}' for i, t in enumerate(textos)))}])
        return {p['indice']: p for p in r.get('problemas', []) if isinstance(p.get('indice'), int)}
    except Exception as e:
        print('Revisão de texto indisponível, seguindo sem ela:', e); return {}

# ---------- desenho ----------
def espacado(d, xy, txt, font, fill, esp=2.4, direita=False):
    x, y = xy
    if direita: x -= sum(d.textlength(c, font=font) + esp for c in txt) - esp
    for c in txt: d.text((x, y), c, font=font, fill=fill); x += d.textlength(c, font=font) + esp
def largura_sans(d, txt, f, tam): return sum(d.textlength(c, font=f) - tam * .035 for c in txt)
def arte_editorial(post, foto, n):
    d0 = ImageDraw.Draw(Image.new('RGB', (1, 1)))
    linhas = post['linhas']; tam = 118
    while tam > 60:  # diminui a letra até a linha mais longa caber
        fs, fi = ImageFont.truetype(SANS, tam), ImageFont.truetype(ITAL, int(tam * 1.16))
        maior = max((d0.textlength(l[1:].rstrip('*'), font=fi) if l.startswith('*') else largura_sans(d0, l, fs, tam)) for l in linhas)
        if maior <= W - 130: break
        tam -= 4
    altura = sum(int(tam * (1.0 if l.startswith('*') else .98)) for l in linhas)
    if foto is not None:
        im = foto.copy()
        topo, baixo = im.crop((0, 120, W, 160 + altura + 60)), im.crop((0, H - 150 - altura - 40, W, H - 110))
        st_t, st_b = ImageStat.Stat(topo.convert('L')), ImageStat.Stat(baixo.convert('L'))
        em_cima = st_t.stddev[0] <= st_b.stddev[0]
        lum = (st_t if em_cima else st_b).mean[0]
        escuro_txt = lum > 150
        cor = TINTA if escuro_txt else CLARO
        # véu suave atrás do texto para garantir leitura
        veu = Image.new('L', (1, H))
        for y in range(H):
            t = y / H
            a = (max(0, 1 - t / .45) if em_cima else max(0, (t - .5) / .5)) ** 1.3
            veu.putpixel((0, y), int((110 if escuro_txt else 170) * a))
        cor_veu = (255, 255, 255) if escuro_txt else (0, 0, 0)
        im = Image.composite(Image.new('RGB', (W, H), cor_veu), im, veu.resize((W, H)))
        dest = (212, 82, 10) if escuro_txt else (255, 179, 122)
    else:
        im = Image.new('RGB', (W, H), (12, 12, 12)); em_cima = False; cor = CLARO; dest = LAR
    d = ImageDraw.Draw(im)
    espacado(d, (56, 50), 'NERO', ImageFont.truetype(SANSB, 22), cor, 4)
    fm = ImageFont.truetype(SANSM, 15)
    espacado(d, (W - 56, 50), 'ASSESSORIA NERO', fm, cor, direita=True)
    espacado(d, (W - 56, 72), 'MARKETING · CLÍNICAS · DF', fm, cor, direita=True)
    espacado(d, (56, H - 66), '@ASSESSORIANERO', fm, cor)
    espacado(d, (W - 56, H - 66), f'Nº {n:02d}', fm, cor, direita=True)
    fs, fi = ImageFont.truetype(SANS, tam), ImageFont.truetype(ITAL, int(tam * 1.16))
    y = 150 if em_cima else H - 130 - altura
    for l in linhas:
        if l.startswith('*'):
            d.text((60, y - tam * .06), l[1:].rstrip('*'), font=fi, fill=dest); y += tam
        else:
            x = 60
            for ch in l: d.text((x, y), ch, font=fs, fill=cor); x += d.textlength(ch, font=fs) - tam * .035
            y += int(tam * .98)
    return im
def arte_tweet(tw):
    im = Image.new('RGB', (W, H), 'white'); d = ImageDraw.Draw(im)
    tam = 62
    reg, neg = ImageFont.truetype(SANSM, tam), ImageFont.truetype(SANSB, tam)
    palavras = [(p, False) for p in tw['texto'].split()] + [(p, True) for p in tw['destaque'].split()]
    linhas, atual, larg = [], [], 0
    for p, dest in palavras:
        w = d.textlength(p + ' ', font=neg if dest else reg)
        if larg + w > W - 220 and atual: linhas.append(atual); atual, larg = [], 0
        atual.append((p, dest)); larg += w
    linhas.append(atual)
    topo = (H - (160 + len(linhas) * tam * 1.22)) / 2
    logo = Image.open(A('logo.png')).convert('RGBA')
    av = Image.new('RGBA', (110, 110), LAR + (255,))
    lg = logo.resize((100, int(100 * logo.height / logo.width)), Image.LANCZOS); av.alpha_composite(lg, (5, (110 - lg.height) // 2))
    m = Image.new('L', (110, 110), 0); ImageDraw.Draw(m).ellipse((0, 0, 109, 109), fill=255)
    im.paste(av.convert('RGB'), (110, int(topo)), m)
    d.text((240, topo + 18), 'Assessoria Nero', font=ImageFont.truetype(SANSB, 38), fill=(17, 17, 17))
    d.text((240, topo + 64), '@assessorianero', font=ImageFont.truetype(SANSM, 30), fill=CINZA)
    y = topo + 160
    for l in linhas:
        x = 110
        for p, dest in l:
            f = neg if dest else reg; d.text((x, y), p, font=f, fill=LAR if dest else (17, 17, 17)); x += d.textlength(p + ' ', font=f)
        y += tam * 1.22
    return im

# ---------- carrossel com foto real de fundo ----------
def quebrar(d, txt, font, larg):
    linhas, atual = [], ''
    for p in txt.split():
        t = (atual + ' ' + p).strip()
        if d.textlength(t, font=font) > larg and atual: linhas.append(atual); atual = p
        else: atual = t
    linhas.append(atual); return linhas
_VEU = None
def escurecer(foto, escuro=.74):
    # véu escuro, mais forte no topo e na base, para o texto claro ler bem em qualquer foto
    global _VEU
    if _VEU is None:
        col = Image.new('L', (1, H))
        for y in range(H):
            g = y / (H - 1)
            col.putpixel((0, y), int(255 * min(.92, escuro * .75 + escuro * .45 * abs(g - .5) * 2)))
        _VEU = col.resize((W, H))
    return Image.composite(Image.new('RGB', (W, H), (0, 0, 0)), foto, _VEU)
def arte_slide(sl, foto, n, total):
    capa = n == 1
    im = escurecer(foto) if foto is not None else Image.new('RGB', (W, H), (12, 12, 12))
    d = ImageDraw.Draw(im)
    espacado(d, (56, 50), 'NERO', ImageFont.truetype(SANSB, 22), CLARO, 4)
    fm = ImageFont.truetype(SANSM, 15)
    espacado(d, (W - 56, 50), 'ASSESSORIA NERO', fm, CLARO, direita=True)
    espacado(d, (W - 56, 72), 'MARKETING · CLÍNICAS · DF', fm, CLARO, direita=True)
    espacado(d, (56, H - 66), '@ASSESSORIANERO', fm, CLARO)
    espacado(d, (W - 56, H - 66), f'{n}/{total}' + (f" · {sl['rotulo']}" if sl.get('rotulo') else ''), fm, CLARO, direita=True)
    tam = 104 if capa else 92
    while True:
        fs, fi = ImageFont.truetype(SANS, tam), ImageFont.truetype(ITAL, int(tam * 1.16))
        lt = quebrar(d, sl['titulo'], fs, W - 130) if sl.get('titulo') else []
        li = quebrar(d, sl['italico'], fi, W - 130) if sl.get('italico') else []
        if len(lt) + len(li) <= 5 or tam < 56: break
        tam -= 4
    cb = 44; fc = ImageFont.truetype(SANSM, cb)
    lc = quebrar(d, sl['corpo'], fc, W - 130) if sl.get('corpo') else []
    alt = len(lt) * tam * .98 + len(li) * tam + (40 + len(lc) * cb * 1.38 if lc else 0)
    y = H - 150 - alt if capa else (H - alt) / 2
    for l in lt: d.text((60, y), l, font=fs, fill=CLARO); y += tam * .98
    for l in li: d.text((60, y - tam * .06), l, font=fi, fill=LAR); y += tam
    if lc:
        y += 40
        for l in lc: d.text((62, y), l, font=fc, fill=(200, 196, 188)); y += cb * 1.38
    return im
_BUSCAS = {}
def buscar_cache(busca):
    if busca not in _BUSCAS: _BUSCAS[busca] = buscar_fotos(busca)
    return _BUSCAS[busca]
def foto_para(busca, frase, alt, usados, reservas=()):
    # tenta a busca do slide; se não achar nada aproveitável, as buscas de reserva (as do próprio carrossel)
    for b in (busca, *reservas):
        for c in buscar_cache(b):
            if c['id'] in usados: continue
            try: im = recortar(Image.open(io.BytesIO(baixar(c['url']))))
            except Exception as e: print('Foto não baixou:', e); continue
            ok, motivo = revisar_foto(im, frase, alt)
            if ok: usados.add(c['id']); return im, c
            print(f'Foto {c["id"]} recusada na revisão: {motivo}')
    return None, None
def montar_carrossel(car, pasta, prefixo, usados):
    total = len(car['slides']); arquivos, creditos, sem_foto = [], [], 0
    reservas = [sl['busca'] for sl in car['slides']]
    for n, sl in enumerate(car['slides'], 1):
        frase = f"{sl['titulo']} {sl['italico']}"
        foto, c = foto_para(sl['busca'], frase, sl['alt'], usados, reservas)
        if foto is None: sem_foto += 1
        nome = f'{prefixo}-{n}.jpg'
        arte_slide(sl, foto, n, total).save(os.path.join(pasta, nome), quality=92)
        arquivos.append(nome); creditos.append(c['id'] if c else None)
    if sem_foto: print(f'Carrossel {car["id"]}: {sem_foto} slide(s) sem foto, saíram no fundo escuro.')
    return arquivos, creditos, sem_foto
def carrossel_do_dia(dia, banco, datas):
    # Segue o banco em ordem: conta quantos dias de carrossel já passaram desde "inicio" (datas especiais não contam).
    if not banco.get('ativo') or not banco.get('itens'): return None
    dias = banco.get('dias') or []
    semana = lambda d: (d.weekday() + 1) % 7  # 0 = domingo, igual ao resto do robô
    inicio = datetime.date.fromisoformat(banco.get('inicio', '2026-12-30'))
    if semana(dia) not in dias or dia < inicio: return None
    try:  # dias com carrossel agendado à parte não gastam carrossel do banco
        agendados = {a['data'] for a in C('agendados.json') if a.get('tipo') == 'CAROUSEL'}
    except Exception: agendados = set()
    d = inicio; k = 0
    while d < dia:
        if semana(d) in dias and not data_especial(d, datas) and d.isoformat() not in agendados: k += 1
        d += datetime.timedelta(days=1)
    return banco['itens'][k % len(banco['itens'])]
def legenda_carrossel(car, semente=0):
    l = car['legenda']
    return '\n\n'.join([l['abertura'], l['observacao'], l['fechamento'], assinatura(car['tema'], semente),
                        'Assessoria Nero', hashtags(car['tema'])])

# ---------- legendas ----------
PALAVRAS = C('palavras-chave.json')
def hashtags(tema):
    g = PALAVRAS.get(tema) or PALAVRAS['perfil']
    return ' '.join(list(dict.fromkeys(['#marketingparaclinicas'] + g['hashtags']))[:2])
def assinatura(tema, semente):
    g = PALAVRAS.get(tema) or PALAVRAS['perfil']
    a = g.get('assinaturas') or PALAVRAS['perfil']['assinaturas']
    return a[semente % len(a)]
def legenda_foto(p, semente=0):
    l = p['legenda']
    return '\n\n'.join([l['abertura'], l['observacao'], l['fechamento'], assinatura(p['tema'], semente),
                        'Assessoria Nero', hashtags(p['tema'])])
def legenda_tweet(t, semente=0):
    return '\n\n'.join([f"{t['texto']} {t['destaque']}", assinatura(t['tema'], semente),
                        'Assessoria Nero', hashtags(t['tema'])])

# ---------- principal ----------
def main():
    D = sys.argv[1] if len(sys.argv) > 1 else datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=-3))).strftime('%Y-%m-%d')
    dia = datetime.date.fromisoformat(D)
    pasta = os.path.join(RAIZ, 'saida', D); arq = os.path.join(pasta, 'plano.json')
    plano = json.load(open(arq, encoding='utf-8'))
    if any(it['id'].startswith(('foto-', 'tweet-', 'carrossel-')) for it in plano['itens']) and not os.environ.get('REFAZER'):
        print(f'O feed editorial de {D} já existe. Nada a fazer.'); return
    feed = CONFIG['feed']  # {"HH:MM": "foto" | "tweet"}
    banco_f, banco_t, datas = C('editorial.json'), C('tweets.json'), C('datas.json')
    n_dia = (dia - datetime.date(2026, 1, 1)).days
    vagas_f = [h for h, t in sorted(feed.items()) if t == 'foto']; vagas_t = [h for h, t in sorted(feed.items()) if t == 'tweet']
    fotos = [banco_f[(n_dia * len(vagas_f) + k) % len(banco_f)] for k in range(len(vagas_f))]
    tweets = [banco_t[(n_dia * len(vagas_t) + k) % len(banco_t)] for k in range(len(vagas_t))]
    esp = data_especial(dia, datas)
    if esp:
        print('Data especial:', esp['nome'])
        for k, p in enumerate(esp.get('fotos', [])[:len(fotos)]): fotos[k] = p
        for k, t in enumerate(esp.get('tweets', [])[:len(tweets)]): tweets[k] = t
    # carrossel do dia: só em dia normal e sem carrossel agendado no mesmo dia
    banco_c = C('carrosseis.json') if os.path.exists(os.path.join(RAIZ, 'conteudo', 'carrosseis.json')) else {}
    agendado = any(it.get('tipo') == 'CAROUSEL' and not it['id'].startswith('carrossel-') for it in plano['itens'])
    car = None if (esp or agendado) else carrossel_do_dia(dia, banco_c, datas)
    hora_car = banco_c.get('hora', '13:00')
    if car and hora_car not in vagas_f: hora_car = vagas_f[len(vagas_f) // 2] if vagas_f else hora_car
    if car: print(f'Carrossel do dia: {car["id"]} às {hora_car}')
    # revisão de português: regras fixas + IA opcional
    textos = [' '.join(l.strip('*') for l in p['linhas']) for p in fotos] + [legenda_foto(p) for p in fotos] + \
             [f"{t['texto']} {t['destaque']}" for t in tweets]
    if car: textos += [' '.join(x for x in (sl['titulo'], sl['italico'], sl['corpo']) if x) for sl in car['slides']] + [legenda_carrossel(car)]
    for i, t in enumerate(textos):
        if conferir_portugues(t): print(f'AVISO português no texto {i}:', conferir_portugues(t), '->', t[:80])
    problemas = revisar_textos(textos)
    for i, p in problemas.items(): print(f'AVISO revisão IA no texto {i}: {p.get("erro")} -> {p.get("correcao")}')
    plano['itens'] = [it for it in plano['itens'] if not it['id'].startswith(('foto-', 'tweet-', 'carrossel-'))]
    usados = set()
    for k, (hora, p) in enumerate(zip(vagas_f, fotos)):
        if car and hora == hora_car: continue  # este horário vira o carrossel do dia
        frase = ' '.join(l.strip('*') for l in p['linhas']); foto = None; credito = None
        for c in buscar_fotos(p['busca']):
            if c['id'] in usados: continue
            try: im = recortar(Image.open(io.BytesIO(baixar(c['url']))))
            except Exception as e: print('Foto não baixou:', e); continue
            ok, motivo = revisar_foto(im, frase, p['alt'])
            if ok: foto, credito = im, c; usados.add(c['id']); break
            print(f'Foto {c["id"]} recusada na revisão: {motivo}')
        if foto is None: print(f'Sem foto para "{frase}": saindo na versão escura só com texto.')
        nome = f'foto-{k + 1}.jpg'
        arte_editorial(p, foto, n_dia % 100).save(os.path.join(pasta, nome), quality=92)
        plano['itens'].append({'id': f'foto-{k + 1}', 'tipo': 'IMAGE', 'hora': hora, 'arquivos': [nome], 'legenda': legenda_foto(p, n_dia + k),
                               'status': 'pendente', 'foto_id': credito['id'] if credito else None, 'fotografo': credito['autor'] if credito else None})
    if car:
        arquivos, creditos, sem_foto = montar_carrossel(car, pasta, 'carrossel', usados)
        plano['itens'].append({'id': f"carrossel-{car['id']}", 'tipo': 'CAROUSEL', 'hora': hora_car, 'arquivos': arquivos,
                               'legenda': legenda_carrossel(car, n_dia), 'status': 'pendente', 'fotos_ids': creditos, 'slides_sem_foto': sem_foto})
    for k, (hora, t) in enumerate(zip(vagas_t, tweets)):
        nome = f'tweet-{k + 1}.jpg'
        arte_tweet(t).save(os.path.join(pasta, nome), quality=92)
        plano['itens'].append({'id': f'tweet-{k + 1}', 'tipo': 'IMAGE', 'hora': hora, 'arquivos': [nome], 'legenda': legenda_tweet(t, n_dia + k), 'status': 'pendente'})
    plano['itens'].sort(key=lambda it: it['hora'])
    plano['data_especial'] = esp['nome'] if esp else None
    json.dump(plano, open(arq, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    n_fotos = len(vagas_f) - (1 if car else 0)
    print(f'Feed editorial de {D}: {n_fotos} fotos, {len(vagas_t)} tweets' + (f' e o carrossel {car["id"]}' if car else '') + ' no plano.')

if __name__ == '__main__': main()
