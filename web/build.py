"""Genera web/datos.json a partir de fichas/ y aprendizaje-pymasa.md.
Uso: python3 web/build.py   (después, volver a publicar la carpeta web/)"""
import json, re, pathlib
R = pathlib.Path(__file__).resolve().parent.parent
F = R / 'fichas'
AREAS = {'arquitectonicos': 'Arquitectónicos', 'industriales': 'Industriales', 'elastomeros': 'Elastómeros',
         'aplicacion': 'Productos para aplicación', 'quimicos-construccion': 'Químicos para la construcción', 'equipos': 'Equipos'}

# Rendimientos para la calculadora, tomados de cada ficha.
# mano: m²/L por mano · sis: m²/L ya con 'manos' manos · conc: por mano, por litro de concentrado
# kg: kg/m² del sistema · dudoso: unidad en duda (m²/L o L/m²) · lm2: L/m² del sistema
# ml: metros lineales por litro en franja de 10 cm · cub: m² por cubeta
PM = 'La ficha no aclara si el rendimiento es por mano. Se calcula por mano, que es lo más conservador.'
def v(m, a, b, manos, n='', nota='', **k): return dict(m=m, min=a, max=b, manos=manos, n=n, nota=nota, **k)
CALC = {
 '1021': [v('mano', 6, 9, 2, nota=PM)], '1121': [v('sis', 8, 10, 2)], '1171': [v('sis', 8, 10, 2)],
 '1200': [v('sis', 10, 12, 2)], '1300': [v('sis', 10, 12, 2)], '1521': [v('sis', 9, 12, 2)], '1595': [v('sis', 11, 13, 2)],
 '1403': [v('mano', 8, 16, 1, nota=PM)], '1405': [v('mano', 8, 10, 1, nota=PM)], '1414': [v('mano', 8, 12, 1, nota=PM)],
 '1415': [v('mano', 5, 7, 2, nota=PM)], '1416': [v('mano', 6, 10, 1, nota=PM)],
 '1418': [v('mano', 9, 9, 2, nota='La ficha da 9 m²/L a 1 milésima de espesor seco.')],
 '1419': [v('mano', 5, 7, 2, nota=PM)], '1429': [v('mano', 5, 7, 1, nota=PM)], '1466': [v('mano', 6, 10, 1, nota=PM)],
 '1428': [v('mano', 2, 4, 1, 'alta porosidad', PM), v('mano', 5, 7, 1, 'baja porosidad', PM)],
 '1401': [v('conc', 30, 40, 1, dil=3)], '1431': [v('conc', 30, 40, 1, dil=3)], '1437': [v('conc', 30, 40, 1, dil=3)],
 '1411': [v('conc', 10, 12, 1, dil=3)], '1611': [v('conc', 10, 12, 1, dil=3)],
 '1601': [v('mano', 5, 5, 1, nota='La ficha dice "hasta 5 m²/L": en superficies porosas rendirá menos.')],
 '1410': [v('cub', 28, 32, 3, 'superficie rugosa'), v('cub', 43, 47, 3, 'superficie lisa')],
 '1628': [v('sis', round(44/19, 3), round(45/19, 3), 2, nota='La ficha da 44 a 45 m² por cubeta de 19 L.')],
 '1662': [v('lm2', 1.1, 1.3, 2)], '1665': [v('lm2', 1, 1, 2, nota='La ficha dice 1 m²/L; en este caso equivale a 1 L/m².')],
 **{c: [v('kg', 1.5, 2, 2, d=[1.2, 1.4])] for c in ('1612', '1613', '1644')}, '1642': [v('kg', 1.5, 2, 2, d=[1.2, 1.5])],
 **{c: [v('dudoso', 1.1, 1.6, 2)] for c in ('1622', '1623', '1632', '1633', '1672', '1673')},
 **{c: [v('dudoso', 1.1, 1.3, 2)] for c in ('1682', '1683')},
 **{c: [v('mano', 6, 12, 2, nota=PM)] for c in ('3010', '3021', '8000', '9100')}, '3121': [v('mano', 6, 10, 2, nota=PM)],
 '8401': [v('mano', 7.39, 7.39, 1, '4 mils secos', 'Litros de mezcla A + B. Rendimiento teórico de la ficha.'),
          v('mano', 4.92, 4.92, 1, '6 mils secos', 'Litros de mezcla A + B. Calculado con 75 % de sólidos en volumen.')],
 '4301': [v('ml', 35, 40, 1)], '4307': [v('ml', 28, 32, 1)], '4391': [v('ml', 26, 30, 1)], '4392': [v('ml', 26, 30, 1)],
}
ENV = {'8401': [36, 18, 8], '1410': [], '1403': [19, 4, 1]}
KW = {'3310-3315': [str(x) for x in range(3310, 3316)], '3330-0001/0003/0005': ['3330'], '3330-0013/0098': ['3330'],
      '8000': ['8000', '8021', '8061', '8062', '8063', '8064', '8098'], '9100': ['9100', '9121', '9160', '9161', '9162', '9163', '9164'],
      '1200': ['1200', '1221', '1260', '1261', '1262'], '1300': ['1300', '1321', '1360', '1361']}

def limpiar(t): return re.sub(r'\]\(<[^>]*>\)', ']', t)
out, usados = [], set()
idx = (F / 'INDICE.md').read_text()
con, _, solo = idx.partition('## Productos con solo hoja de seguridad')
for l in con.splitlines():
    m = re.match(r'\| (.+?) \| (.+?) \| (.+?) \| (.+?) \| (.+?) \| \[Ficha\]\((.+?)\) \|', l)
    if not m: continue
    prod, marca, area, res, rev, p = m.groups()
    md = (F / p).read_text()
    c = re.search(r'^- Código: (.+)$', md, re.M)
    cod = c.group(1).strip() if c else prod.split()[0]
    cods = KW.get(cod) or [x.strip() for x in cod.split(',')]
    env = md.partition('## Envasado')[2].split('\n## ')[0]
    pk = ENV.get(cods[0]) if cods[0] in ENV else sorted({int(x) for x in re.findall(r'(\d+) litros?', env) if int(x) <= 20}, reverse=True)
    orig = re.search(r'`(originales/[^`]+\.pdf)`', md)
    calc = next((CALC[x] for x in cods if x in CALC), None)
    if calc: usados.update(x for x in cods if x in CALC)
    out.append(dict(t='f', id=p.split('/')[-1][:-3], cod=cod, cods=cods, nombre=prod[len(cod):].strip() if prod.startswith(cod) else prod.split(' ', 1)[1],
                    marca=marca, area=AREAS[p.split('/')[0]], res=res, rev=rev, orig=orig and orig.group(1), env=pk, calc=calc, md=md))
for l in solo.splitlines():
    m = re.match(r'\| (.+?) \| \[HDS\]\(<\.\./(.+?)>\) \|', l)
    if m:
        cod = re.match(r'^((?:AAO, ABM, ANM)|(?:[\d-]+[AB]?(?:, )?)+)', m[1]).group(0)
        out.append(dict(t='h', cod=cod.strip(), cods=[x.strip() for x in cod.split(',')], nombre=m[1][len(cod):].strip(), orig=m[2]))
for i, f in (('guia', F / 'GUIA-SELECCION.md'), ('pendientes', F / 'PENDIENTES.md'), ('seguridad', F / 'SEGURIDAD.md'), ('aprendizajes', R / 'aprendizaje-pymasa.md')):
    out.append(dict(t='d', id=i, md=limpiar(f.read_text())))
assert not set(CALC) - usados, set(CALC) - usados
(R / 'web/datos.json').write_text('[\n' + ',\n'.join(json.dumps(x, ensure_ascii=False) for x in out) + '\n]\n')
n = [sum(x['t'] == k for x in out) for k in 'fhd']
print('fichas %d · solo HDS %d · documentos %d' % tuple(n))
if __name__ == '__main__':
    for x in out:
        if x['t'] == 'f': print(x['cod'], '|', x['nombre'][:45], '|', x['env'], '|', 'calc' if x['calc'] else '-', '|', x['orig'])
        if x['t'] == 'h': print('HDS', x['cods'], x['nombre'][:40])
